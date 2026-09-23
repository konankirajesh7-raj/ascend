'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import { useTaskStore } from '@/stores/taskStore';
import type { Task, TaskStatus } from '@/types/tasks';

/** Shape returned by the `complete_task` Postgres function. */
export interface TaskCompletionResult {
  points_earned: number;
  total_points: number;
  current_streak: number;
  current_level: number;
  leveled_up: boolean;
  new_badges: Array<{ badge_slug: string; badge_name: string; points_awarded: number }>;
}

export function useTasks(goalId?: string, scheduledDate?: string) {
  const supabase = createClient();
  const { user, setUser } = useAuthStore();
  const { tasks, isLoading, setTasks, setLoading, addTask, updateTask } = useTaskStore();

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  const fetchTasks = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let query = supabase
      .from('tasks')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('scheduled_date')
      .order('scheduled_time');

    if (goalId) query = query.eq('goal_id', goalId);
    if (scheduledDate) query = query.eq('scheduled_date', scheduledDate);

    try {
      const { data, error } = await query;
      if (!error && data) {
        setTasks(data as unknown as Task[]);
      }
      return { data, error };
    } finally {
      setLoading(false);
    }
  }, [getEffectiveUser, goalId, scheduledDate, setLoading, setTasks, supabase]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const createTask = useCallback(
    async (
      input: Omit<
        Task,
        | 'id'
        | 'user_id'
        | 'created_at'
        | 'updated_at'
        | 'status'
        | 'skip_reason'
        | 'completed_at'
        | 'points_earned'
      >
    ) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to create a task');

      const { data, error } = await supabase
        .from('tasks')
        .insert({
          ...input,
          user_id: currentUser.id,
          status: 'pending',
          points_earned: 0,
        })
        .select()
        .single();

      if (error) throw error;
      const task = data as unknown as Task;
      addTask(task);
      return task;
    },
    [addTask, getEffectiveUser, supabase]
  );

  /**
   * Completing a task is resolved entirely in Postgres by `complete_task`,
   * which owns the points formula, the daily consistency bonus, the streak
   * recalculation, the level check and badge evaluation as one atomic unit.
   * Doing this client-side previously let points diverge from the spec and
   * fail silently against RLS.
   */
  const completeTask = useCallback(
    async (id: string): Promise<TaskCompletionResult> => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to update a task');

      const { data, error } = await supabase.rpc('complete_task', { p_task_id: id });
      if (error) throw error;

      const result = (Array.isArray(data) ? data[0] : data) as TaskCompletionResult | undefined;

      updateTask(id, {
        status: 'completed',
        skip_reason: null,
        completed_at: new Date().toISOString(),
        points_earned: result?.points_earned ?? 0,
      });

      return {
        points_earned: result?.points_earned ?? 0,
        total_points: result?.total_points ?? 0,
        current_streak: result?.current_streak ?? 0,
        current_level: result?.current_level ?? 1,
        leveled_up: result?.leveled_up ?? false,
        new_badges: result?.new_badges ?? [],
      };
    },
    [getEffectiveUser, supabase, updateTask]
  );

  const setTaskStatus = useCallback(
    async (id: string, status: TaskStatus, skipReason?: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to update a task');

      if (status === 'completed') {
        await completeTask(id);
        return;
      }

      const updates = {
        status,
        skip_reason: status === 'skipped' || status === 'missed' ? (skipReason ?? null) : null,
        completed_at: null,
        points_earned: 0,
      };

      const { error } = await supabase
        .from('tasks')
        .update(updates)
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      updateTask(id, updates);
    },
    [completeTask, getEffectiveUser, supabase, updateTask]
  );

  return {
    tasks,
    isLoading,
    fetchTasks,
    createTask,
    completeTask,
    skipTask: (id: string, reason: string) => setTaskStatus(id, 'skipped', reason),
    setTaskStatus,
  };
}
