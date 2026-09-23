import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
  type NotificationRecipient,
  type NudgeFrequency,
} from '@/types/notifications';
import { parseClockTime, resolveTimeZone } from './time';

const NUDGE_FREQUENCIES: readonly NudgeFrequency[] = ['minimal', 'normal', 'aggressive'];
const COACHING_TONES = ['blunt', 'balanced', 'gentle'] as const;

const PROFILE_COLUMNS = 'id,timezone,coaching_tone,notification_preferences';

function asClockTime(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const minutes = parseClockTime(value);
  if (minutes === null) return fallback;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Normalises the free-form `profiles.notification_preferences` JSONB into the
 * full preference object. The settings page only writes the keys it renders, so
 * every missing key falls back to the plan's default rather than `undefined`.
 */
export function parseNotificationPreferences(raw: unknown): NotificationPreferences {
  const source = (raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  const frequency = source.nudge_frequency;
  const eod = source.eod_hour;
  const summaryTime = parseClockTime(
    typeof source.daily_summary_time === 'string' ? source.daily_summary_time : null,
  );

  let eodHour = DEFAULT_NOTIFICATION_PREFERENCES.eod_hour;
  if (typeof eod === 'number' && Number.isInteger(eod) && eod >= 0 && eod <= 23) {
    eodHour = eod;
  } else if (summaryTime !== null) {
    eodHour = Math.floor(summaryTime / 60);
  }

  return {
    push: typeof source.push === 'boolean' ? source.push : DEFAULT_NOTIFICATION_PREFERENCES.push,
    email: typeof source.email === 'boolean' ? source.email : DEFAULT_NOTIFICATION_PREFERENCES.email,
    nudge_frequency: NUDGE_FREQUENCIES.includes(frequency as NudgeFrequency)
      ? (frequency as NudgeFrequency)
      : DEFAULT_NOTIFICATION_PREFERENCES.nudge_frequency,
    quiet_hours_start: asClockTime(
      source.quiet_hours_start,
      DEFAULT_NOTIFICATION_PREFERENCES.quiet_hours_start,
    ),
    quiet_hours_end: asClockTime(
      source.quiet_hours_end,
      DEFAULT_NOTIFICATION_PREFERENCES.quiet_hours_end,
    ),
    eod_hour: eodHour,
  };
}

export interface ProfileRow {
  id: string;
  timezone?: string | null;
  coaching_tone?: string | null;
  notification_preferences?: unknown;
}

export function toRecipient(profile: ProfileRow): NotificationRecipient {
  const tone = profile.coaching_tone ?? 'balanced';
  return {
    userId: profile.id,
    timezone: resolveTimeZone(profile.timezone),
    coachingTone: (COACHING_TONES as readonly string[]).includes(tone) ? tone : 'balanced',
    preferences: parseNotificationPreferences(profile.notification_preferences),
  };
}

/** Loads every profile as a recipient. Used by the per-user sweep crons. */
export async function loadRecipients(db: SupabaseClient): Promise<NotificationRecipient[]> {
  const { data, error } = await db.from('profiles').select(PROFILE_COLUMNS);
  if (error) throw error;
  return (data ?? []).map((row) => toRecipient(row as ProfileRow));
}

/**
 * Loads only the profiles referenced by a set of rows, keyed by user id. Used by
 * the crons that start from tasks rather than from users.
 */
export async function loadRecipientMap(
  db: SupabaseClient,
  userIds: Iterable<string>,
): Promise<Map<string, NotificationRecipient>> {
  const ids = [...new Set(userIds)];
  const map = new Map<string, NotificationRecipient>();
  if (ids.length === 0) return map;

  // Supabase caps URL length, so page through the id list rather than sending
  // one enormous `in` filter.
  const chunkSize = 200;
  for (let index = 0; index < ids.length; index += chunkSize) {
    const chunk = ids.slice(index, index + chunkSize);
    const { data, error } = await db.from('profiles').select(PROFILE_COLUMNS).in('id', chunk);
    if (error) throw error;
    for (const row of data ?? []) {
      const recipient = toRecipient(row as ProfileRow);
      map.set(recipient.userId, recipient);
    }
  }
  return map;
}
