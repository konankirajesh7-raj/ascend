'use client';

import { useCallback, useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { format } from 'date-fns';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import { getProgressToNextLevel } from '@/lib/utils/levels';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import type { Task } from '@/types/tasks';
import type { Goal } from '@/types/goals';

export interface ProgressStats {
  totalPoints: number;
  weeklyPoints: number;
  currentLevel: number;
  currentStreak: number;
  longestStreak: number;
  tasksCompleted: number;
  tasksTotal: number;
  activeGoals: number;
}

const emptyStats: ProgressStats = {
  totalPoints: 0, weeklyPoints: 0, currentLevel: 1, currentStreak: 0,
  longestStreak: 0, tasksCompleted: 0, tasksTotal: 0, activeGoals: 0,
};

/**
 * Level progress is derived from the cumulative thresholds in
 * `src/styles/theme.ts` (plan section 9.2). An earlier linear
 * `level * 100` approximation lived here and disagreed with them.
 */
export function levelProgress(points: number) {
  return getProgressToNextLevel(points).percentage;
}

interface ProgressState {
  stats: ProgressStats;
  tasks: Task[];
  isLoading: boolean;
  hasLoaded: boolean;
  error: string | null;
}

/**
 * One snapshot, shared by every consumer.
 *
 * This used to be per-instance `useState`, so the six components that read it
 * each ran their own three-query fetch, and a `refresh()` on one of them left
 * the other five showing stale numbers — completing a task on the dashboard
 * never moved the XP card. A module-level store gives one fetch, one refresh
 * and one set of numbers.
 */
const useProgressStore = create<ProgressState>(() => ({
  stats: emptyStats,
  tasks: [],
  isLoading: true,
  hasLoaded: false,
  error: null,
}));

let inFlight: Promise<void> | null = null;
let rerunRequested = false;

async function loadProgress(): Promise<void> {
  const supabase = createClient();
  // Prefer the user the auth store already holds. The bounded lookup returns
  // null on timeout, which is indistinguishable from "signed out" — trusting
  // it alone left the dashboard showing zeros for the rest of the session.
  const user = useAuthStore.getState().user ?? (await resolveUserFast(supabase));

  if (!user) {
    // Not marked as loaded: when the session does arrive, useProgressStats
    // refetches on the user id changing.
    useProgressStore.setState({
      stats: emptyStats, tasks: [], isLoading: false, hasLoaded: false, error: null,
    });
    return;
  }

  // Only the very first load blanks the UI; later refreshes update in place.
  useProgressStore.setState((state) => ({ isLoading: !state.hasLoaded, error: null }));

  try {
    const [statsResult, tasksResult, goalsResult] = await Promise.all([
      supabase.from('user_stats').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('tasks').select('*').eq('user_id', user.id).order('scheduled_date').order('scheduled_time'),
      supabase.from('goals').select('id,status').eq('user_id', user.id),
    ]);
    if (statsResult.error) throw statsResult.error;
    if (tasksResult.error) throw tasksResult.error;
    if (goalsResult.error) throw goalsResult.error;

    const row = statsResult.data;
    const allTasks = (tasksResult.data ?? []) as unknown as Task[];

    useProgressStore.setState({
      tasks: allTasks,
      stats: {
        totalPoints: row?.total_points ?? allTasks.reduce((sum, task) => sum + (task.points_earned || 0), 0),
        weeklyPoints: row?.weekly_points ?? 0,
        currentLevel: row?.current_level ?? 1,
        currentStreak: row?.current_streak ?? 0,
        longestStreak: row?.longest_streak ?? 0,
        tasksCompleted: row?.tasks_completed ?? allTasks.filter((task) => task.status === 'completed').length,
        tasksTotal: row?.tasks_total ?? allTasks.length,
        activeGoals: ((goalsResult.data ?? []) as Goal[]).filter((goal) => goal.status === 'active').length,
      },
      isLoading: false,
      hasLoaded: true,
      error: null,
    });
  } catch (err) {
    useProgressStore.setState({
      isLoading: false,
      hasLoaded: true,
      error: err instanceof Error ? err.message : 'Unable to load progress',
    });
  }
}

/**
 * Deduplicates concurrent mounts onto a single round of queries. A request
 * that arrives mid-flight (typically the session resolving while a timed-out
 * load is still running) schedules one more pass instead of being dropped.
 */
function fetchProgress(): Promise<void> {
  if (inFlight) {
    rerunRequested = true;
    return inFlight;
  }
  inFlight = loadProgress().finally(() => {
    inFlight = null;
    if (rerunRequested) {
      rerunRequested = false;
      void fetchProgress();
    }
  });
  return inFlight;
}

export function useProgressStats() {
  const stats = useProgressStore((state) => state.stats);
  const tasks = useProgressStore((state) => state.tasks);
  const isLoading = useProgressStore((state) => state.isLoading);
  const error = useProgressStore((state) => state.error);

  // Refetch when the signed-in user changes — including the moment a
  // session that timed out at first load finally resolves.
  const userId = useAuthStore((state) => state.user?.id ?? null);
  useEffect(() => {
    void fetchProgress();
  }, [userId]);

  const refresh = useCallback(() => fetchProgress(), []);

  /**
   * Folds a `complete_task` result straight into the shared snapshot. The RPC
   * already returns the authoritative points, streak and level, so the UI can
   * settle immediately instead of waiting on another round-trip.
   */
  const applyCompletion = useCallback((taskId: string, result: TaskCompletionResult) => {
    useProgressStore.setState((state) => {
      const alreadyCompleted = state.tasks.some(
        (task) => task.id === taskId && task.status === 'completed'
      );
      return {
        tasks: state.tasks.map((task) =>
          task.id === taskId
            ? {
                ...task,
                status: 'completed' as const,
                completed_at: task.completed_at ?? new Date().toISOString(),
                points_earned: result.points_earned,
              }
            : task
        ),
        stats: {
          ...state.stats,
          totalPoints: result.total_points,
          weeklyPoints: state.stats.weeklyPoints + result.points_earned,
          currentLevel: result.current_level,
          currentStreak: result.current_streak,
          longestStreak: Math.max(state.stats.longestStreak, result.current_streak),
          tasksCompleted: alreadyCompleted
            ? state.stats.tasksCompleted
            : state.stats.tasksCompleted + 1,
        },
      };
    });
  }, []);

  const today = format(new Date(), 'yyyy-MM-dd');
  const todayTasks = useMemo(
    () => tasks.filter((task) => task.scheduled_date === today),
    [tasks, today]
  );

  return { stats, tasks, todayTasks, isLoading, error, refresh, applyCompletion };
}
