import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  NotificationEnvelope,
  NotificationRecipient,
  NotificationType,
} from '@/types/notifications';
import { isPushConfigured, sendPush } from './push';
import { isQuietHours, nextDeliveryTime } from './quiet-hours';

export interface DispatchInput {
  recipient: NotificationRecipient;
  type: NotificationType;
  title: string;
  body: string;
  /** Deep link opened when the push is tapped. */
  url?: string;
  /** Extra keys merged into `notifications.data` — used for dedupe lookups. */
  data?: Record<string, unknown>;
  /**
   * For time-sensitive items (a reminder for a task that has already come and
   * gone). A push queued behind quiet hours is dropped once this passes; the
   * row itself stays so the user still sees it in the bell.
   */
  expiresAt?: Date;
  /** Injectable clock, so callers can reuse one "now" across a whole sweep. */
  now?: Date;
}

export interface DispatchResult {
  id: string | null;
  /** True when quiet hours held the push back for /api/cron/flush-queue. */
  queued: boolean;
  /** Number of push endpoints the payload actually reached. */
  pushed: number;
  /** True when the user has push switched off in settings. */
  suppressed: boolean;
}

/**
 * The single write path for every notification the product produces.
 *
 * Insert the row, honour the push toggle and the quiet-hours window, send the
 * push, and only then mark `push_sent`. Before this existed each cron inlined
 * its own copy and none of them ever set `push_sent`, which made the column
 * useless for retry and audit.
 */
export async function dispatchNotification(
  db: SupabaseClient,
  input: DispatchInput,
): Promise<DispatchResult> {
  const now = input.now ?? new Date();
  const { recipient } = input;
  // Push-off is checked before quiet hours. Checking it after meant a
  // notification created during quiet hours was queued, and the flush later
  // pushed it to a user who had turned push off.
  const wantsPush = recipient.preferences.push !== false;
  const quiet = wantsPush && isQuietHours(recipient.preferences, now, recipient.timezone);
  const deliverAfter = quiet
    ? nextDeliveryTime(recipient.preferences, now, recipient.timezone)
    : null;

  const envelope: NotificationEnvelope = { ...input.data };
  if (input.url) envelope.url = input.url;
  if (deliverAfter) envelope.deliver_after = deliverAfter.toISOString();
  if (input.expiresAt) envelope.expires_at = input.expiresAt.toISOString();

  const { data: row, error } = await db
    .from('notifications')
    .insert({
      user_id: recipient.userId,
      type: input.type,
      title: input.title,
      body: input.body,
      data: Object.keys(envelope).length > 0 ? envelope : null,
    })
    .select('id')
    .single();

  if (error) throw error;
  const id = (row as { id: string } | null)?.id ?? null;

  if (!wantsPush) return { id, queued: false, pushed: 0, suppressed: true };
  if (quiet) return { id, queued: true, pushed: 0, suppressed: false };

  const pushed = await pushAndMark(db, recipient.userId, id, {
    title: input.title,
    body: input.body,
    url: input.url,
  });
  return { id, queued: false, pushed, suppressed: false };
}

async function pushAndMark(
  db: SupabaseClient,
  userId: string,
  notificationId: string | null,
  payload: { title: string; body: string; url?: string },
): Promise<number> {
  try {
    const result = await sendPush(db, userId, payload);
    if (result.sent > 0 && notificationId) {
      await db.from('notifications').update({ push_sent: true }).eq('id', notificationId);
    }
    return result.sent;
  } catch (error) {
    // A dead push endpoint must not lose the notification row; the flush job
    // and the in-app bell are both still fine.
    console.error('Push delivery failed for notification', notificationId, error);
    return 0;
  }
}

/**
 * True when a notification of this type already carries `key` at `dataKey`
 * since `sinceIso`. Every producer calls this so an hourly cron cannot send the
 * same message twenty-four times.
 */
export async function hasRecentNotification(
  db: SupabaseClient,
  userId: string,
  type: NotificationType,
  dataKey: string,
  value: string,
  sinceIso: string,
): Promise<boolean> {
  const { data, error } = await db
    .from('notifications')
    .select('id')
    .eq('user_id', userId)
    .eq('type', type)
    .eq(`data->>${dataKey}`, value)
    .gte('created_at', sinceIso)
    .limit(1);
  if (error) throw error;
  return (data?.length ?? 0) > 0;
}

/** Queued rows older than this with no explicit expiry are abandoned. */
const MAX_QUEUE_AGE_MS = 48 * 3_600_000;

export interface FlushResult {
  flushed: number;
  pushed: number;
  expired: number;
  skipped: boolean;
}

interface QueuedRow {
  id: string;
  user_id: string;
  title: string;
  body: string;
  created_at: string | null;
  data: NotificationEnvelope | null;
}

/**
 * Releases pushes that quiet hours held back (plan P6-12, second half).
 *
 * `deliver_after` lives inside the JSONB `data` column, so the filter uses the
 * `data->>deliver_after` accessor. ISO-8601 UTC strings sort chronologically as
 * text, which makes the `lte` comparison correct.
 */
export async function flushQueuedNotifications(
  db: SupabaseClient,
  options: { now?: Date; limit?: number } = {},
): Promise<FlushResult> {
  const now = options.now ?? new Date();
  const limit = options.limit ?? 200;

  if (!isPushConfigured()) return { flushed: 0, pushed: 0, expired: 0, skipped: true };

  const { data, error } = await db
    .from('notifications')
    .select('id,user_id,title,body,created_at,data')
    .eq('push_sent', false)
    .not('data->>deliver_after', 'is', null)
    .lte('data->>deliver_after', now.toISOString())
    .order('created_at', { ascending: true })
    .limit(limit);
  if (error) throw error;

  let flushed = 0;
  let pushed = 0;
  let expired = 0;

  const rows = (data ?? []) as QueuedRow[];
  const pushOff = await usersWithPushOff(db, [...new Set(rows.map((row) => row.user_id))]);

  for (const row of rows) {
    const envelope = row.data ?? {};
    const expiresAt = typeof envelope.expires_at === 'string' ? Date.parse(envelope.expires_at) : NaN;
    const createdAt = row.created_at ? Date.parse(row.created_at) : NaN;
    const tooOld =
      Number.isFinite(createdAt) && now.getTime() - createdAt > MAX_QUEUE_AGE_MS;
    const isExpired = (Number.isFinite(expiresAt) && expiresAt < now.getTime()) || tooOld;

    if (isExpired) {
      await releaseFromQueue(db, row.id, envelope);
      expired += 1;
      continue;
    }

    // Re-checked at send time: push may have been turned off while this sat
    // in the quiet-hours queue.
    if (pushOff.has(row.user_id)) {
      await releaseFromQueue(db, row.id, envelope);
      flushed += 1;
      continue;
    }

    const sent = await pushAndMark(db, row.user_id, row.id, {
      title: row.title,
      body: row.body,
      url: typeof envelope.url === 'string' ? envelope.url : undefined,
    });
    // Drop it out of the queue either way: a user with no live subscription
    // would otherwise be retried on every run forever.
    await releaseFromQueue(db, row.id, envelope);
    flushed += 1;
    pushed += sent;
  }

  return { flushed, pushed, expired, skipped: false };
}

async function usersWithPushOff(db: SupabaseClient, userIds: string[]): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await db
    .from('profiles')
    .select('id,notification_preferences')
    .in('id', userIds);
  // If the lookup fails, fall back to sending — the preference was honoured
  // when the notification was queued.
  if (error) return new Set();
  return new Set(
    ((data ?? []) as { id: string; notification_preferences: Record<string, unknown> | null }[])
      .filter((profile) => profile.notification_preferences?.push === false)
      .map((profile) => profile.id),
  );
}

async function releaseFromQueue(
  db: SupabaseClient,
  id: string,
  envelope: NotificationEnvelope,
): Promise<void> {
  const next: NotificationEnvelope = { ...envelope };
  delete next.deliver_after;
  delete next.expires_at;
  await db
    .from('notifications')
    .update({ data: Object.keys(next).length > 0 ? next : null })
    .eq('id', id);
}
