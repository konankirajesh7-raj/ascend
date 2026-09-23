import type { SupabaseClient } from '@supabase/supabase-js';
import type { NotificationRecipient } from '@/types/notifications';
import { dispatchNotification, hasRecentNotification } from './dispatch';

/** A badge is earned once, so the dedupe lookup deliberately has no time bound. */
const EPOCH = '1970-01-01T00:00:00.000Z';

interface BadgeRow {
  slug?: string | null;
  name?: string | null;
  icon?: string | null;
  description?: string | null;
}

interface EarnedRow {
  earned_at: string | null;
  badges: BadgeRow | BadgeRow[] | null;
}

function firstBadge(value: BadgeRow | BadgeRow[] | null): BadgeRow | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Evaluates the badge criteria for one user and announces anything newly earned.
 *
 * Two sources feed this: `check_badges` awards anything the user has just
 * qualified for, and the `user_badges` sweep also picks up badges that
 * `complete_task` awarded in-request — those fire the 3D celebration in the
 * browser but never produced a notification row, so they were invisible in the
 * bell and on any other device.
 */
export async function syncAchievements(
  db: SupabaseClient,
  recipient: NotificationRecipient,
  options: { now?: Date; lookbackMs?: number } = {},
): Promise<number> {
  const now = options.now ?? new Date();
  const lookbackMs = options.lookbackMs ?? 7 * 86_400_000;

  const { error: rpcError } = await db.rpc('check_badges', { p_user_id: recipient.userId });
  if (rpcError) throw rpcError;

  const since = new Date(now.getTime() - lookbackMs).toISOString();
  const { data, error } = await db
    .from('user_badges')
    .select('earned_at,badges(slug,name,icon,description)')
    .eq('user_id', recipient.userId)
    .gte('earned_at', since)
    .order('earned_at', { ascending: true });
  if (error) throw error;

  let announced = 0;
  for (const row of (data ?? []) as EarnedRow[]) {
    const badge = firstBadge(row.badges);
    const slug = badge?.slug;
    if (!slug || !badge?.name) continue;

    if (
      await hasRecentNotification(db, recipient.userId, 'achievement', 'badge_slug', slug, EPOCH)
    ) {
      continue;
    }

    const label = badge.icon ? `${badge.icon} ${badge.name}` : badge.name;
    const detail = badge.description?.trim();
    await dispatchNotification(db, {
      recipient,
      type: 'achievement',
      title: 'Badge unlocked',
      body: detail
        ? `You just earned "${label}" — ${detail}`
        : `You just earned "${label}".`,
      url: '/badges',
      data: { badge_slug: slug },
      now,
    });
    announced += 1;
  }

  return announced;
}
