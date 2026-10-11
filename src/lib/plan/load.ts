import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@/lib/circulars/logic';
import type { RoutineException, TermDates } from '@/lib/attendance/logic';
import { buildDayPlan, type DayPlan, type PlanDue, type PlanRoutineBlock, type PlanTask } from './today';

interface PlanQueryResult {
  data: unknown;
  error: { message: string } | null;
}

interface PlanQuery extends PromiseLike<PlanQueryResult> {
  eq(column: string, value: string | number | boolean): PlanQuery;
  gte(column: string, value: string | number): PlanQuery;
  lte(column: string, value: string | number): PlanQuery;
  in(column: string, values: readonly string[]): PlanQuery;
  limit(count: number): PlanQuery;
  maybeSingle(): PromiseLike<PlanQueryResult>;
}

interface PlanReadClient {
  from(table: string): { select(columns: string): PlanQuery };
}

/**
 * Reads what the day plan needs, with whichever client the caller has: the
 * browser's (the dashboard card, under RLS) or the service role (the morning
 * notification, filtered to one user here).
 */
export async function loadDayPlan(db: SupabaseClient, userId: string, today: string, nowMinutes: number): Promise<DayPlan> {
  // The generated database types can lag the live Phase B migration. Keep
  // this escape hatch local to the loader and shape the returned rows at the
  // boundary instead of weakening the app-wide Supabase client type.
  const liveDb = db as unknown as PlanReadClient;
  const [{ data: routine }, { data: tasks }, { data: due }, { data: academic }, { data: exceptions }] = await Promise.all([
    liveDb.from('routine_blocks').select('id, weekday, start_time, end_time, kind, label, location').eq('user_id', userId),
    liveDb
      .from('tasks')
      .select('id, title, scheduled_date, scheduled_time, duration_minutes, status, due_date')
      .eq('user_id', userId)
      .gte('scheduled_date', addDays(today, -3))
      .lte('scheduled_date', today)
      .limit(300),
    liveDb
      .from('circular_items')
      .select('id, circular_id, title, due_date, circulars(title)')
      .eq('user_id', userId)
      .eq('done', false)
      .in('kind', ['deadline', 'fee'])
      .gte('due_date', today)
      .lte('due_date', addDays(today, 3))
      .limit(50),
    liveDb.from('academic_profiles').select('term_start, term_end').eq('user_id', userId).maybeSingle(),
    liveDb
      .from('routine_exceptions')
      .select('id, exception_date, kind, routine_block_id, label, start_time, end_time, location')
      .eq('user_id', userId)
      .eq('exception_date', today),
  ]);

  return buildDayPlan({
    today,
    nowMinutes,
    routine: (routine ?? []) as PlanRoutineBlock[],
    tasks: (tasks ?? []) as PlanTask[],
    due: ((due ?? []) as unknown as (Omit<PlanDue, 'notice'> & { circulars: { title: string } | { title: string }[] | null })[]).map((row) => {
      const notice = Array.isArray(row.circulars) ? row.circulars[0] : row.circulars;
      return { id: row.id, circular_id: row.circular_id, title: row.title, due_date: row.due_date, notice: notice?.title ?? null };
    }),
    term: (academic ?? { term_start: null, term_end: null }) as TermDates,
    exceptions: (exceptions ?? []) as RoutineException[],
  });
}
