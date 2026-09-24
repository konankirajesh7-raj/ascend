import { NextResponse } from 'next/server';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import { CircularInputError, loadFiles, processCircular } from '@/lib/circulars/server';

export const maxDuration = 120;

const RETRY_LIMIT: RateLimitConfig = { maxRequests: 12, windowMs: 60 * 60 * 1000 };

/** "Read again" for a notice whose first read failed or never finished. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    const { data: circular } = await supabase
      .from('circulars')
      .select('id, status, file_paths, raw_text, updated_at')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!circular) return NextResponse.json({ error: 'Notice not found.' }, { status: 404 });

    // A read still in progress is left alone unless it has clearly died
    // (the function was cut off before it could record the outcome).
    const stale = Date.now() - Date.parse(circular.updated_at as string) > 3 * 60 * 1000;
    if (circular.status === 'processing' && !stale) {
      return NextResponse.json({ id, status: 'processing' });
    }
    if (circular.status !== 'failed' && circular.status !== 'processing') {
      return NextResponse.json({ error: 'This notice has already been read.' }, { status: 409 });
    }

    const limit = rateLimit(user.id, 'circulars', RETRY_LIMIT);
    if (limit.blocked) return limit.blocked;

    let files;
    try {
      files = await loadFiles(supabase, (circular.file_paths as string[]) ?? []);
    } catch (error) {
      if (error instanceof CircularInputError) return NextResponse.json({ error: error.message }, { status: 400 });
      throw error;
    }

    await supabase.from('circulars').update({ status: 'processing', error: null }).eq('id', id);
    await processCircular(supabase, user.id, { id, files, text: (circular.raw_text as string | null) ?? null }, request.signal);

    const { data: row } = await supabase.from('circulars').select('status, error').eq('id', id).single();
    return NextResponse.json({ id, status: row?.status, error: row?.error ?? null }, { headers: limit.headers });
  } catch (error) {
    console.error('[circulars/extract]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
