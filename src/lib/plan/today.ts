import { addDays, daysBetween, findSlot, type Busy } from '@/lib/circulars/logic';
import { freeWindows, fromMinutes, toMinutes } from '@/lib/profile/routine';

/**
 * The day at a glance, built from what is already known — no AI: what is on
 * today, what slipped in the last few days (with a free slot to redo it),
 * which notice deadlines are close, and how much free time is left. The
 * dashboard shows it; the morning notification sends its headline.
 */

export interface PlanTask {
  id: string;
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number | null;
  status: 'pending' | 'completed' | 'skipped' | 'missed';
  due_date?: string | null;
}

export interface PlanDue {
  id: string;
  circular_id: string;
  title: string;
  due_date: string;
  notice: string | null;
}

export interface DayPlan {
  today: string;
  /** Today's tasks still to do, timed ones first in order. */
  todo: PlanTask[];
  doneCount: number;
  /** Slipped in the last three days, with where it would fit today. */
  carryOver: { task: PlanTask; slot: string | null }[];
  /** Notice deadlines from today to three days out. */
  dueSoon: { item: PlanDue; days: number }[];
  /** Free time left today, after classes, the routine and today's tasks. */
  free: { start: string; end: string; minutes: number }[];
  freeMinutes: number;
  headline: string;
}

const CARRY_DAYS = 3;
const DUE_SOON_DAYS = 3;
const DEFAULT_MINUTES = 30;

function dueWords(days: number) {
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** 270 → "4½ h", to the nearest quarter hour. */
function hours(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const quarters = Math.round(minutes / 15);
  return `${Math.floor(quarters / 4)}${['', '¼', '½', '¾'][quarters % 4]} h`;
}

export function buildDayPlan(input: {
  today: string;
  nowMinutes: number;
  routine: { weekday: number; start_time: string; end_time: string }[];
  tasks: PlanTask[];
  due: PlanDue[];
}): DayPlan {
  const { today, nowMinutes } = input;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

  const todays = input.tasks.filter((task) => task.scheduled_date === today);
  const todo = todays
    .filter((task) => task.status === 'pending')
    .sort((a, b) => (a.scheduled_time ?? '99').localeCompare(b.scheduled_time ?? '99') || a.title.localeCompare(b.title));
  const doneCount = todays.filter((task) => task.status === 'completed').length;

  // Today's tasks with a time are busy, like classes.
  const busy: Busy[] = todays.flatMap((task) => {
    const start = task.scheduled_time ? toMinutes(task.scheduled_time) : null;
    if (start === null || task.status === 'skipped') return [];
    return [{ date: today, start: fromMinutes(start), end: fromMinutes(start + (task.duration_minutes || DEFAULT_MINUTES)) }];
  });

  const slipped = input.tasks
    .filter(
      (task) =>
        task.scheduled_date < today &&
        task.scheduled_date >= addDays(today, -CARRY_DAYS) &&
        (task.status === 'pending' || task.status === 'missed') &&
        // Past its own deadline, redoing it today no longer helps.
        (!task.due_date || task.due_date >= today),
    )
    .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))
    .slice(0, 5);
  const carryOver = slipped.map((task) => {
    const minutes = task.duration_minutes || DEFAULT_MINUTES;
    const slot = findSlot(today, minutes, input.routine, busy, { notBefore: nowMinutes + 15 });
    if (slot) busy.push({ date: today, start: slot, end: fromMinutes(toMinutes(slot)! + minutes) });
    return { task, slot };
  });

  const dueSoon = input.due
    .map((item) => ({ item, days: daysBetween(today, item.due_date) }))
    .filter(({ days }) => days >= 0 && days <= DUE_SOON_DAYS)
    .sort((a, b) => a.days - b.days || a.item.title.localeCompare(b.item.title));

  // Free time from now on, around the routine and today's timed tasks. A
  // carry-over slot is only a suggestion, so it still counts as free.
  const start = Math.max(6 * 60, Math.ceil(nowMinutes / 5) * 5);
  const free =
    start >= 22 * 60 + 30
      ? []
      : freeWindows(
          [
            ...input.routine,
            ...busy
              .filter((slot) => slot.date === today)
              .filter((slot) => !carryOver.some(({ slot: placed }) => placed === slot.start))
              .map((slot) => ({ weekday, start_time: slot.start, end_time: slot.end })),
          ],
          weekday,
          { dayStart: fromMinutes(start), minMinutes: 20 },
        );
  const freeMinutes = free.reduce((sum, window) => sum + window.minutes, 0);

  const parts: string[] = [];
  if (todo.length) {
    const first = todo.find((task) => task.scheduled_time);
    parts.push(`${todo.length} ${todo.length === 1 ? 'task' : 'tasks'} today${first?.scheduled_time ? `, first at ${first.scheduled_time.slice(0, 5)}` : ''}.`);
  } else if (doneCount) {
    parts.push(`All ${doneCount} of today's ${doneCount === 1 ? 'task is' : 'tasks are'} done.`);
  } else {
    parts.push('Nothing planned today.');
  }
  if (dueSoon.length) {
    const next = dueSoon[0];
    parts.push(`${next.item.title} is due ${dueWords(next.days)}${dueSoon.length > 1 ? ` (+${dueSoon.length - 1} more soon)` : ''}.`);
  }
  if (carryOver.length) {
    const fits = carryOver.find((entry) => entry.slot);
    parts.push(`${carryOver.length} slipped from earlier${fits ? ` — there is time at ${fits.slot}` : ''}.`);
  }
  if (freeMinutes >= 30 && !carryOver.length) parts.push(`${hours(freeMinutes)} free${free[0] ? ` from ${free[0].start}` : ''}.`);

  return { today, todo, doneCount, carryOver, dueSoon, free, freeMinutes, headline: parts.join(' ') };
}
