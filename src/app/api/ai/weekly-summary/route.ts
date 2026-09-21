import { NextResponse } from 'next/server';
import { subDays } from 'date-fns';
import { generateWeeklySummary } from '@/lib/ai/summary';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited, loadContext } from '../_utils';

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const rateError = limited(auth.user.id, 'weekly-summary', RATE_LIMITS.aiWeeklySummary);
    if (rateError) return rateError;
    const context = await loadContext(auth.supabase, auth.user.id);
    const end = new Date();
    const start = subDays(end, 6);
    try {
      const result = await generateWeeklySummary(context, context.tone);
      const { data, error } = await auth.supabase.from('summaries').insert({
        user_id: auth.user.id,
        type: 'weekly',
        period_start: start.toISOString().slice(0, 10),
        period_end: end.toISOString().slice(0, 10),
        content: result.text,
        stats: { planned: context.tasks.length, completed: context.tasks.filter((task) => task.status === 'completed').length },
      }).select().single();
      if (error) {
        return NextResponse.json({ error: 'Failed to save weekly summary' }, { status: 500 });
      }
      return NextResponse.json({ summary: data, provider: result.provider });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Weekly summary unavailable';
      const status = message.includes('not configured') || message.includes('unavailable') ? 503 : 500;
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}