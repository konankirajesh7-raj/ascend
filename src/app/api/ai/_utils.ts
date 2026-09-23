import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit, type RateLimitConfig } from '@/lib/utils/rate-limit';
import type { CoachHistoryTurn, CoachStats } from '@/lib/ai/prompts';
import type { PerGoalRollup, SummaryTaskLine } from '@/lib/ai/summary';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export const messageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

export async function authenticatedRequest() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
    }
    return { supabase, user: data.user };
  } catch (err) {
    return {
      response: NextResponse.json(
        { error: err instanceof Error ? err.message : 'Authentication service unavailable' },
        { status: 500 }
      ),
    };
  }
}

export interface RateLimitOutcome {
  /** Non-null when the caller is over the limit and must return it immediately. */
  blocked: NextResponse | null;
  /** Attach to the success response so clients can back off before they are cut off. */
  headers: Record<string, string>;
}

export function rateLimit(userId: string, name: string, config: RateLimitConfig): RateLimitOutcome {
  const result = checkRateLimit(`${name}:${userId}`, config);
  const retryAfter = Math.ceil(result.resetIn / 1000);
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(config.maxRequests),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.floor((Date.now() + result.resetIn) / 1000)),
  };

  if (!result.allowed) {
    return {
      headers,
      blocked: NextResponse.json(
        { error: 'Rate limit exceeded. Please try again later.', retryAfter },
        { status: 429, headers: { ...headers, 'Retry-After': String(retryAfter) } },
      ),
    };
  }
  return { blocked: null, headers };
}

/**
 * Boolean-style wrapper kept for the non-AI routes that only need the 429.
 * Routes that also want the X-RateLimit headers should call rateLimit().
 */
export function limited(userId: string, name: string, config: RateLimitConfig) {
  return rateLimit(userId, name, config).blocked;
}

export interface AIContext {
  goals: Goal[];
  tasks: Task[];
  stats: CoachStats;
  tone: string;
}

const emptyContext = (): AIContext => ({ goals: [], tasks: [], stats: {}, tone: 'balanced' });

export async function loadContext(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  days = 7,
): Promise<AIContext> {
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const [goals, tasks, stats, profile] = await Promise.all([
      supabase.from('goals').select('*').eq('user_id', userId).eq('status', 'active'),
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .gte('scheduled_date', since)
        .order('scheduled_date'),
      supabase.from('user_stats').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('coaching_tone').eq('id', userId).maybeSingle(),
    ]);
    return {
      goals: (goals.data ?? []) as Goal[],
      tasks: (tasks.data ?? []) as Task[],
      stats: (stats.data ?? {}) as CoachStats,
      tone: (profile.data?.coaching_tone as string | undefined) ?? 'balanced',
    };
  } catch {
    return emptyContext();
  }
}

/** Prior turns, oldest first, so the model can follow the thread. */
export async function loadHistory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  limit = 10,
): Promise<CoachHistoryTurn[]> {
  try {
    const { data } = await supabase
      .from('coach_messages')
      .select('role, content')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    return ((data ?? []) as CoachHistoryTurn[]).slice().reverse();
  } catch {
    return [];
  }
}

export function rollupGoals(goals: Goal[], tasks: Task[]): PerGoalRollup[] {
  return goals.map((goal) => {
    const goalTasks = tasks.filter((task) => task.goal_id === goal.id);
    const completed = goalTasks.filter((task) => task.status === 'completed').length;
    return {
      goal_id: goal.id,
      title: goal.title,
      planned: goalTasks.length,
      completed,
      consistency_pct: goalTasks.length ? Math.round((completed / goalTasks.length) * 100) : 0,
      progress_pct: goal.progress_pct,
    };
  });
}

export function toTaskLines(tasks: Task[], goals: Goal[]): SummaryTaskLine[] {
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  return tasks.map((task) => ({
    title: task.title,
    goal: titles.get(task.goal_id) ?? null,
    scheduled_time: task.scheduled_time,
    status: task.status,
    skip_reason: task.skip_reason,
    points_earned: task.points_earned,
  }));
}

export function pointsFrom(tasks: Task[]) {
  return tasks.reduce((total, task) => total + (task.points_earned ?? 0), 0);
}

export function consistencyPct(tasks: Task[]) {
  if (!tasks.length) return 0;
  const completed = tasks.filter((task) => task.status === 'completed').length;
  return Math.round((completed / tasks.length) * 100);
}

/** Maps an AI provider failure onto 503 and everything else onto 500. */
export function aiErrorResponse(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  const status =
    message.includes('not configured') || message.includes('unavailable') ? 503 : 500;
  return NextResponse.json({ error: message }, { status });
}
