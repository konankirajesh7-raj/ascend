import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import { CircularInputError, MAX_FILES, createCircular } from '@/lib/circulars/server';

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

    try {
      // No abort signal: leaving the page must not stop the notice being read.
      const result = await createCircular(supabase, user.id, { paths, text: pasted, source });
      // A duplicate was not read again, so it does not count.
      if (result.duplicate) limit.refund();
      return NextResponse.json(result, { headers: limit.headers });
    } catch (error) {
      limit.refund();
      if (error instanceof CircularInputError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }
  } catch (error) {
    console.error('[circulars]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
