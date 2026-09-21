'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useGoalStore } from '@/stores/goalStore';
import type { Goal } from '@/types/goals';

export function useGoals() {
  const supabase = createClient();
  const { user } = useAuthStore();
  const { goals, isLoading, setGoals, setLoading, addGoal, updateGoal, removeGoal } = useGoalStore();

  const fetchGoals = useCallback(async () => {
    if (!user) {
      setGoals([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.from('goals').select('*').eq('user_id', user.id).order('created_at', { ascending: false });
    if (!error) setGoals((data ?? []) as unknown as Goal[]);
    setLoading(false);
    return { data, error };
  }, [setGoals, setLoading, supabase, user]);

  useEffect(() => {
    void fetchGoals();
  }, [fetchGoals]);

  const createGoal = useCallback(async (input: Omit<Goal, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'progress_pct' | 'status'> & { tasks?: unknown[] }) => {
    if (!user) throw new Error('You must be signed in to create a goal');
    const { tasks, ...goalInput } = input;
    const { data, error } = await supabase.from('goals').insert({ ...goalInput, user_id: user.id, status: 'active', progress_pct: 0 }).select().single();
    if (error) throw error;
    const goal = data as unknown as Goal;
    addGoal(goal);
    if (tasks?.length) {
      const { error: taskError } = await supabase.from('tasks').insert(tasks.map((task) => ({ ...task as object, user_id: user.id, goal_id: goal.id })));
      if (taskError) throw taskError;
    }
    return goal;
  }, [addGoal, supabase, user]);

  const archiveGoal = useCallback(async (id: string) => {
    const { error } = await supabase.from('goals').update({ status: 'archived' }).eq('id', id).eq('user_id', user?.id);
    if (error) throw error;
    updateGoal(id, { status: 'archived' });
  }, [supabase, updateGoal, user]);

  return { goals, isLoading, fetchGoals, createGoal, updateGoal, removeGoal, archiveGoal };
}
