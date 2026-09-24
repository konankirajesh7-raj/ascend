import { NextResponse } from 'next/server';
import { z } from 'zod';
import { executeAction, isActionName, verifyAction, type SignedAction, type StoredAction } from '@/lib/ai/coachActions';
import { getLocalTime } from '@/lib/notifications/time';
import { RATE_LIMITS, type RateLimitConfig } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit } from '../_utils';

// Plan generation for createGoal can take a while.
export const maxDuration = 60;

const ACTION_LIMIT: RateLimitConfig = { maxRequests: 40, windowMs: 60 * 60 * 1000 };

const bodySchema = z.object({
  messageId: z.string().uuid(),
  toolCallId: z.string().min(1).max(200),
  decision: z.enum(['confirm', 'decline']),
});

/**
 * Runs (or declines) a write the coach proposed. The action and its input are
 * read from the stored reply, never from this request — the browser only says
 * which card was tapped — and the stored proposal must carry the chat route's
 * signature, so an edited or invented proposal is refused. A second tap on the
 * same card returns the first outcome.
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
    if (!parsed.success) return NextResponse.json({ error: 'Invalid action request' }, { status: 400 });
    const { messageId, toolCallId, decision } = parsed.data;

    const limit = rateLimit(user.id, 'coach-actions', ACTION_LIMIT);
    if (limit.blocked) return limit.blocked;

    // Claimed atomically in Postgres: a second tap, or a second tab, gets the
    // existing outcome instead of running the action again. The reply row is
    // written when the stream ends, so a very fast tap may need to wait for it.
    type Claimed = SignedAction & { claimed: boolean };
    let claimed: Claimed | null = null;
    for (let attempt = 0; attempt < 4 && !claimed; attempt += 1) {
      if (attempt) await new Promise((resolve) => setTimeout(resolve, 500));
      const { data, error } = await supabase.rpc('claim_coach_action', {
        p_message_id: messageId,
        p_tool_call_id: toolCallId,
      });
      if (error) throw error;
      claimed = data as Claimed | null;
    }
    if (!claimed || !isActionName(claimed.name)) {
      return NextResponse.json({ error: 'That suggestion could not be found.' }, { status: 404 });
    }
    const proposal: StoredAction = {
      toolCallId: claimed.toolCallId,
      name: claimed.name,
      input: claimed.input,
      status: claimed.status,
      summary: claimed.summary,
      href: claimed.href,
    };
    if (!claimed.claimed) {
      return NextResponse.json({ action: proposal }, { headers: limit.headers });
    }

    let outcome: Pick<StoredAction, 'status' | 'summary' | 'href'>;
    if (!verifyAction(messageId, claimed)) {
      console.warn('[coach-actions] refused an unsigned or altered proposal', { messageId, toolCallId });
      outcome = { status: 'failed', summary: 'This suggestion could not be verified, so nothing was changed.' };
    } else if (decision === 'decline') {
      outcome = { status: 'declined' };
    } else {
      try {
        const { data: profile } = await supabase
          .from('profiles')
          .select('timezone')
          .eq('id', user.id)
          .maybeSingle();
        const today = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'UTC').date;
        // A plan is an AI call on shared keys: it counts against the same
        // hourly allowance as the "Generate with AI" button.
        const wantsPlan = claimed.name === 'createGoal' && (claimed.input as { with_plan?: unknown })?.with_plan === true;
        const allowPlan = wantsPlan ? !rateLimit(user.id, 'plan', RATE_LIMITS.aiPlanGeneration).blocked : true;
        const result = await executeAction(supabase, user.id, today, claimed.name, claimed.input, { allowPlan });
        outcome = result.ok
          ? { status: 'done', summary: result.summary, href: result.href }
          : { status: 'failed', summary: result.error };
      } catch (error) {
        console.error('[coach-actions] execution failed:', error);
        outcome = { status: 'failed', summary: 'Something went wrong, so nothing was changed.' };
      }
    }

    const { data: settled, error: settleError } = await supabase.rpc('settle_coach_action', {
      p_message_id: messageId,
      p_tool_call_id: toolCallId,
      p_outcome: outcome,
    });
    if (settleError) console.error('[coach-actions] could not record outcome:', settleError.message);
    const updated = (settled as StoredAction | null) ?? { ...proposal, ...outcome };

    return NextResponse.json({ action: updated }, { headers: limit.headers });
  } catch (error) {
    console.error('[coach-actions]', error);
    return NextResponse.json({ error: 'Something went wrong. Nothing was changed.' }, { status: 500 });
  }
}
