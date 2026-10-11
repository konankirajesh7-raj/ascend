import { addDays } from '@/lib/circulars/logic';
import { toMinutes } from '@/lib/profile/routine';

export type ClassKind = 'class' | 'lab';

export interface TimetableClass {
  id: string;
  weekday: number;
  start_time: string;
  end_time: string;
  kind: string;
  label: string;
  location: string | null;
}

export interface RoutineException {
  id: string;
  exception_date: string;
  kind: 'holiday' | 'cancelled' | 'extra_class';
  routine_block_id: string | null;
  label: string | null;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
}

export interface TermDates {
  term_start: string | null;
  term_end: string | null;
}

export interface ClassSession {
  id: string;
  source: 'routine' | 'exception';
  routine_block_id: string | null;
  exception_id: string | null;
  weekday: number;
  start_time: string;
  end_time: string;
  kind: ClassKind;
  label: string;
  location: string | null;
}

export interface AttendanceMark {
  routine_block_id: string | null;
  exception_id: string | null;
  class_date: string;
  status: 'present' | 'absent' | 'cancelled';
}

export interface SubjectAttendance {
  subject: string;
  attended: number;
  held: number;
  percent: number | null;
  futureSessions: number;
  threshold: number;
  canMissMore: number | null;
  attendNext: number | null;
  canRecover: boolean;
}

function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validTerm(term: TermDates): boolean {
  return (term.term_start === null || isIsoDate(term.term_start)) &&
    (term.term_end === null || isIsoDate(term.term_end)) &&
    !(term.term_start && term.term_end && term.term_start > term.term_end);
}

function hasValidTimeRange(start: string, end: string): boolean {
  const startMinutes = toMinutes(start);
  const endMinutes = toMinutes(end);
  return startMinutes !== null && endMinutes !== null && endMinutes > startMinutes;
}

export function dateWeekday(date: string): number {
  if (!isIsoDate(date)) return Number.NaN;
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isInTerm(date: string, term: TermDates): boolean {
  return isIsoDate(date) && validTerm(term) &&
    (!term.term_start || date >= term.term_start) &&
    (!term.term_end || date <= term.term_end);
}

/** Classes scheduled on one calendar date after term and dated exceptions apply. */
export function classesForDate(
  date: string,
  routine: TimetableClass[],
  term: TermDates = { term_start: null, term_end: null },
  exceptions: RoutineException[] = [],
): ClassSession[] {
  if (!isInTerm(date, term) || exceptions.some((item) => item.exception_date === date && item.kind === 'holiday')) {
    return [];
  }

  const weekday = dateWeekday(date);
  const dayExceptions = exceptions.filter((item) => item.exception_date === date);
  const cancelledIds = new Set(
    dayExceptions
      .filter((item) => item.kind === 'cancelled' && item.routine_block_id !== null)
      .map((item) => item.routine_block_id as string),
  );

  const regular: ClassSession[] = routine
    .filter((block) =>
      (block.kind === 'class' || block.kind === 'lab') &&
      block.weekday === weekday &&
      !cancelledIds.has(block.id) &&
      hasValidTimeRange(block.start_time, block.end_time),
    )
    .map((block) => ({
      id: block.id,
      source: 'routine',
      routine_block_id: block.id,
      exception_id: null,
      weekday,
      start_time: block.start_time,
      end_time: block.end_time,
      kind: block.kind as ClassKind,
      label: block.label,
      location: block.location,
    }));

  const extra: ClassSession[] = dayExceptions
    .filter((item) =>
      item.kind === 'extra_class' &&
      Boolean(item.label?.trim()) &&
      Boolean(item.start_time && item.end_time && hasValidTimeRange(item.start_time, item.end_time)),
    )
    .map((item) => ({
      id: item.id,
      source: 'exception',
      routine_block_id: null,
      exception_id: item.id,
      weekday,
      start_time: item.start_time!,
      end_time: item.end_time!,
      kind: 'class',
      label: item.label!.trim(),
      location: item.location,
    }));

  return [...regular, ...extra].sort(
    (a, b) => (toMinutes(a.start_time) as number) - (toMinutes(b.start_time) as number),
  );
}

function sessionAttendanceKey(date: string, session: ClassSession): string {
  return `${date}:${session.source}:${session.id}`;
}

function markAttendanceKey(mark: AttendanceMark): string | null {
  if (mark.routine_block_id !== null && mark.exception_id === null) {
    return `${mark.class_date}:routine:${mark.routine_block_id}`;
  }
  if (mark.exception_id !== null && mark.routine_block_id === null) {
    return `${mark.class_date}:exception:${mark.exception_id}`;
  }
  return null;
}

function sessionsBetween(
  from: string,
  to: string,
  routine: TimetableClass[],
  term: TermDates,
  exceptions: RoutineException[],
): { date: string; session: ClassSession }[] {
  const sessions: { date: string; session: ClassSession }[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    for (const session of classesForDate(date, routine, term, exceptions)) sessions.push({ date, session });
  }
  return sessions;
}

/**
 * Unmarked sessions count as absent after their scheduled end. An unfinished
 * class today remains a future session until it is marked or its end time passes.
 */
export function attendanceBySubject(input: {
  today: string;
  nowMinutes: number;
  threshold: number;
  term: TermDates;
  routine: TimetableClass[];
  exceptions: RoutineException[];
  marks: AttendanceMark[];
}): SubjectAttendance[] {
  const { today, nowMinutes, threshold, term, routine, exceptions, marks } = input;
  if (
    !isIsoDate(today) ||
    !term.term_start ||
    !term.term_end ||
    !validTerm(term) ||
    !Number.isFinite(nowMinutes) ||
    !Number.isFinite(threshold) ||
    threshold < 1 ||
    threshold > 100
  ) return [];

  const markMap = new Map<string, AttendanceMark['status']>();
  for (const mark of marks) {
    if (!isIsoDate(mark.class_date)) continue;
    const key = markAttendanceKey(mark);
    if (key) markMap.set(key, mark.status);
  }

  const historicalEnd = today < term.term_end ? today : term.term_end;
  const historical = historicalEnd < term.term_start
    ? []
    : sessionsBetween(term.term_start, historicalEnd, routine, term, exceptions).filter(({ date, session }) => {
        if (date !== today) return true;
        const key = sessionAttendanceKey(date, session);
        return markMap.has(key) || (toMinutes(session.end_time) as number) <= nowMinutes;
      });

  const remainingStart = today < term.term_start ? term.term_start : today;
  const remaining = today > term.term_end
    ? []
    : sessionsBetween(remainingStart, term.term_end, routine, term, exceptions).filter(({ date, session }) => {
        if (date !== today) return true;
        const key = sessionAttendanceKey(date, session);
        return !markMap.has(key) && (toMinutes(session.end_time) as number) > nowMinutes;
      });

  const bySubject = new Map<string, { attended: number; held: number; future: number }>();

  for (const { date, session } of historical) {
    const current = bySubject.get(session.label) ?? { attended: 0, held: 0, future: 0 };
    const status = markMap.get(sessionAttendanceKey(date, session));
    if (status !== 'cancelled') {
      current.held += 1;
      if (status === 'present') current.attended += 1;
    }
    bySubject.set(session.label, current);
  }

  for (const { session } of remaining) {
    const current = bySubject.get(session.label) ?? { attended: 0, held: 0, future: 0 };
    current.future += 1;
    bySubject.set(session.label, current);
  }

  return [...bySubject.entries()]
    .map(([subject, counts]) => {
      const percent = counts.held > 0 ? Math.round((counts.attended / counts.held) * 100) : null;
      const meetsThreshold = counts.held === 0 || counts.attended * 100 >= threshold * counts.held;
      const totalAtTermEnd = counts.held + counts.future;
      const requiredAtTermEnd = Math.ceil((threshold / 100) * totalAtTermEnd);
      const canMissMore = Math.max(0, counts.attended + counts.future - requiredAtTermEnd);

      let attendNext: number | null = null;
      let canRecover = true;
      if (!meetsThreshold) {
        if (threshold === 100) {
          canRecover = false;
        } else {
          attendNext = Math.ceil(
            (threshold * counts.held - 100 * counts.attended) / (100 - threshold),
          );
          canRecover = attendNext <= counts.future;
          if (!canRecover) attendNext = null;
        }
      }

      return {
        subject,
        attended: counts.attended,
        held: counts.held,
        percent,
        futureSessions: counts.future,
        threshold,
        canMissMore: meetsThreshold ? canMissMore : null,
        attendNext,
        canRecover,
      };
    })
    .sort((a, b) => a.subject.localeCompare(b.subject));
}
