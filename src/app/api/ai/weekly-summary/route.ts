import { NextResponse } from 'next/server';
import { eachDayOfInterval, format, subDays } from 'date-fns';
import { detectSkipPatterns, suggestAdjustment } from '@/lib/ai/coach';
import { describeChange, reconcileChanges } from '@/lib/ai/adjustment';
import { generateWeeklySummary, type WeeklySummaryData } from '@/lib/ai/summary';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import type { Summary, SummaryStats } from '@/types/coach';
import {
  aiErrorResponse,
  authenticatedRequest,
  consistencyPct,
  loadContext,
  pointsFrom,
  rateLimit,
  rollupGoals,
  type AIContext,
} from '../_utils';

/**
 * A goal that saw real work but no movement is the drift signal the plan asks
 * for. One completed task is too thin to call drift, so require a couple.
 */
const DRIFT_MIN_COMPLETIONS = 2;

async function buildSuggestions(context: AIContext, patterns: string[], userId: string) {
  if (!patterns.length) return null;
  try {
    const result = await suggestAdjustment({
      tasks: context.tasks.map((task) => ({
        task_id: task.id,
        title: task.title,
        scheduled_date: task.scheduled_date,
        scheduled_time: task.scheduled_time,
        status: task.status,
        skip_reason: task.skip_reason,
      })),
      per_goal: rollupGoals(context.goals, context.tasks),
      skip_patterns: patterns,
    }, { userId, feature: 'summary.weekly.adjustment' });
    const changes = reconcileChanges(result.object.changes, context.tasks);
    if (!changes.length) return null;
    return changes.map(describeChange);
  } catch {
    // A missing proposal must not cost the user their weekly summary.
    return null;
  }
}

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const limit = rateLimit(auth.user.id, 'weekly-summary', RATE_LIMITS.aiWeeklySummary);
    if (limit.blocked) return limit.blocked;

    const context = await loadContext(auth.supabase, auth.user.id);
    const end = new Date();
    const start = subDays(end, 6);
    const periodStart = format(start, 'yyyy-MM-dd');
    const periodEnd = format(end, 'yyyy-MM-dd');

    const weekTasks = context.tasks.filter((task) => task.scheduled_date >= periodStart);
    const completed = weekTasks.filter((task) => task.status === 'completed').length;
    const perGoal = rollupGoals(context.goals, weekTasks);
    const patterns = detectSkipPatterns(weekTasks);

    const [dailyRows, previousRow] = await Promise.all([
      auth.supabase
        .from('summaries')
        .select('content, period_start')
        .eq('user_id', auth.user.id)
        .eq('type', 'daily')
        .gte('period_start', periodStart)
        .lte('period_start', periodEnd)
        .order('period_start'),
      auth.supabase
        .from('summaries')
        .select('period_start, stats')
        .eq('user_id', auth.user.id)
        .eq('type', 'weekly')
        .lt('period_start', periodStart)
        .order('period_start', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const previousStats = (previousRow.data as Pick<Summary, 'period_start' | 'stats'> | null) ?? null;
    const previousByGoal = new Map(
      (previousStats?.stats?.per_goal ?? []).map((goal) => [goal.goal_id, goal.progress_pct]),
    );

    const drift = perGoal
      .filter((goal) => goal.completed >= DRIFT_MIN_COMPLETIONS && previousByGoal.has(goal.goal_id))
      .map((goal) => ({
        goal_id: goal.goal_id,
        title: goal.title,
        completed: goal.completed,
        progress_change_pct: goal.progress_pct - (previousByGoal.get(goal.goal_id) ?? 0),
      }))
      .filter((goal) => goal.progress_change_pct <= 0);

    const perDay = eachDayOfInterval({ start, end }).map((day) => {
      const date = format(day, 'yyyy-MM-dd');
      const dayTasks = weekTasks.filter((task) => task.scheduled_date === date);
      return {
        date,
        planned: dayTasks.length,
        completed: dayTasks.filter((task) => task.status === 'completed').length,
      };
    });

    const data: WeeklySummaryData = {
      period_start: periodStart,
      period_end: periodEnd,
      planned: weekTasks.length,
      completed,
      consistency_pct: consistencyPct(weekTasks),
      points_this_week: pointsFrom(weekTasks),
      current_streak: context.stats.current_streak ?? 0,
      longest_streak: context.stats.longest_streak ?? 0,
      per_goal: perGoal,
      per_day: perDay,
      skip_patterns: patterns.map((pattern) => pattern.message),
      daily_summaries: (dailyRows.data ?? []).map((row) => ({
        date: row.period_start as string,
        content: row.content as string,
      })),
      previous_week: previousStats?.stats
        ? {
            period_start: previousStats.period_start,
            consistency_pct: previousStats.stats.consistency_pct,
            per_goal: (previousStats.stats.per_goal ?? []).map((goal) => ({
              goal_id: goal.goal_id,
              title: goal.title,
              progress_pct: goal.progress_pct,
            })),
          }
        : null,
      drift,
    };

    try {
      const [result, suggestions] = await Promise.all([
        generateWeeklySummary(data, context.tone, auth.user.id),
        buildSuggestions(context, data.skip_patterns, auth.user.id),
      ]);

      const stats: SummaryStats = {
        total: weekTasks.length,
        completed,
        points: pointsFrom(weekTasks),
        streak: context.stats.current_streak ?? 0,
        consistency_pct: consistencyPct(weekTasks),
        goal_ids: perGoal.filter((goal) => goal.planned > 0).map((goal) => goal.goal_id),
        per_goal: perGoal,
        per_day: perDay,
      };

      await auth.supabase
        .from('summaries')
        .delete()
        .eq('user_id', auth.user.id)
        .eq('type', 'weekly')
        .eq('period_start', periodStart);

      const { data: saved, error } = await auth.supabase
        .from('summaries')
        .insert({
          user_id: auth.user.id,
          type: 'weekly',
          period_start: periodStart,
          period_end: periodEnd,
          content: result.text,
          stats,
          suggestions,
        })
        .select()
        .single();

      if (error) {
        return NextResponse.json({ error: 'Failed to save weekly summary' }, { status: 500 });
      }
      return NextResponse.json(
        { summary: saved, provider: result.provider, usage: result.usage },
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
