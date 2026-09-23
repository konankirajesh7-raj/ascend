import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';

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

interface AuthState {
  user: User | null;
  /**
   * Shared by every useUser() caller. This used to be per-component state that
   * only the first caller ever loaded, so a page mounted later (Settings, after
   * a client-side navigation) saw null and saved defaults over the real row.
   */
  profile: UserProfile | null;
  /** True once a profile fetch has settled for the current user. */
  profileLoaded: boolean;
  isLoading: boolean;
  isInitialized: boolean;
  setUser: (user: User | null) => void;
  setProfile: (profile: UserProfile | null) => void;
  setLoading: (loading: boolean) => void;
  markInitialized: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  profile: null,
  profileLoaded: false,
  isLoading: true,
  isInitialized: false,
  setUser: (user) =>
    set((state) =>
      // A different (or no) user invalidates the profile we were holding.
      state.user?.id === user?.id
        ? { user, isLoading: false }
        : { user, isLoading: false, profile: null, profileLoaded: false },
    ),
  setProfile: (profile) => set({ profile, profileLoaded: true }),
  setLoading: (isLoading) => set({ isLoading }),
  markInitialized: () => set({ isInitialized: true }),
}));
