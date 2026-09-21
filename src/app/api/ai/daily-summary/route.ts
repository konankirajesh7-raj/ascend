import { NextResponse } from 'next/server';
import { generateDailySummary } from '@/lib/ai/summary';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited, loadContext } from '../_utils';

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const rateError = limited(auth.user.id, 'daily-summary', RATE_LIMITS.aiDailySummary);
    if (rateError) return rateError;
    const context = await loadContext(auth.supabase, auth.user.id);
    const day = new Date().toISOString().slice(0, 10);
    const dayTasks = context.tasks.filter((task) => task.scheduled_date === day);
    try {
      const result = await generateDailySummary({ ...context, tasks: dayTasks }, context.tone);
      const { data, error } = await auth.supabase.from('summaries').insert({
        user_id: auth.user.id,
        type: 'daily',
        period_start: day,
        period_end: day,
        content: result.text,
        stats: { planned: dayTasks.length, completed: dayTasks.filter((task) => task.status === 'completed').length },
      }).select().single();
      if (error) {
        return NextResponse.json({ error: 'Failed to save daily summary' }, { status: 500 });
      }
      return NextResponse.json({ summary: data, provider: result.provider });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Daily summary unavailable';
      const status = message.includes('not configured') || message.includes('unavailable') ? 503 : 500;
      return NextResponse.json({ error: message }, { status });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}