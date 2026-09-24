import type { SupabaseClient } from '@supabase/supabase-js';
import { extractTasks } from '@/lib/ai/capture';
import { parseClock, parseIsoDate } from '@/lib/ai/actionTypes';
import { checkWhen, clampDuration, everydayGoalId } from '@/lib/ai/coachActions';
import { addDays, daysBetween, findSlot, scheduleItems, type Busy } from '@/lib/circulars/logic';
import type { Priority } from '@/lib/circulars/schema';
import { getLocalTime } from '@/lib/notifications/time';
import { fromMinutes, toMinutes } from '@/lib/profile/routine';
import type { CaptureDraft, CapturePlan } from '@/types/capture';
import type { Task } from '@/types/tasks';
import { findWhen, needsAi, quickParse, type QuickTask } from './parse';

/**
 * Capture, server side: read the input (rules for one simple line, the AI for
 * anything else), pin every date to the student's own calendar, and place
 * each task in their week — fixed times stay put, "by Friday" work goes into
 * free time before Friday, undated tasks into the next free slot. Nothing is
 * written here; saving is a separate step after the student has checked it.
 */

type Db = SupabaseClient;

const DEFAULT_MINUTES = 30;

interface Context {
  timeZone: string;
  today: string;
  now: Date;
  nowMinutes: number;
  routine: { weekday: number; start_time: string; end_time: string }[];
  goals: { id: string; title: string }[];
  busy: Busy[];
}

async function loadContext(db: Db, userId: string): Promise<Context> {
  const [{ data: profile }, { data: routine }, { data: goals }] = await Promise.all([
    db.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
    db.from('routine_blocks').select('weekday, start_time, end_time').eq('user_id', userId),
    db.from('goals').select('id, title').eq('user_id', userId).eq('status', 'active').order('created_at').limit(40),
  ]);
  const timeZone = (profile?.timezone as string | null) ?? 'Asia/Kolkata';
  const now = new Date();
  const local = getLocalTime(now, timeZone);
  const { data: tasks } = await db
    .from('tasks')
    .select('scheduled_date, scheduled_time, duration_minutes')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .gte('scheduled_date', local.date)
    .lte('scheduled_date', addDays(local.date, 21))
    .not('scheduled_time', 'is', null)
    .limit(500);

  return {
    timeZone,
    today: local.date,
    now,
    nowMinutes: local.minutesOfDay,
    routine: (routine ?? []) as Context['routine'],
    goals: (goals ?? []) as Context['goals'],
    busy: ((tasks ?? []) as { scheduled_date: string; scheduled_time: string; duration_minutes: number | null }[]).flatMap((task) => {
      const start = toMinutes(task.scheduled_time);
      if (start === null) return [];
      return [{ date: task.scheduled_date, start: fromMinutes(start), end: fromMinutes(start + (task.duration_minutes || DEFAULT_MINUTES)) }];
    }),
  };
}

/** The AI's date for a task, re-read from its own words where chrono can. */
function pinDate(when: string | null, date: string | null, time: string | null, context: Context) {
  const read = when ? findWhen(when, context.now, context.timeZone) : null;
  return {
    date: read?.date ?? parseIsoDate(date),
    time: read?.time ?? parseClock(time),
  };
}

/** Rows in the user's goal list whose title matches, ignoring case and spacing. */
function goalFor(title: string | null, goals: Context['goals']) {
  if (!title) return null;
  const key = title.trim().toLowerCase().replace(/\s+/g, ' ');
  return goals.find((goal) => goal.title.trim().toLowerCase().replace(/\s+/g, ' ') === key)?.id ?? null;
}

/** Unless the student said so, a deadline in the next two days is high priority. */
function priorityOf(stated: Priority | null, dueDate: string | null, today: string): Priority {
  if (stated) return stated;
  if (dueDate && daysBetween(today, dueDate) <= 2) return 'high';
  return 'medium';
}

/**
 * Places raw tasks in the week, in three kinds: a day and a time stay put; a
 * day alone ("tomorrow evening") gets a free slot on that day; a deadline or
 * no day at all is fitted in by the scheduler. Exported for tests.
 */
export function placeTasks(raw: (QuickTask & { goal_id: string | null })[], context: Omit<Context, 'timeZone' | 'now' | 'goals'>): CaptureDraft[] {
  const items = raw.map((task, index) => {
    // A day in the past is a misread, unless it was a deadline (then: do it today).
    const date = task.date && (task.date >= context.today || task.deadline) ? task.date : null;
    const fixed = Boolean(date) && !task.deadline;
    return {
      task,
      key: `t${index}`,
      // Scheduler "events" keep their own day and time; everything else is fitted in.
      kind: fixed ? ('event' as const) : ('action' as const),
      title: task.title,
      due_date: date,
      due_time: date ? task.time : null,
      priority: priorityOf(task.priority, task.deadline ? date : null, context.today),
      minutes: task.minutes ?? DEFAULT_MINUTES,
    };
  });

  // Fixed times block the week first.
  const busy: Busy[] = [...context.busy];
  for (const item of items) {
    if (item.kind === 'event' && item.due_date && item.due_time) {
      busy.push({ date: item.due_date, start: item.due_time, end: fromMinutes(toMinutes(item.due_time)! + item.minutes) });
    }
  }
  // A day with no time: the first free slot that day, evenings first.
  const dayOnly = new Map<string, string | null>();
  for (const item of items) {
    if (item.kind !== 'event' || !item.due_date || item.due_time) continue;
    const notBefore = item.due_date === context.today ? context.nowMinutes + 30 : 0;
    const time = findSlot(item.due_date, item.minutes, context.routine, busy, { notBefore });
    if (time) busy.push({ date: item.due_date, start: time, end: fromMinutes(toMinutes(time)! + item.minutes) });
    dayOnly.set(item.key, time);
  }

  const placed = scheduleItems(
    items.map((item) => (dayOnly.has(item.key) ? { ...item, due_time: dayOnly.get(item.key) ?? null } : item)),
    context.routine,
    context.today,
    // Events repeat what is already in `busy`; an overlap is harmless.
    { nowMinutes: context.nowMinutes, busy },
  );

  return items.map((item, index) => {
    const spot = placed[index];
    const fixed = item.kind === 'event';
    const fitted = dayOnly.has(item.key);
    return {
      key: item.key,
      title: item.title.slice(0, 120),
      date: spot.scheduled_date,
      time: spot.scheduled_time,
      due_date: item.task.deadline ? item.due_date : null,
      due_time: item.task.deadline ? item.due_time : null,
      minutes: item.minutes,
      priority: item.priority,
      recurrence: item.task.recurrence,
      goal_id: item.task.goal_id,
      when_text: item.task.when_text,
      note: fitted
        ? spot.scheduled_time
          ? 'In free time on the day you gave.'
          : 'Any time that day — no free slot fits.'
        : fixed
          ? 'At the time you gave.'
          : spot.note,
      tight: spot.tight,
    };
  });
}

export async function planCapture(
  db: Db,
  userId: string,
  input: { text: string | null; image: { data: Uint8Array; mediaType: string } | null },
  abortSignal?: AbortSignal,
): Promise<CapturePlan> {
  const context = await loadContext(db, userId);
  const text = input.text?.trim() || null;

  if (text && !input.image && !needsAi(text)) {
    const task = quickParse(text, context.now, context.timeZone);
    return { drafts: placeTasks([{ ...task, goal_id: null }], context), transcript: null, reader: 'rules', today: context.today };
  }

  const result = await extractTasks(input, {
    userId,
    today: context.today,
    now: getLocalTime(context.now, context.timeZone).time,
    goals: context.goals.map((goal) => goal.title),
    abortSignal,
  });

  const raw = result.tasks
    .filter((task) => task.title.trim())
    .map((task) => {
      const { date, time } = pinDate(task.when_text, task.date, task.time, context);
      return {
        title: task.title.trim().replace(/^\p{Ll}/u, (first) => first.toUpperCase()),
        date,
        time,
        deadline: task.deadline && Boolean(date),
        minutes: task.minutes && task.minutes >= 5 && task.minutes <= 480 ? Math.round(task.minutes) : null,
        priority: task.priority,
        recurrence: task.recurrence,
        when_text: task.when_text,
        goal_id: goalFor(task.goal, context.goals),
      };
    });

  return { drafts: placeTasks(raw, context), transcript: result.transcript, reader: `${result.provider}/${result.model}`, today: context.today };
}

/* -------------------------------------------------------------------------- */
/* Saving                                                                      */
/* -------------------------------------------------------------------------- */

export interface SaveInput {
  title: string;
  date: string;
  time: string | null;
  due_date: string | null;
  minutes: number;
  priority: Priority;
  recurrence: CaptureDraft['recurrence'];
  goal_id: string | null;
}

/**
 * Saves the list the student confirmed, all or nothing. What they saw is what
 * is saved: a past date or an unreadable time fails the whole list with the
 * reason, rather than being quietly changed.
 */
export async function saveCapture(db: Db, userId: string, tasks: SaveInput[]): Promise<{ ok: true; tasks: Task[] } | { ok: false; error: string }> {
  const { data: profile } = await db.from('profiles').select('timezone').eq('id', userId).maybeSingle();
  const today = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'Asia/Kolkata').date;

  const rows = [];
  for (const task of tasks) {
    const when = checkWhen(task.date, task.time, today);
    if ('error' in when) return { ok: false, error: `“${task.title}”: ${when.error.replace('The suggested ', 'The ').replace(', so nothing was changed', '')}` };
    const due = task.due_date === null ? null : parseIsoDate(task.due_date);
    if (task.due_date !== null && !due) return { ok: false, error: `“${task.title}”: the due date is not a real date.` };
    rows.push({ task, date: when.day ?? today, time: when.clock, due });
  }

  const wanted = [...new Set(tasks.map((task) => task.goal_id).filter((id): id is string => Boolean(id)))];
  if (wanted.length) {
    const { data: owned } = await db.from('goals').select('id').eq('user_id', userId).in('id', wanted);
    const ids = new Set((owned ?? []).map((row) => row.id as string));
    const missing = tasks.find((task) => task.goal_id && !ids.has(task.goal_id));
    if (missing) return { ok: false, error: `The goal for “${missing.title}” no longer exists. Pick another.` };
  }
  const everyday = tasks.some((task) => !task.goal_id) ? await everydayGoalId(db, userId) : null;

  const { data, error } = await db
    .from('tasks')
    .insert(
      rows.map(({ task, date, time, due }) => ({
        user_id: userId,
        goal_id: task.goal_id ?? everyday,
        title: task.title.trim(),
        scheduled_date: date,
        scheduled_time: time,
        duration_minutes: clampDuration(task.minutes),
        recurrence: task.recurrence,
        status: 'pending',
        points_earned: 0,
        source: 'capture',
        priority: task.priority,
        due_date: due,
      })),
    )
    .select('*');
  if (error || !data) {
    console.error('[capture] save failed:', error?.message);
    return { ok: false, error: 'The tasks could not be saved. Try again.' };
  }
  return { ok: true, tasks: data as unknown as Task[] };
}
