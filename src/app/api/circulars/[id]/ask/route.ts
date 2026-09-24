import { NextResponse } from 'next/server';
import { z } from 'zod';
import { askCircular } from '@/lib/ai/circular';
import { aiFailure } from '@/lib/ai/run';
import { getLocalTime } from '@/lib/notifications/time';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import type { CircularExtraction } from '@/lib/circulars/schema';
import { authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { CircularInputError, loadFiles } from '@/lib/circulars/server';

export const maxDuration = 60;

const ASK_LIMIT: RateLimitConfig = { maxRequests: 30, windowMs: 60 * 60 * 1000 };
const bodySchema = z.object({ question: z.string().trim().min(3).max(500) });

/** "Ask this notice": answers from the notice only, with page citations. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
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
    if (!parsed.success) return NextResponse.json({ error: 'Ask a question of 3 to 500 characters.' }, { status: 400 });

    const { data: circular } = await supabase
      .from('circulars')
      .select('extraction, raw_text, file_paths')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!circular) return NextResponse.json({ error: 'Notice not found.' }, { status: 404 });

    const limit = rateLimit(user.id, 'circular-ask', ASK_LIMIT);
    if (limit.blocked) return limit.blocked;

    const text = (circular.raw_text as string | null) ?? null;
    let files: Awaited<ReturnType<typeof loadFiles>> = [];
    if (!text) {
      try {
        files = await loadFiles(supabase, (circular.file_paths as string[]) ?? []);
      } catch (error) {
        if (!(error instanceof CircularInputError)) throw error;
      }
    }

    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle();
    const today = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'Asia/Kolkata').date;

    try {
      const answer = await askCircular(
        parsed.data.question,
        { extraction: (circular.extraction as CircularExtraction | null) ?? null, text, files },
        { userId: user.id, today },
      );
      return NextResponse.json({ answer: answer.text }, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      const failure = aiFailure(error);
      return NextResponse.json({ error: failure.message }, { status: failure.status });
    }
  } catch (error) {
    console.error('[circulars/ask]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
