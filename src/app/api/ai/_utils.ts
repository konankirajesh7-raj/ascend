import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit, refundRateLimit, type RateLimitConfig } from '@/lib/utils/rate-limit';
import { noticeLines, type InsightItem, type InsightNotice } from '@/lib/circulars/insights';
import { aiFailure, AIUnavailableError } from '@/lib/ai/run';
import { describeStoredAction, type StoredAction } from '@/lib/ai/coachActions';
import type { CoachHistoryTurn, CoachStats } from '@/lib/ai/prompts';
import type { PerGoalRollup, SummaryTaskLine } from '@/lib/ai/summary';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';
import type { AcademicProfile, RoutineBlock } from '@/types/profile';
import { attendanceBySubject, type AttendanceMark, type RoutineException, type TermDates, type TimetableClass } from '@/lib/attendance/logic';
import { describeRoutine } from '@/lib/profile/routine';
import { getLocalTime } from '@/lib/notifications/time';
import { loadDayPlan } from '@/lib/plan/load';
import { nowNext, type DayPlan, type TimelineEntry } from '@/lib/plan/today';

export const messageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

export async function authenticatedRequest() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
    }
    return { supabase, user: data.user };
  } catch (err) {
    return {
      response: NextResponse.json(
        { error: err instanceof Error ? err.message : 'Authentication service unavailable' },
        { status: 500 }
      ),
    };
  }
}

export interface RateLimitOutcome {
  /** Non-null when the caller is over the limit and must return it immediately. */
  blocked: NextResponse | null;
  /** Attach to the success response so clients can back off before they are cut off. */
  headers: Record<string, string>;
  /** Un-count this request — call it when the work failed on our side. */
  refund: () => void;
}

export function rateLimit(userId: string, name: string, config: RateLimitConfig): RateLimitOutcome {
  const key = `${name}:${userId}`;
  const result = checkRateLimit(key, config);
  const retryAfter = Math.ceil(result.resetIn / 1000);
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(config.maxRequests),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.floor((Date.now() + result.resetIn) / 1000)),
  };

  if (!result.allowed) {
    return {
      headers,
      refund: () => undefined,
      blocked: NextResponse.json(
        { error: 'Rate limit exceeded. Please try again later.', retryAfter },
        { status: 429, headers: { ...headers, 'Retry-After': String(retryAfter) } },
      ),
    };
  }
  return { blocked: null, headers, refund: () => refundRateLimit(key) };
}

/**
 * Boolean-style wrapper kept for the non-AI routes that only need the 429.
 * Routes that also want the X-RateLimit headers should call rateLimit().
 */
export function limited(userId: string, name: string, config: RateLimitConfig) {
  return rateLimit(userId, name, config).blocked;
}

export interface AIContext {
  goals: Goal[];
  tasks: Task[];
  stats: CoachStats;
  tone: string;
  timezone: string;
  /** One line about the student (college, year, branch…), or null. */
  student?: string | null;
  /** Today's fixed routine, e.g. "Thu: 09:00–10:00 DBMS (class), …", or null. */
  routineToday?: string | null;
  /** Current and next class/task, derived by the shared day-plan builder. */
  nowNext?: string | null;
  /** Attendance rates and threshold guidance, one line per subject. */
  attendance?: string[];
  /** One line per live college notice: progress, next due, missing papers, unpaid fees. */
  notices?: string[];
}

const emptyContext = (): AIContext => ({ goals: [], tasks: [], stats: {}, tone: 'balanced', timezone: 'UTC' });

/** The facts a coach should know, without IDs like the roll number. */
export function describeStudent(profile: AcademicProfile | null): string | null {
  if (!profile) return null;
  const parts = [
    [profile.program, profile.branch].filter(Boolean).join(' '),
    profile.year_of_study ? `year ${profile.year_of_study}` : null,
    profile.semester ? `semester ${profile.semester}` : null,
    profile.section ? `section ${profile.section}` : null,
    profile.college,
    profile.residence === 'hostel' ? 'lives in the hostel' : profile.residence === 'day_scholar' ? 'day scholar' : null,
    profile.cgpa != null ? `CGPA ${profile.cgpa}` : null,
    profile.scholarship ? `scholarship: ${profile.scholarship}` : null,
  ].filter((part): part is string => Boolean(part && part.trim()));
  return parts.length ? parts.join(', ') : null;
}

function describeTimelineEntry(entry: TimelineEntry | null): string | null {
  if (!entry) return null;
  if (entry.type === 'class') {
    return `${entry.label} ${entry.start.slice(0, 5)}–${entry.end.slice(0, 5)}${entry.location ? ` at ${entry.location}` : ''}`;
  }
  if (entry.type === 'task') return `${entry.label} ${entry.start.slice(0, 5)}–${entry.end.slice(0, 5)}`;
  if (entry.type === 'free') return `open until ${entry.end.slice(0, 5)} (${entry.suggestion.toLowerCase()})`;
  return null;
}

function dayPlanNowNext(plan: DayPlan | null): string | null {
  if (!plan) return null;
  const { now, next } = nowNext(plan);
  const current = describeTimelineEntry(now) ?? 'no class or task in progress';
  const upcoming = describeTimelineEntry(next) ?? 'nothing else scheduled today';
  return `Now: ${current}. Next: ${upcoming}.`;
}

function attendanceLines(summary: ReturnType<typeof attendanceBySubject>): string[] {
  return summary.map((subject) => {
    const rate = subject.percent === null
      ? `${subject.attended} attended, none held yet`
      : `${subject.percent}% (${subject.attended}/${subject.held})`;
    const guidance = subject.canMissMore !== null
      ? `can miss ${subject.canMissMore} more and stay at or above ${subject.threshold}%`
      : subject.attendNext !== null
        ? `attend the next ${subject.attendNext} to reach ${subject.threshold}%`
        : `cannot reach ${subject.threshold}% with the remaining classes`;
    return `${subject.subject}: ${rate}; ${guidance}.`;
  });
}

/**
 * Resolves to `fallback` if `work` has not settled within `ms`. For reads that
 * only enrich a reply: a slow database must cost the coach some context, never
 * leave the user watching a spinner.
 */
export async function bounded<T>(work: PromiseLike<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(work).catch(() => fallback),
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadContext(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  days = 7,
): Promise<AIContext> {
  try {
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    const [goals, tasks, stats, profile, academic, routine, circulars] = await Promise.all([
      supabase.from('goals').select('*').eq('user_id', userId).eq('status', 'active'),
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', userId)
        .gte('scheduled_date', since)
        .order('scheduled_date'),
      supabase.from('user_stats').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('coaching_tone, timezone').eq('id', userId).maybeSingle(),
      supabase.from('academic_profiles').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('routine_blocks').select('id, weekday, start_time, end_time, label, kind, location').eq('user_id', userId),
      supabase
        .from('circulars')
        .select('id, title, status')
        .eq('user_id', userId)
        .in('status', ['ready', 'committed'])
        .order('created_at', { ascending: false })
        .limit(10),
    ]);
    const timezone = (profile.data?.timezone as string | undefined) ?? 'UTC';
    const local = getLocalTime(new Date(), timezone);
    const weekday = local.weekday;
    const academicProfile = (academic.data as (AcademicProfile & TermDates) | null) ?? null;
    const term: TermDates = {
      term_start: academicProfile?.term_start ?? null,
      term_end: academicProfile?.term_end ?? null,
    };
    const hasTerm = Boolean(term.term_start && term.term_end);
    const notices = (circulars.data ?? []) as InsightNotice[];
    const [itemsResult, dayPlan, exceptionsResult, marksResult] = await Promise.all([
      notices.length
        ? supabase
            .from('circular_items')
            .select('id, circular_id, kind, title, details, due_date, amount, done, task_id')
            .eq('user_id', userId)
            .in('circular_id', notices.map((notice) => notice.id))
        : Promise.resolve({ data: [] }),
      bounded(loadDayPlan(supabase, userId, local.date, local.minutesOfDay), 900, null),
      hasTerm
        ? supabase
            .from('routine_exceptions')
            .select('id, exception_date, kind, routine_block_id, label, start_time, end_time, location')
            .eq('user_id', userId)
            .gte('exception_date', term.term_start!)
            .lte('exception_date', term.term_end!)
            .limit(1000)
        : Promise.resolve({ data: [] }),
      hasTerm
        ? supabase
            .from('attendance')
            .select('routine_block_id, exception_id, class_date, status')
            .eq('user_id', userId)
            .gte('class_date', term.term_start!)
            .lte('class_date', local.date < term.term_end! ? local.date : term.term_end!)
            .limit(2000)
        : Promise.resolve({ data: [] }),
    ]);
    const exceptions = (exceptionsResult.data ?? []) as RoutineException[];
    const attendance = hasTerm
      ? attendanceLines(attendanceBySubject({
          today: local.date,
          nowMinutes: local.minutesOfDay,
          threshold: academicProfile?.attendance_threshold ?? 75,
          term,
          routine: (routine.data ?? []) as TimetableClass[],
          exceptions,
          marks: (marksResult.data ?? []) as AttendanceMark[],
        }))
      : [];
    return {
      goals: (goals.data ?? []) as Goal[],
      tasks: (tasks.data ?? []) as Task[],
      stats: (stats.data ?? {}) as CoachStats,
      tone: (profile.data?.coaching_tone as string | undefined) ?? 'balanced',
      timezone,
      student: describeStudent(academicProfile),
      routineToday: describeRoutine((routine.data ?? []) as RoutineBlock[], weekday) || null,
      nowNext: dayPlanNowNext(dayPlan),
      attendance,
      notices: noticeLines(notices, (itemsResult.data ?? []) as InsightItem[], local.date),
    };
  } catch {
    return emptyContext();
  }
}

/** Same as the limit on a new message. */
const HISTORY_TURN_CHARS = 4000;

/** Prior turns, oldest first, so the model can follow the thread. */
export async function loadHistory(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  limit = 10,
): Promise<CoachHistoryTurn[]> {
  try {
    const { data } = await supabase
      .from('coach_messages')
      .select('role, content, context')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    type Row = CoachHistoryTurn & { context: { actions?: StoredAction[] } | null };
    return ((data ?? []) as Row[])
      .slice()
      .reverse()
      .map(({ role, content, context }) => {
        // The model should know what it proposed last time and what the user
        // decided, or it will keep re-proposing things that were declined.
        const actions = Array.isArray(context?.actions) ? context.actions.slice(0, 3) : [];
        const notes = actions.map(describeStoredAction).join('\n');
        // Rows are user-writable and replayed every turn: bound each one.
        const body = (content ?? '').slice(0, HISTORY_TURN_CHARS);
        return { role, content: notes ? `${body}\n${notes}`.trim() : body };
      });
  } catch {
    return [];
  }
}

export function rollupGoals(goals: Goal[], tasks: Task[]): PerGoalRollup[] {
  return goals.map((goal) => {
    const goalTasks = tasks.filter((task) => task.goal_id === goal.id);
    const completed = goalTasks.filter((task) => task.status === 'completed').length;
    return {
      goal_id: goal.id,
      title: goal.title,
      planned: goalTasks.length,
      completed,
      consistency_pct: goalTasks.length ? Math.round((completed / goalTasks.length) * 100) : 0,
      progress_pct: goal.progress_pct,
    };
  });
}

export function toTaskLines(tasks: Task[], goals: Goal[]): SummaryTaskLine[] {
  const titles = new Map(goals.map((goal) => [goal.id, goal.title]));
  return tasks.map((task) => ({
    title: task.title,
    goal: titles.get(task.goal_id) ?? null,
    scheduled_time: task.scheduled_time,
    status: task.status,
    skip_reason: task.skip_reason,
    points_earned: task.points_earned,
  }));
}

export function pointsFrom(tasks: Task[]) {
  return tasks.reduce((total, task) => total + (task.points_earned ?? 0), 0);
}

export function consistencyPct(tasks: Task[]) {
  if (!tasks.length) return 0;
  const completed = tasks.filter((task) => task.status === 'completed').length;
  return Math.round((completed / tasks.length) * 100);
}

/**
 * Whether a failed AI request should be given back to the user's allowance.
 * Only failures on our side qualify: not a request the caller abandoned, and
 * not one every model rejected for its content (it would fail again).
 */
export function shouldRefund(error: unknown, signal?: AbortSignal) {
  if (signal?.aborted) return false;
  if (error instanceof AIUnavailableError && error.failures.length > 0) {
    return !error.failures.every((failure) => failure.errorClass === 'bad_output' || failure.errorClass === 'bad_request');
  }
  return true;
}

/** Maps an AI failure onto 503 (provider side) or 500, with a message safe to show. */
export function aiErrorResponse(error: unknown) {
  const failure = aiFailure(error);
  return NextResponse.json({ error: failure.message }, { status: failure.status });
}
