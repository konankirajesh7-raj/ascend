/**
 * Timezone helpers for the background jobs.
 *
 * Every cron runs on a UTC clock but has to reason about each user's local wall
 * clock: "is it their midnight", "has their day ended", "is 19:00 for them past
 * yet". Doing that with `new Date(`${date}T${time}Z`)` silently assumes every
 * user lives in UTC, which is the bug this module exists to remove.
 *
 * Implemented on Intl rather than a date library so it adds no dependency and
 * stays correct across DST transitions.
 */

const timeZoneCache = new Map<string, string>();

/** Returns `timeZone` when the runtime knows it, otherwise 'UTC'. */
export function resolveTimeZone(timeZone: string | null | undefined): string {
  const candidate = (timeZone ?? '').trim() || 'UTC';
  const cached = timeZoneCache.get(candidate);
  if (cached) return cached;
  let resolved = 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    resolved = candidate;
  } catch {
    resolved = 'UTC';
  }
  timeZoneCache.set(candidate, resolved);
  return resolved;
}

export interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday … 6 = Saturday, in the user's timezone. */
  weekday: number;
  /** 'YYYY-MM-DD' in the user's timezone. */
  date: string;
  /** 'HH:mm' in the user's timezone. */
  time: string;
  /** Minutes elapsed since local midnight. */
  minutesOfDay: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

/** Breaks a UTC instant into the wall-clock fields a user in `timeZone` sees. */
export function getLocalTime(instant: Date, timeZone: string): LocalTime {
  const zone = resolveTimeZone(timeZone);
  const parts = formatterFor(zone).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');

  const year = read('year');
  const month = read('month');
  const day = read('day');
  const hour = read('hour');
  const minute = read('minute');
  const second = read('second');

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
    date: `${pad(year, 4)}-${pad(month)}-${pad(day)}`,
    time: `${pad(hour)}:${pad(minute)}`,
    minutesOfDay: hour * 60 + minute,
  };
}

/** Offset of `timeZone` from UTC, in milliseconds, at the given instant. */
function offsetMs(instant: Date, timeZone: string): number {
  const local = getLocalTime(instant, timeZone);
  const asIfUtc = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );
  return asIfUtc - instant.getTime();
}

/**
 * The UTC instant at which the clock in `timeZone` reads the given wall time.
 *
 * The second pass re-reads the offset at the candidate instant so DST
 * transitions resolve correctly. A spring-forward gap has no matching instant
 * at all (02:30 simply never happens), and there the first guess is used: that
 * is the first real instant *after* the skipped hour, so a task scheduled
 * inside the gap fires late rather than an hour early.
 */
export function zonedWallClockToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const zone = resolveTimeZone(timeZone);
  const naive = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstGuess = naive - offsetMs(new Date(naive), zone);
  const refined = naive - offsetMs(new Date(firstGuess), zone);

  const readBack = getLocalTime(new Date(refined), zone);
  if (readBack.hour !== hour || readBack.minute !== minute) return new Date(firstGuess);
  return new Date(refined);
}

/** Parses 'HH:mm' (or 'HH:mm:ss') into minutes since midnight, or null. */
export function parseClockTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

/** Converts a 'YYYY-MM-DD' + 'HH:mm[:ss]' pair in `timeZone` to a UTC instant. */
export function zonedTimeToUtc(
  localDate: string,
  localTime: string,
  timeZone: string,
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim());
  const minutes = parseClockTime(localTime);
  if (!dateMatch || minutes === null) return null;
  return zonedWallClockToUtc(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    Math.floor(minutes / 60),
    minutes % 60,
    timeZone,
  );
}

/** Shifts a 'YYYY-MM-DD' string by whole days without touching timezones. */
export function shiftDate(localDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate.trim());
  if (!match) return localDate;
  const shifted = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) + days * 86_400_000,
  );
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}`;
}

/** 'YYYY-MM-DD' for a UTC instant, used for UTC-side query windows. */
export function utcDateString(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/** Whole days between two 'YYYY-MM-DD' strings (later - earlier). */
export function daysBetween(earlier: string, later: string): number {
  const a = Date.parse(`${earlier}T00:00:00Z`);
  const b = Date.parse(`${later}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}
