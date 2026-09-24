// Badge display metadata + the read model for badges the server has awarded.
//
// Earning is decided in Postgres (`check_badges`, called from `complete_task`)
// and persisted in `public.user_badges`. The client used to re-derive "earned"
// from whatever task rows it happened to have loaded, which silently disagreed
// with the server — goal-based badges could never unlock and the time-of-day
// badges tested the *scheduled* time instead of the completion time. The
// definitions below are now purely presentational: icon, copy, rarity, and the
// one-line criteria shown in the detail modal. `slug` on `public.badges`
// matches the `id` field here.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import type { BadgeRarity } from '@/lib/utils/celebrate';
import { channelNonce } from '@/lib/utils/channelNonce';

export interface BadgeDefinition {
  id: string;
  name: string;
  description: string;
  /** Plain-language statement of what unlocks it, shown in the detail modal. */
  criteria: string;
  icon: string;
  category: 'streak' | 'completion' | 'consistency' | 'milestone' | 'comeback' | 'special' | 'notices';
  rarity: BadgeRarity;
  points_value: number;
  requirement: Record<string, unknown>;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  { id: 'first-step', name: 'First Step', description: 'Complete your first task', criteria: 'Complete one scheduled task', icon: '👣', category: 'milestone', rarity: 'common', points_value: 10, requirement: { type: 'tasks_completed', value: 1 } },
  { id: 'first-flame', name: 'First Flame', description: '3-day streak', criteria: 'Complete at least one task on three consecutive days', icon: '🔥', category: 'streak', rarity: 'common', points_value: 25, requirement: { type: 'streak', value: 3 } },
  { id: 'goal-setter', name: 'Goal Setter', description: 'Create your first goal', criteria: 'Create one goal', icon: '🎯', category: 'milestone', rarity: 'common', points_value: 10, requirement: { type: 'goals_created', value: 1 } },
  { id: 'week-warrior', name: 'Week Warrior', description: '7-day streak', criteria: 'Keep a streak alive for seven consecutive days', icon: '⚡', category: 'streak', rarity: 'rare', points_value: 50, requirement: { type: 'streak', value: 7 } },
  { id: 'perfect-day', name: 'Perfect Day', description: '100% of tasks in a day', criteria: 'Finish every task scheduled for a single day', icon: '⭐', category: 'consistency', rarity: 'common', points_value: 30, requirement: { type: 'perfect_day', value: 1 } },
  { id: 'perfect-week', name: 'Perfect Week', description: '100% of tasks for a full week', criteria: 'Finish every task scheduled across seven straight days', icon: '🌟', category: 'consistency', rarity: 'epic', points_value: 100, requirement: { type: 'perfect_week', value: 1 } },
  { id: 'goal-getter', name: 'Goal Getter', description: 'Complete your first goal', criteria: 'Mark one goal as completed', icon: '🏆', category: 'completion', rarity: 'rare', points_value: 75, requirement: { type: 'goals_completed', value: 1 } },
  { id: 'comeback-kid', name: 'Comeback Kid', description: 'Resume after 3+ day break', criteria: 'Complete a task after three or more days away', icon: '💪', category: 'comeback', rarity: 'rare', points_value: 50, requirement: { type: 'comeback', value: 3 } },
  { id: 'fortnight-fire', name: 'Fortnight Fire', description: '14-day streak', criteria: 'Keep a streak alive for fourteen consecutive days', icon: '🔥🔥', category: 'streak', rarity: 'epic', points_value: 100, requirement: { type: 'streak', value: 14 } },
  { id: 'month-master', name: 'Month Master', description: '30-day streak', criteria: 'Keep a streak alive for thirty consecutive days', icon: '👑', category: 'streak', rarity: 'legendary', points_value: 200, requirement: { type: 'streak', value: 30 } },
  { id: 'five-goal-club', name: 'Five-Goal Club', description: '5 goals completed', criteria: 'Mark five goals as completed', icon: '🖐️', category: 'milestone', rarity: 'epic', points_value: 150, requirement: { type: 'goals_completed', value: 5 } },
  { id: 'night-owl', name: 'Night Owl', description: 'Complete a task after 10 PM', criteria: 'Complete a task after 10 PM', icon: '🦉', category: 'special', rarity: 'common', points_value: 15, requirement: { type: 'time_of_day', value: 'after_22' } },
  { id: 'early-bird', name: 'Early Bird', description: 'Complete a task before 7 AM', criteria: 'Complete a task before 7 AM', icon: '🐦', category: 'special', rarity: 'common', points_value: 15, requirement: { type: 'time_of_day', value: 'before_7' } },
  { id: 'consistency-king', name: 'Consistency King', description: '70%+ completion rate for 4 weeks straight', criteria: 'Hold a 70% completion rate for four weeks running', icon: '📈', category: 'consistency', rarity: 'legendary', points_value: 250, requirement: { type: 'weekly_consistency', value: 4 } },
  { id: 'the-ascended', name: 'The Ascended', description: 'Reach Level 10', criteria: 'Reach Level 10', icon: '✨', category: 'milestone', rarity: 'legendary', points_value: 500, requirement: { type: 'level', value: 10 } },
  { id: 'deadline-slayer', name: 'Deadline Slayer', description: 'Finish 5 tasks from college notices on time', criteria: 'Complete five tasks from college notices on or before their deadlines', icon: '🗡️', category: 'notices', rarity: 'rare', points_value: 75, requirement: { type: 'circular_on_time', value: 5 } },
  { id: 'early-filer', name: 'Early Filer', description: 'Finish a notice task 3 or more days early', criteria: 'Complete a task from a college notice at least three days before its deadline', icon: '📮', category: 'notices', rarity: 'common', points_value: 40, requirement: { type: 'circular_early', value: 3 } },
  { id: 'paperwork-pro', name: 'Paperwork Pro', description: 'Keep 8 different documents in your vault', criteria: 'Save eight different kinds of documents in My profile → Documents', icon: '🗂️', category: 'notices', rarity: 'rare', points_value: 50, requirement: { type: 'vault_documents', value: 8 } },
];

export const BADGE_CATEGORIES: readonly BadgeDefinition['category'][] = [
  'streak',
  'completion',
  'consistency',
  'milestone',
  'comeback',
  'special',
  'notices',
];

export function getBadgesByCategory(category: BadgeDefinition['category']) {
  return BADGE_DEFINITIONS.filter((b) => b.category === category);
}

export function getBadgesByRarity(rarity: BadgeDefinition['rarity']) {
  return BADGE_DEFINITIONS.filter((b) => b.rarity === rarity);
}

export function getBadgeDefinition(slug: string): BadgeDefinition | undefined {
  return BADGE_DEFINITIONS.find((badge) => badge.id === slug);
}

/** One row of `user_badges`, flattened with the slug from the joined badge. */
export interface EarnedBadge {
  id: string;
  slug: string;
  earnedAt: string;
}

interface UserBadgeRow {
  id: string;
  earned_at: string | null;
  badges: { slug: string | null } | { slug: string | null }[] | null;
}

function flattenBadgeRow(row: UserBadgeRow): EarnedBadge | null {
  const joined = Array.isArray(row.badges) ? row.badges[0] : row.badges;
  if (!joined?.slug) return null;
  return {
    id: row.id,
    slug: joined.slug,
    earnedAt: row.earned_at ?? new Date().toISOString(),
  };
}

export interface UseEarnedBadgesResult {
  earned: EarnedBadge[];
  /** Slug -> ISO timestamp, for O(1) "is this unlocked, and when" lookups. */
  earnedBySlug: Map<string, string>;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /**
   * Asks Postgres to re-evaluate all 15 rules and returns whatever it awarded
   * on this call, so the caller can celebrate genuinely new unlocks.
   */
  evaluate: () => Promise<Array<{ slug: string; name: string; points: number }>>;
}

/**
 * Earned badges for the signed-in user, read from `user_badges` joined to
 * `badges` and kept live through a `postgres_changes` INSERT subscription.
 */
export function useEarnedBadges(): UseEarnedBadgesResult {
  const supabase = useMemo(() => createClient(), []);
  const [earned, setEarned] = useState<EarnedBadge[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // try/finally: a thrown query used to leave the Badges page and the
    // dashboard's Recent Activity on their loading state for good.
    try {
      const user = await resolveUserFast(supabase);
      if (!user) {
        setEarned([]);
        return;
      }
      setError(null);
      const { data, error: queryError } = await supabase
        .from('user_badges')
        .select('id, earned_at, badges!inner(slug)')
        .eq('user_id', user.id)
        .order('earned_at', { ascending: false });

      if (queryError) {
        setError(queryError.message);
      } else {
        setEarned(
          ((data ?? []) as unknown as UserBadgeRow[])
            .map(flattenBadgeRow)
            .filter((row): row is EarnedBadge => row !== null)
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your badges.');
    } finally {
      setIsLoading(false);
    }
  }, [supabase]);

  const evaluate = useCallback(async () => {
    const user = await resolveUserFast(supabase);
    if (!user) return [];
    const { data, error: rpcError } = await supabase.rpc('check_badges', { p_user_id: user.id });
    if (rpcError) {
      setError(rpcError.message);
      return [];
    }
    const awarded = (
      (data ?? []) as Array<{
        badge_slug: string;
        badge_name: string;
        points_awarded: number;
      }>
    ).map((row) => ({
      slug: row.badge_slug,
      name: row.badge_name,
      points: row.points_awarded,
    }));
    if (awarded.length > 0) await load();
    return awarded;
  }, [supabase, load]);

  useEffect(() => {
    let cancelled = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    void (async () => {
      await load();
      if (cancelled) return;
      const user = await resolveUserFast(supabase);
      if (!user || cancelled) return;

      // Unique topic per run: supabase-js caches channels by topic, and calling
      // .on() on an already-subscribed channel throws.
      const pending = supabase
        .channel(`public:user_badges:${user.id}:${channelNonce()}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'user_badges',
            filter: `user_id=eq.${user.id}`,
          },
          () => {
            void load();
          }
        )
        .subscribe();

      // Cleanup may have already run while the user lookup was in flight.
      if (cancelled) {
        void supabase.removeChannel(pending);
        return;
      }
      channel = pending;
    })();

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase, load]);

  const earnedBySlug = useMemo(
    () => new Map(earned.map((row) => [row.slug, row.earnedAt])),
    [earned]
  );

  return { earned, earnedBySlug, isLoading, error, refresh: load, evaluate };
}
