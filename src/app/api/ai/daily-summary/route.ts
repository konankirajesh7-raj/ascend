import { NextResponse } from 'next/server';
import { generateDailySummary } from '@/lib/ai/summary';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import type { SummaryStats } from '@/types/coach';
import {
  aiErrorResponse,
  authenticatedRequest,
  consistencyPct,
  loadContext,
  pointsFrom,
  rateLimit,
  rollupGoals,
  toTaskLines,
} from '../_utils';

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const limit = rateLimit(auth.user.id, 'daily-summary', RATE_LIMITS.aiDailySummary);
    if (limit.blocked) return limit.blocked;

    const context = await loadContext(auth.supabase, auth.user.id);
    const day = new Date().toISOString().slice(0, 10);
    const dayTasks = context.tasks.filter((task) => task.scheduled_date === day);
    const completed = dayTasks.filter((task) => task.status === 'completed').length;
    const perGoal = rollupGoals(context.goals, dayTasks);

    try {
      const result = await generateDailySummary(
        {
          date: day,
          tasks: toTaskLines(dayTasks, context.goals),
          planned: dayTasks.length,
          completed,
          points_today: pointsFrom(dayTasks),
          current_streak: context.stats.current_streak ?? 0,
          total_points: context.stats.total_points ?? 0,
          per_goal: perGoal,
        },
        context.tone,
        auth.user.id,
      );

      const stats: SummaryStats = {
        total: dayTasks.length,
        completed,
        points: pointsFrom(dayTasks),
        streak: context.stats.current_streak ?? 0,
        consistency_pct: consistencyPct(dayTasks),
        goal_ids: perGoal.filter((goal) => goal.planned > 0).map((goal) => goal.goal_id),
        per_goal: perGoal,
      };

      // A second run for the same day is a regeneration, not a second summary.
      await auth.supabase
        .from('summaries')
        .delete()
        .eq('user_id', auth.user.id)
        .eq('type', 'daily')
        .eq('period_start', day);

      const { data, error } = await auth.supabase
        .from('summaries')
        .insert({
          user_id: auth.user.id,
          type: 'daily',
          period_start: day,
          period_end: day,
          content: result.text,
          stats,
          suggestions: null,
        })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: 'Failed to save daily summary' }, { status: 500 });
      }
      return NextResponse.json(
        { summary: data, provider: result.provider, usage: result.usage },
        { headers: limit.headers },
      );
    } catch (error) {
      limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    );
  }
}
