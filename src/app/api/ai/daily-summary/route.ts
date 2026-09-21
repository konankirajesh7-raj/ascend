import { NextResponse } from 'next/server';
import { generateDailySummary } from '@/lib/ai/summary';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited, loadContext } from '../_utils';

export async function POST() {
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
      user_id: auth.user.id, type: 'daily', period_start: day, period_end: day,
      content: result.text, stats: { planned: dayTasks.length, completed: dayTasks.filter((task) => task.status === 'completed').length },
    }).select().single();
    if (error) throw error;
    return NextResponse.json({ summary: data, provider: result.provider });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Daily summary unavailable' }, { status: 503 });
  }
}