import { NextResponse } from 'next/server';
import { z } from 'zod';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { findResources } from '@/lib/ai/resources';

export const maxDuration = 60;

const RESOURCES_LIMIT: RateLimitConfig = { maxRequests: 20, windowMs: 60 * 60 * 1000 };
const bodySchema = z.object({ q: z.string().trim().min(2, 'Type what you want to learn.').max(120) });

/** Study resources for a topic: a short grounded guide with real links, plus GitHub repos. */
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
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid search' }, { status: 400 });

    const limit = rateLimit(user.id, 'resources', RESOURCES_LIMIT);
    if (limit.blocked) return limit.blocked;

    // Only what tailors the search: course, branch and year — no marks, college or ids.
    const { data: academic } = await supabase.from('academic_profiles').select('program, branch, year_of_study').eq('user_id', user.id).maybeSingle();
    const student = academic
      ? [academic.program, academic.branch, academic.year_of_study ? `year ${academic.year_of_study}` : null].filter(Boolean).join(' ') || null
      : null;

    try {
      const found = await findResources(parsed.data.q, { userId: user.id, student, abortSignal: request.signal });
      return NextResponse.json(found, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    console.error('[search.resources]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
