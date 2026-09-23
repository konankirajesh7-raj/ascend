import type { SupabaseClient } from '@supabase/supabase-js';
import { shiftDate, zonedTimeToUtc } from './time';

/** Shape shared by every cron that reads tasks with their parent goal title. */
export interface CronTaskRow {
  id: string;
  user_id: string;
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes?: number | null;
  status?: string | null;
  goal_id?: string | null;
  goals?: { title: string } | { title: string }[] | null;
}

export const CRON_TASK_COLUMNS =
  'id,user_id,title,scheduled_date,scheduled_time,duration_minutes,status,goal_id,goals(title)';

/**
 * PostgREST returns an embedded to-one relation as an object, but returns an
 * array when it cannot prove the relation is to-one. Handle both.
 */
export function relatedGoalTitle(row: CronTaskRow): string | null {
  const related = row.goals;
  if (!related) return null;
  const goal = Array.isArray(related) ? related[0] : related;
  return goal?.title ?? null;
}

/** The UTC instant a task's scheduled window starts, in its owner's timezone. */
export function taskStartUtc(row: CronTaskRow, timeZone: string): Date | null {
  if (!row.scheduled_time) return null;
  return zonedTimeToUtc(row.scheduled_date, row.scheduled_time, timeZone);
}

/**
 * The UTC instant after which a task counts as missed: its scheduled end plus a
 * grace period. An unscheduled task gets the whole local day before it counts.
 */
export function taskWindowEndUtc(
  row: CronTaskRow,
  timeZone: string,
  graceMinutes: number,
): Date | null {
  if (row.scheduled_time) {
    const start = taskStartUtc(row, timeZone);
    if (!start) return null;
    const duration = Math.max(0, row.duration_minutes ?? 0);
    return new Date(start.getTime() + (duration + graceMinutes) * 60_000);
  }
  const endOfDay = zonedTimeToUtc(shiftDate(row.scheduled_date, 1), '00:00', timeZone);
  if (!endOfDay) return null;
  return new Date(endOfDay.getTime() + graceMinutes * 60_000);
}

export interface DayTally {
  total: number;
  completed: number;
  pending: number;
  skipped: number;
  missed: number;
}

/** Counts a user's task outcomes for one of THEIR local dates. */
export async function tallyTasksForDate(
  db: SupabaseClient,
  userId: string,
  localDate: string,
): Promise<DayTally> {
  const { data, error } = await db
    .from('tasks')
    .select('status')
    .eq('user_id', userId)
    .eq('scheduled_date', localDate);
  if (error) throw error;

  const tally: DayTally = { total: 0, completed: 0, pending: 0, skipped: 0, missed: 0 };
  for (const row of (data ?? []) as { status: string | null }[]) {
    tally.total += 1;
    if (row.status === 'completed') tally.completed += 1;
    else if (row.status === 'skipped') tally.skipped += 1;
    else if (row.status === 'missed') tally.missed += 1;
    else tally.pending += 1;
  }
  return tally;
}

export function completionPercent(tally: DayTally): number {
  if (tally.total === 0) return 0;
  return Math.round((tally.completed / tally.total) * 100);
}
