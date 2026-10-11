import { addDays, daysBetween, findSlot, type Busy } from '@/lib/circulars/logic';
import { classesForDate, type RoutineException, type TermDates } from '@/lib/attendance/logic';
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

export interface PlanRoutineBlock {
  id?: string;
  weekday: number;
  start_time: string;
  end_time: string;
  kind?: string;
  label?: string;
  location?: string | null;
}

interface TimelineBase {
  date: string;
}

export type TimelineEntry =
  | (TimelineBase & {
      type: 'class';
      id: string;
      start: string;
      end: string;
      kind: 'class' | 'lab';
      label: string;
      location: string | null;
    })
  | (TimelineBase & {
      type: 'task';
      id: string;
      start: string;
      end: string;
      label: string;
      status: PlanTask['status'];
    })
  | (TimelineBase & {
      type: 'free';
      start: string;
      end: string;
      minutes: number;
      suggestion: string;
    })
  | (TimelineBase & {
      type: 'deadline';
      id: string;
      label: string;
      notice: string | null;
    })
  | (TimelineBase & { type: 'now'; at: string });

export interface DayPlan {
  today: string;
  /** Local minutes since midnight used to build this snapshot. */
  nowMinutes: number;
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
  /** Chronological classes, tasks, remaining free windows, deadlines, and now marker. */
  timeline: TimelineEntry[];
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
  routine: PlanRoutineBlock[];
  tasks: PlanTask[];
  due: PlanDue[];
  term?: TermDates;
  exceptions?: RoutineException[];
}): DayPlan {
  const { today, nowMinutes } = input;
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const term = input.term ?? { term_start: null, term_end: null };
  const exceptions = input.exceptions ?? [];

  // Use dated exceptions for class/lab blocks while retaining other routine
  // blocks (meals, commute, sleep, etc.) as busy time.
  const classBlocks = input.routine
    .filter((block) => block.kind === 'class' || block.kind === 'lab')
    .map((block, index) => ({
      ...block,
      id: block.id ?? `routine-${weekday}-${index}-${block.start_time}`,
      kind: block.kind!,
      label: block.label?.trim() || (block.kind === 'lab' ? 'Lab' : 'Class'),
      location: block.location ?? null,
    }));
  const classes = classesForDate(today, classBlocks, term, exceptions);
  const dayRoutine = [
    ...input.routine
      .filter((block) => block.kind !== 'class' && block.kind !== 'lab')
      .map((block) => ({ weekday: block.weekday, start_time: block.start_time, end_time: block.end_time })),
    ...classes.map((session) => ({ weekday, start_time: session.start_time, end_time: session.end_time })),
  ];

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
    const slot = findSlot(today, minutes, dayRoutine, busy, { notBefore: nowMinutes + 15 });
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
            ...dayRoutine,
            ...busy
              .filter((slot) => slot.date === today)
              .filter((slot) => !carryOver.some(({ slot: placed }) => placed === slot.start))
              .map((slot) => ({ weekday, start_time: slot.start, end_time: slot.end })),
          ],
          weekday,
          { dayStart: fromMinutes(start), minMinutes: 20 },
        );
  const freeMinutes = free.reduce((sum, window) => sum + window.minutes, 0);

  const taskTimeline: TimelineEntry[] = todays.flatMap((task) => {
    const start = task.scheduled_time ? toMinutes(task.scheduled_time) : null;
    if (start === null || task.status === 'skipped') return [];
    return [{
      type: 'task',
      date: today,
      id: task.id,
      start: fromMinutes(start),
      end: fromMinutes(start + (task.duration_minutes || DEFAULT_MINUTES)),
      label: task.title,
      status: task.status,
    }];
  });

  const classTimeline: TimelineEntry[] = classes.map((session) => ({
    type: 'class',
    date: today,
    id: session.id,
    start: session.start_time,
    end: session.end_time,
    kind: session.kind,
    label: session.label,
    location: session.location,
  }));

  const suggestions = [
    ...todo.filter((task) => !task.scheduled_time),
    ...carryOver.map(({ task }) => task),
  ];
  const suggestedTaskIds = new Set<string>();
  const freeTimeline: TimelineEntry[] = free.map((window) => {
    const fit = suggestions.find((task) =>
      !suggestedTaskIds.has(task.id) && (task.duration_minutes || DEFAULT_MINUTES) <= window.minutes,
    );
    if (fit) suggestedTaskIds.add(fit.id);
    const focusMinutes = Math.min(60, Math.floor(window.minutes / 15) * 15);
    return {
      type: 'free',
      date: today,
      ...window,
      suggestion: fit
        ? `Fits ${fit.title} (${fit.duration_minutes || DEFAULT_MINUTES} min)`
        : `Fits a ${focusMinutes} min focus block`,
    };
  });

  const deadlineTimeline: TimelineEntry[] = dueSoon.map(({ item }) => ({
    type: 'deadline',
    date: item.due_date,
    id: item.id,
    label: item.title,
    notice: item.notice,
  }));
  const nowLine: TimelineEntry = { type: 'now', date: today, at: fromMinutes(nowMinutes) };
  const timeline: TimelineEntry[] = [
    ...classTimeline,
    ...taskTimeline,
    ...freeTimeline,
    ...deadlineTimeline,
    nowLine,
  ].sort((a, b) => {
    const clock = (entry: TimelineEntry) => {
      if (entry.type === 'now') return entry.at;
      if (entry.type === 'deadline') return '23:59';
      return entry.start;
    };
    const tieBreak = (entry: TimelineEntry) => entry.type === 'now' ? 0 : entry.type === 'free' ? 1 : 2;
    return a.date.localeCompare(b.date) || clock(a).localeCompare(clock(b)) || tieBreak(a) - tieBreak(b) || a.type.localeCompare(b.type);
  });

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

  return { today, nowMinutes, todo, doneCount, carryOver, dueSoon, free, freeMinutes, timeline, headline: parts.join(' ') };
}

/** Current and next time-bound item for this exact plan snapshot. */
export function nowNext(plan: Pick<DayPlan, 'today' | 'nowMinutes' | 'timeline'>): {
  now: TimelineEntry | null;
  next: TimelineEntry | null;
} {
  const timed = plan.timeline.filter(
    (entry): entry is Extract<TimelineEntry, { type: 'class' | 'task' | 'free' }> =>
      entry.date === plan.today && (entry.type === 'class' || entry.type === 'task' || entry.type === 'free'),
  );
  const minute = (value: string) => toMinutes(value);
  const current = timed.find((entry) => {
    const start = minute(entry.start);
    const end = minute(entry.end);
    if (start === null || end === null) return false;
    // Free windows are rounded up to five minutes for display. Treat those
    // few preceding minutes as free too, without crossing a busy event.
    const effectiveStart = entry.type === 'free' ? start - 4 : start;
    return effectiveStart <= plan.nowMinutes && plan.nowMinutes < end;
  }) ?? null;

  const scheduled = timed.filter((entry) => entry.type !== 'free');
  const currentEnd = current ? minute(current.end) : null;
  const next = scheduled.find((entry) => {
    const start = minute(entry.start);
    if (start === null) return false;
    if (entry.type === 'task' && entry.status !== 'pending') return false;
    return currentEnd !== null ? start >= currentEnd : start >= plan.nowMinutes;
  }) ?? null;

  return { now: current, next };
}
