'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useTaskStore } from '@/stores/taskStore';
import type { Task, TaskStatus } from '@/types/tasks';

export function useTasks(goalId?: string, scheduledDate?: string) {
  const supabase = createClient();
  const { user } = useAuthStore();
  const { tasks, isLoading, setTasks, setLoading, addTask, updateTask } = useTaskStore();

  const fetchTasks = useCallback(async () => {
    if (!user) {
      setTasks([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    let query = supabase.from('tasks').select('*').eq('user_id', user.id).order('scheduled_date').order('scheduled_time');
    if (goalId) query = query.eq('goal_id', goalId);
    if (scheduledDate) query = query.eq('scheduled_date', scheduledDate);
    const { data, error } = await query;
    if (!error) setTasks((data ?? []) as unknown as Task[]);
    setLoading(false);
    return { data, error };
  }, [goalId, scheduledDate, setLoading, setTasks, supabase, user]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const createTask = useCallback(async (input: Omit<Task, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'status' | 'skip_reason' | 'completed_at' | 'points_earned'>) => {
    if (!user) throw new Error('You must be signed in to create a task');
    const { data, error } = await supabase.from('tasks').insert({ ...input, user_id: user.id, status: 'pending', points_earned: 0 }).select().single();
    if (error) throw error;
    const task = data as unknown as Task;
    addTask(task);
    return task;
  }, [addTask, supabase, user]);

  const setTaskStatus = useCallback(async (id: string, status: TaskStatus, skipReason?: string) => {
    const updates = {
      status,
      skip_reason: status === 'skipped' ? (skipReason ?? null) : null,
      completed_at: status === 'completed' ? new Date().toISOString() : null,
      points_earned: status === 'completed' ? 10 : 0,
    };
    const { error } = await supabase.from('tasks').update(updates).eq('id', id).eq('user_id', user?.id);
    if (error) throw error;
    updateTask(id, updates);
  }, [supabase, updateTask, user]);

  return { tasks, isLoading, fetchTasks, createTask, completeTask: (id: string) => setTaskStatus(id, 'completed'), skipTask: (id: string, reason: string) => setTaskStatus(id, 'skipped', reason), setTaskStatus };
}
