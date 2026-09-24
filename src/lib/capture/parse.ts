// English only: the full package would ship a dozen locales to the browser.
import * as chronoEn from 'chrono-node/en';
import type { ParsedResult } from 'chrono-node';
import type { Priority } from '@/lib/circulars/schema';
import { getLocalTime } from '@/lib/notifications/time';

/**
 * Quick capture without AI: "submit lab record by Friday 5pm" → a title, a
 * date and a time, read by chrono-node in the student's timezone. Runs in the
 * browser (the live "Fri 25 Sep · 17:00" chip while typing) and on the server
 * (single tasks never wait for a model). Anything harder — several tasks in
 * one line, Telugu, a spoken ramble with corrections, a photo — goes to the AI.
 */

export const RECURRENCES = ['once', 'daily', 'weekdays', 'weekly'] as const;
export type Recurrence = (typeof RECURRENCES)[number];

export interface When {
  date: string;
  time: string | null;
  /** The words that gave the date, e.g. "Friday 5pm". */
  text: string;
  index: number;
}

export interface QuickTask {
  title: string;
  date: string | null;
  time: string | null;
  /** "by Friday" — the date is when it is due, not when to do it. */
  deadline: boolean;
  minutes: number | null;
  priority: Priority | null;
  recurrence: Recurrence;
  when_text: string | null;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** Minutes east of UTC for the timezone at that instant (IST → 330). */
export function utcOffsetMinutes(instant: Date, timeZone: string): number {
  const local = getLocalTime(instant, timeZone);
  const asUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

/** The first date or time phrase in English text, as the student's clock reads it. */
export function findWhen(text: string, now: Date, timeZone: string): When | null {
  let results: ParsedResult[];
  try {
    results = chronoEn.parse(text, { instant: now, timezone: utcOffsetMinutes(now, timeZone) }, { forwardDate: true });
  } catch {
    return null;
  }
  const hit = results[0];
  if (!hit) return null;
  const start = hit.start;
  const date = `${start.get('year')}-${pad(start.get('month') ?? 1)}-${pad(start.get('day') ?? 1)}`;
  const time = start.isCertain('hour') ? `${pad(start.get('hour') ?? 0)}:${pad(start.get('minute') ?? 0)}` : null;
  return { date, time, text: hit.text, index: hit.index };
}

const DEADLINE = /\b(by|before|due|deadline|till|until|no later than|last date|latest)\b/i;
const RECURRING: [RegExp, Recurrence][] = [
  [/\b(every ?day|daily|each day|every night|every morning)\b/i, 'daily'],
  [/\b(every weekday|weekdays|mon(day)?\s*(-|to)\s*fri(day)?)\b/i, 'weekdays'],
  [/\b(every week|weekly|every (mon|tues|wednes|thurs|fri|satur|sun)day)\b/i, 'weekly'],
];
const PRIORITY_WORDS: [RegExp, Priority][] = [
  [/(!!!|\bcritical\b|\btop priority\b)/i, 'critical'],
  [/(!!|\burgent(ly)?\b|\basap\b|\bimportant\b|\bhigh priority\b)/i, 'high'],
  [/(\blow priority\b|\bwhenever\b|\bsomeday\b|\bno rush\b)/i, 'low'],
];
// "for 2 hours" is how long; "in 2 hours" is when, and stays for chrono.
const DURATION = /(?<!\bin\s)\b(?:for\s+)?(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\b/i;
const FILLER = /^(?:(?:please\s+)?remind me to|i (?:need|have|want|got) to|i should|todo:?|to do:?|task:?|[-•*]\s*)\s*/i;
const DANGLING = /(?:\s+|^)(?:by|on|at|before|due|till|until|for|from|this|next|the|in|and|,|-|–|\.)\s*$/i;

/** Several tasks, another language, or a long ramble: the AI splits it better than rules. */
export function needsAi(text: string): boolean {
  const trimmed = text.trim();
  return (
    /[\n;,]/.test(trimmed) ||
    /\b(and then|also|plus|another one|no wait|actually|i mean)\b/i.test(trimmed) ||
    trimmed.length > 100 ||
    // Telugu and other non-Latin scripts (chrono only reads English).
    /[^\u0000-\u024F\u2000-\u206F\u20B9]/.test(trimmed)
  );
}

function tidyTitle(raw: string): string {
  let title = raw.replace(/\s+/g, ' ').trim().replace(FILLER, '');
  for (let pass = 0; pass < 4 && DANGLING.test(title); pass += 1) title = title.replace(DANGLING, '').trim();
  title = title.replace(/^[,.\-–:\s]+|[,.\-–:\s]+$/g, '');
  return title ? title[0].toUpperCase() + title.slice(1) : '';
}

/** One task from one short line of English. */
export function quickParse(input: string, now: Date, timeZone: string): QuickTask {
  // How long first: chrono would read "for 2 hours" as two hours from now.
  let minutes: number | null = null;
  const duration = input.match(DURATION);
  if (duration) {
    const amount = Number(duration[1]);
    minutes = Math.round(/^h/i.test(duration[2]) ? amount * 60 : amount);
  }
  const text = duration ? input.replace(DURATION, ' ') : input;

  const when = findWhen(text, now, timeZone);
  let rest = when ? `${text.slice(0, when.index)} ${text.slice(when.index + when.text.length)}` : text;

  const recurrence = RECURRING.find(([pattern]) => pattern.test(rest))?.[1] ?? 'once';
  for (const [pattern] of RECURRING) rest = rest.replace(pattern, ' ');

  const priority = PRIORITY_WORDS.find(([pattern]) => pattern.test(rest))?.[1] ?? null;
  for (const [pattern] of PRIORITY_WORDS) rest = rest.replace(pattern, ' ');

  // "by" right before the date words (or "due" anywhere) marks a deadline.
  const before = when ? text.slice(Math.max(0, when.index - 16), when.index) : '';
  const deadline = Boolean(when) && (DEADLINE.test(before) || /\bdue\b/i.test(text));

  return {
    title: tidyTitle(rest) || tidyTitle(text),
    date: when?.date ?? null,
    time: when?.time ?? null,
    deadline,
    minutes: minutes && minutes >= 5 && minutes <= 480 ? minutes : null,
    priority,
    recurrence,
    when_text: when?.text ?? null,
  };
}
