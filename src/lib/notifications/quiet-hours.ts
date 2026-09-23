import type { NotificationPreferences } from '@/types/notifications';
import { getLocalTime, parseClockTime, shiftDate, zonedTimeToUtc } from './time';

/**
 * Quiet-hours enforcement (plan P6-12).
 *
 * The window is expressed in the user's local wall clock and usually wraps
 * midnight (22:00 → 07:00), so the comparison has to handle start > end.
 * Start === end is read as "no quiet hours" rather than "quiet all day"; the
 * settings UI can produce that state and silencing a user forever would be the
 * wrong reading of an ambiguous value.
 */
export function isQuietHours(
  preferences: NotificationPreferences,
  instant: Date,
  timeZone: string,
): boolean {
  const start = parseClockTime(preferences.quiet_hours_start);
  const end = parseClockTime(preferences.quiet_hours_end);
  if (start === null || end === null || start === end) return false;

  const nowMinutes = getLocalTime(instant, timeZone).minutesOfDay;
  return start < end
    ? nowMinutes >= start && nowMinutes < end
    : nowMinutes >= start || nowMinutes < end;
}

/**
 * The instant the quiet window next opens — i.e. when a push queued now should
 * actually be delivered. Returns `instant` unchanged when it is not quiet.
 */
export function nextDeliveryTime(
  preferences: NotificationPreferences,
  instant: Date,
  timeZone: string,
): Date {
  if (!isQuietHours(preferences, instant, timeZone)) return instant;

  const end = parseClockTime(preferences.quiet_hours_end);
  if (end === null) return instant;

  const local = getLocalTime(instant, timeZone);
  const endTime = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;

  // Today's opening time if it is still ahead of us (the early-morning half of a
  // wrapping window), otherwise tomorrow's.
  const sameDay = local.minutesOfDay < end;
  const targetDate = sameDay ? local.date : shiftDate(local.date, 1);
  const opening = zonedTimeToUtc(targetDate, endTime, timeZone);

  if (!opening || opening.getTime() <= instant.getTime()) {
    // Defensive: a DST jump could land the computed opening in the past. Fall
    // back to the next whole hour rather than queueing something unreachable.
    return new Date(instant.getTime() + 3_600_000);
  }
  return opening;
}
