import { NextResponse } from 'next/server';
import { suggestAdjustment, detectSkipPatterns } from '@/lib/ai/coach';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited, loadContext } from '../_utils';

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const rateError = limited(auth.user.id, 'adjustment', RATE_LIMITS.aiAdjustment);
    if (rateError) return rateError;
    const context = await loadContext(auth.supabase, auth.user.id);
    try {
      const result = await suggestAdjustment({ ...context, skipPatterns: detectSkipPatterns(context.tasks) });
      let proposal: unknown = result.text;
      try {
        proposal = JSON.parse(result.text.replace(/^```json\s*|\s*```$/g, ''));
      } catch {
        /* return narrative safely */
      }
      return NextResponse.json({ proposal, provider: result.provider });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Adjustment proposal unavailable';
      const status = message.includes('not configured') || message.includes('unavailable') ? 503 : 500;
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}
