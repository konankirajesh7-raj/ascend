import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays } from '@/lib/circulars/logic';
import { buildDayPlan, type DayPlan, type PlanDue, type PlanTask } from './today';

/**
 * Reads what the day plan needs, with whichever client the caller has: the
 * browser's (the dashboard card, under RLS) or the service role (the morning
 * notification, filtered to one user here).
 */
export async function loadDayPlan(db: SupabaseClient, userId: string, today: string, nowMinutes: number): Promise<DayPlan> {
  const [{ data: routine }, { data: tasks }, { data: due }] = await Promise.all([
    db.from('routine_blocks').select('weekday, start_time, end_time').eq('user_id', userId),
    db
      .from('tasks')
      .select('id, title, scheduled_date, scheduled_time, duration_minutes, status, due_date')
      .eq('user_id', userId)
      .gte('scheduled_date', addDays(today, -3))
      .lte('scheduled_date', today)
      .limit(300),
    db
      .from('circular_items')
      .select('id, circular_id, title, due_date, circulars(title)')
      .eq('user_id', userId)
      .eq('done', false)
      .in('kind', ['deadline', 'fee'])
      .gte('due_date', today)
      .lte('due_date', addDays(today, 3))
      .limit(50),
  ]);

  return buildDayPlan({
    today,
    nowMinutes,
    routine: (routine ?? []) as { weekday: number; start_time: string; end_time: string }[],
    tasks: (tasks ?? []) as PlanTask[],
    due: ((due ?? []) as unknown as (Omit<PlanDue, 'notice'> & { circulars: { title: string } | { title: string }[] | null })[]).map((row) => {
      const notice = Array.isArray(row.circulars) ? row.circulars[0] : row.circulars;
      return { id: row.id, circular_id: row.circular_id, title: row.title, due_date: row.due_date, notice: notice?.title ?? null };
    }),
  });
}
