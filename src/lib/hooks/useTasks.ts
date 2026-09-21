'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useTaskStore } from '@/stores/taskStore';
import type { Task, TaskStatus } from '@/types/tasks';

export function useTasks(goalId?: string, scheduledDate?: string) {
  const supabase = createClient();
  const { user, setUser } = useAuthStore();
  const { tasks, isLoading, setTasks, setLoading, addTask, updateTask } = useTaskStore();

  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    try {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (authUser) {
        setUser(authUser);
        return authUser;
      }
    } catch {
      // Ignored
    }
    return null;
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

    const { data, error } = await query;
    if (!error && data) {
      setTasks(data as unknown as Task[]);
    }
    setLoading(false);
    return { data, error };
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

  const setTaskStatus = useCallback(
    async (id: string, status: TaskStatus, skipReason?: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to update a task');

      const updates = {
        status,
        skip_reason: status === 'skipped' ? (skipReason ?? null) : null,
        completed_at: status === 'completed' ? new Date().toISOString() : null,
        points_earned: status === 'completed' ? 10 : 0,
      };

      const { error } = await supabase
        .from('tasks')
        .update(updates)
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      updateTask(id, updates);
    },
    [getEffectiveUser, supabase, updateTask]
  );

  return {
    tasks,
    isLoading,
    fetchTasks,
    createTask,
    completeTask: (id: string) => setTaskStatus(id, 'completed'),
    skipTask: (id: string, reason: string) => setTaskStatus(id, 'skipped', reason),
    setTaskStatus,
  };
}
