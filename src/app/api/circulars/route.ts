import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import { CircularInputError, MAX_FILES, contentHash, loadFiles, pdfText, processCircular } from '@/lib/circulars/server';

// Reading a multi-page notice with a busy vision model takes time.
export const maxDuration = 120;

const CIRCULAR_LIMIT: RateLimitConfig = { maxRequests: 12, windowMs: 60 * 60 * 1000 };

const bodySchema = z
  .object({
    file_paths: z.array(z.string().min(1).max(300)).max(MAX_FILES).default([]),
    text: z.string().max(30_000).optional(),
    source: z.enum(['upload', 'paste', 'sample']).default('upload'),
  })
  .refine((body) => body.file_paths.length > 0 || (body.text?.trim().length ?? 0) >= 20, {
    message: 'Add a file or paste the notice text.',
  });

/**
 * Creates a circular from files the browser has already put in private
 * storage (or pasted text) and reads it. The same notice sent twice returns
 * the first copy instead of reading it again.
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid notice' }, { status: 400 });
    }
    const { file_paths: paths, source } = parsed.data;
    const pasted = parsed.data.text?.trim() || null;
    if (paths.some((path) => !path.startsWith(`${user.id}/`) || path.includes('..'))) {
      return NextResponse.json({ error: 'Invalid file.' }, { status: 400 });
    }

    const limit = rateLimit(user.id, 'circulars', CIRCULAR_LIMIT);
    if (limit.blocked) return limit.blocked;

    let files;
    try {
      files = await loadFiles(supabase, paths);
    } catch (error) {
      limit.refund();
      if (error instanceof CircularInputError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
    const text = pasted ?? (await pdfText(files));
    const hash = contentHash(files, pasted);

    const { data: duplicate } = await supabase
      .from('circulars')
      .select('id, status')
      .eq('user_id', user.id)
      .eq('content_hash', hash)
      .neq('status', 'dismissed')
      .limit(1)
      .maybeSingle();
    if (duplicate) {
      limit.refund();
      // The copy just uploaded is not needed.
      if (paths.length) await supabase.storage.from('circulars').remove(paths);
      return NextResponse.json({ id: duplicate.id, status: duplicate.status, duplicate: true });
    }

    const { data: created, error } = await supabase
      .from('circulars')
      .insert({
        user_id: user.id,
        title: 'Reading notice…',
        source,
        status: 'processing',
        file_paths: paths,
        raw_text: text,
        content_hash: hash,
      })
      .select('id')
      .single();
    if (error || !created) {
      console.error('[circulars] could not create:', error?.message);
      return NextResponse.json({ error: 'Could not save the notice. Try again.' }, { status: 500 });
    }

    await processCircular(supabase, user.id, { id: created.id as string, files, text }, request.signal);

    const { data: row } = await supabase.from('circulars').select('id, status, error').eq('id', created.id).single();
    return NextResponse.json({ id: created.id, status: row?.status ?? 'processing', error: row?.error ?? null }, { headers: limit.headers });
  } catch (error) {
    console.error('[circulars]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
