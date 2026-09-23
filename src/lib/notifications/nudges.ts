import type { NudgeFrequency, NudgeLevel } from '@/types/notifications';
import { daysBetween } from './time';

/** A single task the missed-task detector has already marked `missed`. */
export interface MissRecord {
  id: string;
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  goal_title?: string | null;
}

/** One task title's miss history within the lookback window. */
export interface MissPattern {
  title: string;
  /** Misses of this exact title inside the window. */
  count: number;
  lastMissedOn: string;
  /** Most frequent 'HH:mm' slot this title was scheduled at, when consistent. */
  slot: string | null;
  goalTitle: string | null;
  /** Most recently missed task with this title — used for the deep link. */
  taskId: string;
  /** Distinct titles this user missed across the whole window. */
  distinctTitles: number;
  /** Every miss in the window, regardless of title. */
  totalMisses: number;
}

function mostCommon(values: string[]): string | null {
  if (values.length === 0) return null;
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Groups a user's recent misses by task title, newest first. One pattern per
 * title, because the escalation ladder is about repeating the *same* commitment.
 */
export function summarizeMisses(history: MissRecord[]): MissPattern[] {
  const byTitle = new Map<string, MissRecord[]>();
  for (const record of history) {
    const key = record.title.trim();
    if (!key) continue;
    const bucket = byTitle.get(key);
    if (bucket) bucket.push(record);
    else byTitle.set(key, [record]);
  }

  const distinctTitles = byTitle.size;
  const totalMisses = history.length;

  return [...byTitle.entries()]
    .map(([title, records]) => {
      const sorted = [...records].sort((a, b) =>
        a.scheduled_date < b.scheduled_date ? 1 : a.scheduled_date > b.scheduled_date ? -1 : 0,
      );
      const slots = sorted
        .map((record) => record.scheduled_time?.slice(0, 5))
        .filter((slot): slot is string => Boolean(slot));
      return {
        title,
        count: sorted.length,
        lastMissedOn: sorted[0].scheduled_date,
        slot: mostCommon(slots),
        goalTitle: sorted.find((record) => record.goal_title)?.goal_title ?? null,
        taskId: sorted[0].id,
        distinctTitles,
        totalMisses,
      } satisfies MissPattern;
    })
    .sort((a, b) => b.count - a.count || (a.lastMissedOn < b.lastMissedOn ? 1 : -1));
}

/**
 * The plan's escalation ladder:
 *   0 nothing missed
 *   1 first miss of this title        -> soft reminder
 *   2 second miss of the same title   -> name it
 *   3 third+ miss of the same title   -> the slot itself is the problem
 *   4 three or more distinct titles   -> full coaching intervention
 */
export function getNudgeLevel(pattern: MissPattern): NudgeLevel {
  if (pattern.count <= 0) return 0;
  if (pattern.distinctTitles >= 3) return 4;
  if (pattern.count >= 3) return 3;
  if (pattern.count === 2) return 2;
  return 1;
}

/**
 * Nudge frequency control (plan P6-13). 'minimal' never pushes — those users
 * get their misses folded into the weekly summary instead.
 */
export function shouldNudge(level: NudgeLevel, frequency: NudgeFrequency): boolean {
  if (level <= 0) return false;
  if (frequency === 'minimal') return false;
  if (frequency === 'aggressive') return level >= 1;
  return level >= 2;
}

function describeWhen(missedOn: string, today: string): string {
  const gap = daysBetween(missedOn, today);
  if (gap <= 0) return 'today';
  if (gap === 1) return 'yesterday';
  if (gap <= 6) return `${gap} days ago`;
  return `on ${missedOn}`;
}

export interface NudgeMessage {
  title: string;
  body: string;
}

/**
 * Copy for levels 1-3. Level 4 is written by the coach model; `level4Fallback`
 * below is what goes out when the AI providers are unreachable.
 */
export function buildNudgeMessage(
  level: NudgeLevel,
  pattern: MissPattern,
  today: string,
): NudgeMessage | null {
  const when = describeWhen(pattern.lastMissedOn, today);
  const goal = pattern.goalTitle ? ` It was the one moving "${pattern.goalTitle}" forward.` : '';

  if (level === 1) {
    return {
      title: 'One block slipped',
      body: `"${pattern.title}" did not happen ${when}.${goal} Want to run it today, or move it somewhere it actually fits?`,
    };
  }
  if (level === 2) {
    return {
      title: 'That is twice now',
      body: `You skipped "${pattern.title}" ${when} too — ${pattern.count} times this week. Want to move it to a better time?`,
    };
  }
  if (level === 3) {
    const slot = pattern.slot ? `, always around ${pattern.slot}` : '';
    return {
      title: 'This is a pattern',
      body: `"${pattern.title}" has been missed ${pattern.count} times${slot}. The slot is the problem, not your effort — pick a different one.`,
    };
  }
  if (level === 4) return level4Fallback(pattern);
  return null;
}

export function level4Fallback(pattern: MissPattern): NudgeMessage {
  return {
    title: 'The week needs a rethink',
    body: `${pattern.totalMisses} blocks across ${pattern.distinctTitles} different tasks went missing this week. That is a schedule problem, not a willpower problem. Open the coach and rebuild it.`,
  };
}

/**
 * The digest 'minimal' users get inside their weekly summary instead of pushes.
 * Returns an empty array when there is nothing worth reporting.
 */
export function buildNudgeDigest(patterns: MissPattern[]): string[] {
  return patterns
    .filter((pattern) => pattern.count >= 2)
    .slice(0, 5)
    .map((pattern) => {
      const slot = pattern.slot ? ` scheduled for ${pattern.slot}` : '';
      return `"${pattern.title}"${slot} was missed ${pattern.count} times.`;
    });
}
