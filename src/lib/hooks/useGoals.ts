'use client';

import { useCallback, useEffect } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import { useGoalStore } from '@/stores/goalStore';
import type { Goal } from '@/types/goals';

export function useGoals() {
  const supabase = createClient();
  const { user, setUser } = useAuthStore();
  const {
    goals,
    isLoading,
    setGoals,
    setLoading,
    addGoal,
    updateGoal: storeUpdateGoal,
    removeGoal: storeRemoveGoal,
  } = useGoalStore();

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  const fetchGoals = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) {
      setGoals([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('goals')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false });

      if (!error && data) {
        setGoals(data as unknown as Goal[]);
      }
      return { data, error };
    } finally {
      // Always clears: a thrown query used to leave "Loading your goals…" up
      // permanently with nothing explaining why.
      setLoading(false);
    }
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

  const updateGoal = useCallback(
    async (id: string, updates: Partial<Goal>) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to update a goal');

      const { error } = await supabase
        .from('goals')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      storeUpdateGoal(id, updates);
    },
    [getEffectiveUser, storeUpdateGoal, supabase]
  );

  const archiveGoal = useCallback(
    async (id: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) return;

      const { error } = await supabase
        .from('goals')
        .update({ status: 'archived', updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      storeUpdateGoal(id, { status: 'archived' });
    },
    [getEffectiveUser, storeUpdateGoal, supabase]
  );

  const deleteGoal = useCallback(
    async (id: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) throw new Error('You must be signed in to delete a goal');

      // First delete associated tasks
      await supabase.from('tasks').delete().eq('goal_id', id).eq('user_id', currentUser.id);

      const { error } = await supabase
        .from('goals')
        .delete()
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) throw error;
      storeRemoveGoal(id);
    },
    [getEffectiveUser, storeRemoveGoal, supabase]
  );

  return {
    goals,
    isLoading,
    fetchGoals,
    createGoal,
    updateGoal,
    deleteGoal,
    removeGoal: deleteGoal,
    archiveGoal,
  };
}
