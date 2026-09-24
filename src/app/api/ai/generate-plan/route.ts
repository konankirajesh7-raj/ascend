import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generatePlan } from '@/lib/ai/plan';
import { aiFailure } from '@/lib/ai/run';
import { getLocalTime } from '@/lib/notifications/time';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit, shouldRefund } from '../_utils';

export const maxDuration = 60;

const schema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  target_date: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid goal details. Title is required (1-200 characters).' }, { status: 400 });
    }

    const limit = rateLimit(auth.user.id, 'plan', RATE_LIMITS.aiPlanGeneration);
    if (limit.blocked) return limit.blocked;

    const { data: profile } = await auth.supabase
      .from('profiles')
      .select('timezone')
      .eq('id', auth.user.id)
      .maybeSingle();
    const today = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'UTC').date;

    try {
      const result = await generatePlan(parsed.data, { today, userId: auth.user.id });
      return NextResponse.json(
        { plan: result.object, provider: result.provider, model: result.model, usage: result.usage },
        { headers: limit.headers },
      );
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      const failure = aiFailure(error);
      return NextResponse.json({ error: failure.message }, { status: failure.status });
    }
  } catch (error) {
    console.error('[generate-plan]', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
