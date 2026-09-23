'use client';

import { useCallback, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore, type UserProfile } from '@/stores/authStore';

export type { UserProfile };

/*
 * Auth is started once per page load, not once per component.
 *
 * The previous version ran initialisation inside each useUser() effect,
 * guarded by a global "initialized" flag. Only the first caller ever loaded
 * the profile — every later one (Settings, after client-side navigation) saw
 * null and saved defaults over the user's real preferences. The same effect
 * listed that flag as a dependency, so the moment init finished it re-ran,
 * unsubscribed from auth events and never subscribed again.
 */
let authStarted = false;
let inflightProfile: { userId: string; promise: Promise<void> } | null = null;

function loadProfile(supabase: SupabaseClient, userId: string): Promise<void> {
  // Several components mount at once; they share one request.
  if (inflightProfile?.userId === userId) return inflightProfile.promise;

  const promise = (async () => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      // The user may have signed out or switched while this was in flight.
      if (useAuthStore.getState().user?.id !== userId) return;
      if (!error) useAuthStore.getState().setProfile((data as UserProfile | null) ?? null);
    } catch {
      // Leave profileLoaded false so the next mount retries.
    } finally {
      if (inflightProfile?.userId === userId) inflightProfile = null;
    }
  })();

  inflightProfile = { userId, promise };
  return promise;
}

function startAuth(supabase: SupabaseClient) {
  if (authStarted) return;
  authStarted = true;

  void (async () => {
    // Bounded: an unbounded getUser() can hang on supabase-js's Web Lock.
    const user = await resolveUserFast(supabase);
    const state = useAuthStore.getState();
    state.setUser(user);
    state.setLoading(false);
    state.markInitialized();
    if (user) void loadProfile(supabase, user.id);
  })();

  // Deliberately never unsubscribed: the browser client is a singleton and
  // this must observe sign-out and token refresh for the whole session. It
  // also delivers INITIAL_SESSION, which corrects a timed-out lookup above.
  supabase.auth.onAuthStateChange((_event, session) => {
    const next = session?.user ?? null;
    const state = useAuthStore.getState();
    state.setUser(next);
    state.setLoading(false);
    state.markInitialized();
    if (next) {
      // Deferred: supabase-js holds its auth lock while this callback runs,
      // and a query issued inside it can deadlock on that same lock.
      setTimeout(() => {
        void loadProfile(supabase, next.id);
      }, 0);
    }
  });
}

export function useUser() {
  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const profileLoaded = useAuthStore((state) => state.profileLoaded);
  const isLoading = useAuthStore((state) => state.isLoading);
  const setUser = useAuthStore((state) => state.setUser);
  const setProfile = useAuthStore((state) => state.setProfile);
  const supabase = createClient();
  const router = useRouter();

  useEffect(() => {
    startAuth(supabase);
  }, [supabase]);

  // Covers a component mounting after a failed or not-yet-run profile load.
  useEffect(() => {
    if (user && !profileLoaded) void loadProfile(supabase, user.id);
  }, [supabase, user, profileLoaded]);

  const refreshProfile = useCallback(async () => {
    if (user) await loadProfile(supabase, user.id);
  }, [supabase, user]);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Signing out locally below is what matters to the user.
    } finally {
      setUser(null);
      // router.replace + refresh clears the cached RSC payload for the
      // protected routes; a raw window.location assignment bypassed the
      // router and full-reloaded the app.
      router.replace('/login');
      router.refresh();
    }
  }, [supabase, setUser, router]);

  /**
   * Writes only the fields passed in and returns the error rather than
   * swallowing it, so callers can tell the user when a save did not happen.
   */
  const updateProfile = useCallback(
    async (updates: Partial<UserProfile>): Promise<{ data: UserProfile | null; error: Error | null }> => {
      if (!user) return { data: null, error: new Error('You are signed out.') };
      try {
        const { data, error } = await supabase
          .from('profiles')
          .update({ ...updates, updated_at: new Date().toISOString() })
          .eq('id', user.id)
          .select()
          .single();

        if (error) return { data: null, error: new Error(error.message) };
        setProfile(data as UserProfile);
        return { data: data as UserProfile, error: null };
      } catch (err) {
        return { data: null, error: err instanceof Error ? err : new Error('Could not save.') };
      }
    },
    [supabase, user, setProfile],
  );

  return {
    user,
    profile,
    profileLoaded,
    isLoading,
    signOut,
    updateProfile,
    refreshProfile,
  };
}
