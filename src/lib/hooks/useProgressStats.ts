'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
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

export function pointsForLevel(level: number) { return Math.max(100, level * 100); }
export function levelProgress(points: number, level: number) {
  const start = level <= 1 ? 0 : pointsForLevel(level - 1);
  const end = pointsForLevel(level);
  return Math.max(0, Math.min(100, ((points - start) / Math.max(1, end - start)) * 100));
}

export function useProgressStats() {
  const supabase = createClient();
  const { user } = useAuthStore();
  const [stats, setStats] = useState<ProgressStats>(emptyStats);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    if (!user) { setStats(emptyStats); setTasks([]); setIsLoading(false); return; }
    setIsLoading(true); setError(null);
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
      setTasks(allTasks);
      setStats({
        totalPoints: row?.total_points ?? allTasks.reduce((sum, task) => sum + (task.points_earned || 0), 0),
        weeklyPoints: row?.weekly_points ?? 0,
        currentLevel: row?.current_level ?? 1,
        currentStreak: row?.current_streak ?? 0,
        longestStreak: row?.longest_streak ?? 0,
        tasksCompleted: row?.tasks_completed ?? allTasks.filter((task) => task.status === 'completed').length,
        tasksTotal: row?.tasks_total ?? allTasks.length,
        activeGoals: ((goalsResult.data ?? []) as Goal[]).filter((goal) => goal.status === 'active').length,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load progress');
    } finally { setIsLoading(false); }
  }, [supabase, user]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchStats(); }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchStats]);
  const today = new Date().toISOString().slice(0, 10);
  const todayTasks = useMemo(() => tasks.filter((task) => task.scheduled_date === today), [tasks, today]);
  return { stats, tasks, todayTasks, isLoading, error, refresh: fetchStats };
}
