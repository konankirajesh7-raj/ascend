'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

export interface UserProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  timezone: string;
  coaching_tone: 'blunt' | 'balanced' | 'gentle';
  notification_preferences: Record<string, unknown>;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export function useUser() {
  const { user, isLoading, setUser, setLoading, isInitialized, markInitialized } = useAuthStore();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const supabase = createClient();
  const router = useRouter();
  const hasStartedRef = useRef(false);

  const fetchProfile = useCallback(async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (!error && data) {
        setProfile(data as UserProfile);
      }
    } catch {
      // Profile fetch failure should never crash the app
    }
  }, [supabase]);

  useEffect(() => {
    if (isInitialized || hasStartedRef.current) return;
    hasStartedRef.current = true;

    let isMounted = true;

    const initAuth = async () => {
      try {
        // Safe timeout race: Never allow a hanging Web Lock or network call to block auth resolution
        const timeoutPromise = new Promise<{ data: { user: null }; error: Error }>((resolve) =>
          setTimeout(() => resolve({ data: { user: null }, error: new Error('Auth timeout') }), 2500)
        );

        const result = await Promise.race([
          supabase.auth.getUser(),
          timeoutPromise,
        ]);

        const authUser = result.data?.user ?? null;

        if (isMounted) {
          setUser(authUser);
          if (authUser) {
            // Fetch profile asynchronously without blocking auth state resolution
            void fetchProfile(authUser.id);
          }
        }
      } catch {
        if (isMounted) {
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
          markInitialized();
        }
      }
    };

    void initAuth();

    // Listen for auth state changes (sign in, sign out, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event: AuthChangeEvent, session: Session | null) => {
        if (!isMounted) return;
        const currentUser = session?.user ?? null;
        setUser(currentUser);
        setLoading(false);
        markInitialized();
        if (currentUser) {
          // Fetch profile in detached async call to avoid Web Lock deadlocks inside onAuthStateChange
          setTimeout(() => {
            if (isMounted) void fetchProfile(currentUser.id);
          }, 0);
        } else {
          setProfile(null);
        }
      }
    );

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [supabase, setUser, setLoading, fetchProfile, isInitialized, markInitialized]);

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut();
    } catch {
      // Ignore signout errors
    } finally {
      setUser(null);
      setProfile(null);
      // router.replace + refresh clears the cached RSC payload for the
      // protected routes; a raw window.location assignment bypassed the
      // router and full-reloaded the app.
      router.replace('/login');
      router.refresh();
    }
  }, [supabase, setUser, router]);

  const updateProfile = useCallback(async (updates: Partial<UserProfile>) => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', user.id)
        .select()
        .single();

      if (!error && data) {
        setProfile(data as UserProfile);
      }
      return { data, error };
    } catch (err) {
      return { data: null, error: err };
    }
  }, [supabase, user]);

  return {
    user,
    profile,
    isLoading,
    signOut,
    updateProfile,
  };
}
