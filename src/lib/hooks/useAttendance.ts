'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import { classesForDate as buildClassesForDate, isInTerm } from '@/lib/attendance/logic';
import type {
  AttendanceMark as AttendanceLogicMark,
  ClassSession as ScheduledClassSession,
  RoutineException as AttendanceRoutineException,
  TermDates,
  TimetableClass,
} from '@/lib/attendance/logic';

export type AttendanceStatus = 'present' | 'absent' | 'cancelled';

export type AttendanceRoutineBlock = TimetableClass;
export type RoutineException = AttendanceRoutineException;
export type TermRange = TermDates;

export interface AttendanceMark extends AttendanceLogicMark {
  id: string;
  points_awarded: number;
}

export type ClassSession = ScheduledClassSession & { date: string };

export type RoutineExceptionDraft =
  | { exception_date: string; kind: 'holiday'; label?: string | null }
  | { exception_date: string; kind: 'cancelled'; routine_block_id: string; label?: string | null }
  | {
      exception_date: string;
      kind: 'extra_class';
      label: string;
      start_time: string;
      end_time: string;
      location?: string | null;
    };

const EXCEPTION_COLUMNS = 'id, exception_date, kind, routine_block_id, label, start_time, end_time, location';

export function isWithinTerm(date: string, term: TermRange | null | undefined) {
  return isInTerm(date, term ?? { term_start: null, term_end: null });
}

/** Uses the shared, tested attendance scheduler for the calendar date. */
export function classesForDate(
  date: string,
  routine: AttendanceRoutineBlock[],
  exceptions: RoutineException[],
  term: TermRange | null | undefined,
): ClassSession[] {
  return buildClassesForDate(date, routine, term ?? { term_start: null, term_end: null }, exceptions)
    .map((session) => ({ ...session, date }));
}

export function useAttendance() {
  const supabase = useMemo(() => createClient(), []);
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const [routine, setRoutine] = useState<AttendanceRoutineBlock[]>([]);
  const [exceptions, setExceptions] = useState<RoutineException[]>([]);
  const [marks, setMarks] = useState<AttendanceMark[]>([]);
  const [term, setTerm] = useState<TermRange>({ term_start: null, term_end: null });
  const [threshold, setThreshold] = useState(75);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const resolve = useCallback(async () => {
    if (user) return user.id;
    const found = await resolveUserFast(supabase);
    if (found) setUser(found);
    return found?.id ?? null;
  }, [setUser, supabase, user]);

  const reload = useCallback(async () => {
    setError(null);
    try {
      const userId = await resolve();
      if (!userId) {
        setRoutine([]);
        setExceptions([]);
        setMarks([]);
        setTerm({ term_start: null, term_end: null });
        setThreshold(75);
        return;
      }

      const [profileResult, routineResult, exceptionResult, attendanceResult] = await Promise.all([
        supabase.from('academic_profiles').select('term_start, term_end, attendance_threshold').eq('user_id', userId).maybeSingle(),
        supabase.from('routine_blocks').select('id, weekday, start_time, end_time, kind, label, location').eq('user_id', userId),
        supabase.from('routine_exceptions').select(EXCEPTION_COLUMNS).eq('user_id', userId).order('exception_date'),
        supabase.from('attendance').select('id, routine_block_id, exception_id, class_date, status, points_awarded').eq('user_id', userId).order('class_date', { ascending: false }).limit(5000),
      ]);
      const failed = profileResult.error ?? routineResult.error ?? exceptionResult.error ?? attendanceResult.error;
      if (failed) throw failed;

      const profile = profileResult.data as { term_start: string | null; term_end: string | null; attendance_threshold: number | null } | null;
      setTerm({ term_start: profile?.term_start ?? null, term_end: profile?.term_end ?? null });
      setThreshold(profile?.attendance_threshold ?? 75);
      setRoutine((routineResult.data ?? []) as AttendanceRoutineBlock[]);
      setExceptions((exceptionResult.data ?? []) as RoutineException[]);
      setMarks((attendanceResult.data ?? []) as AttendanceMark[]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Could not load attendance.';
      setError(message);
      console.error('Could not load attendance:', cause);
    } finally {
      setIsLoading(false);
    }
  }, [resolve, supabase]);

  useEffect(() => {
    const timer = setTimeout(() => void reload(), 0);
    return () => clearTimeout(timer);
  }, [reload]);

  const addException = useCallback(async (draft: RoutineExceptionDraft) => {
    const userId = await resolve();
    if (!userId) throw new Error('You need to be signed in.');
    const { error: insertError } = await supabase
      .from('routine_exceptions')
      .insert({ ...draft, user_id: userId });
    if (insertError) {
      throw new Error(insertError.code === '23505' ? 'That exception is already on your calendar.' : insertError.message);
    }
    await reload();
  }, [reload, resolve, supabase]);

  const markAttendance = useCallback(async (session: ClassSession, classDate: string, status: AttendanceStatus) => {
    const { data, error: rpcError } = await supabase.rpc('mark_attendance', {
      p_routine_block_id: session.routine_block_id,
      p_exception_id: session.exception_id,
      p_class_date: classDate,
      p_status: status,
    });
    if (rpcError) throw new Error(rpcError.message);
    await reload();
    return (data as { attendance_id: string; marked_status: AttendanceStatus; points_awarded: number; already_marked: boolean }[] | null)?.[0] ?? null;
  }, [reload, supabase]);

  return { routine, exceptions, marks, term, threshold, isLoading, error, reload, addException, markAttendance };
}
