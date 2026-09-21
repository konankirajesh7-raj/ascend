'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import { useGoalStore } from '@/stores/goalStore';
import type { Goal } from '@/types/goals';

export function useGoals() {
  const supabase = createClient();
  const { user, setUser } = useAuthStore();
  const { goals, isLoading, setGoals, setLoading, addGoal, updateGoal, removeGoal } = useGoalStore();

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

  const fetchGoals = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) {
      setGoals([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('goals')
      .select('*')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setGoals(data as unknown as Goal[]);
    }
    setLoading(false);
    return { data, error };
  }, [getEffectiveUser, setGoals, setLoading, supabase]);

  useEffect(() => {
    void fetchGoals();
  }, [fetchGoals]);

  const createGoal = useCallback(
    async (
      input: Omit<Goal, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'progress_pct' | 'status'> & {
        tasks?: unknown[];
      }
    ) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to create a goal');

      const { tasks, ...goalInput } = input;
      const { data, error } = await supabase
        .from('goals')
        .insert({
          ...goalInput,
          user_id: currentUser.id,
          status: 'active',
          progress_pct: 0,
        })
        .select()
        .single();

      if (error) throw error;
      const goal = data as unknown as Goal;
      addGoal(goal);

      if (tasks?.length) {
        const { error: taskError } = await supabase.from('tasks').insert(
          tasks.map((task) => ({
            ...(task as object),
            user_id: currentUser.id,
            goal_id: goal.id,
          }))
        );
        if (taskError) {
          console.error('Failed to create tasks for goal:', taskError);
        }
      }
      return goal;
    },
    [addGoal, getEffectiveUser, supabase]
  );

  const archiveGoal = useCallback(
    async (id: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) return;

      const { error } = await supabase
        .from('goals')
        .update({ status: 'archived' })
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      updateGoal(id, { status: 'archived' });
    },
    [getEffectiveUser, supabase, updateGoal]
  );

  return { goals, isLoading, fetchGoals, createGoal, updateGoal, removeGoal, archiveGoal };
}
