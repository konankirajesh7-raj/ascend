import type { SupabaseClient } from '@supabase/supabase-js';
import type { Busy } from '@/lib/circulars/logic';
import { getLocalTime, resolveTimeZone } from '@/lib/notifications/time';
import { fromMinutes, toMinutes } from '@/lib/profile/routine';
import type { AcademicProfile, DocumentKind, RoutineBlockDraft } from '@/types/profile';

/**
 * Everything a review needs besides the notice itself: who the student is,
 * which papers they already hold, and when they are free. Works with any
 * Supabase client — the student's own in the browser, the service role in a
 * cron — because every query names the user.
 */

export interface ReviewContext {
  timeZone: string;
  /** The student's local date and minutes into it. */
  today: string;
  nowMinutes: number;
  profile: AcademicProfile | null;
  vault: Set<DocumentKind>;
  routine: RoutineBlockDraft[];
  /** Timed tasks already in the plan, from today on. */
  busy: Busy[];
  /** Raw `profiles.automation`; read it with parseAutomation(). */
  automation: unknown;
}

const DEFAULT_MINUTES = 30;

export async function loadReviewContext(db: SupabaseClient, userId: string, now: Date = new Date()): Promise<ReviewContext> {
  const [{ data: profileRow }, { data: academic }, { data: documents }, { data: routine }] = await Promise.all([
    db.from('profiles').select('timezone, automation').eq('id', userId).maybeSingle(),
    db.from('academic_profiles').select('*').eq('user_id', userId).maybeSingle(),
    db.from('vault_documents').select('kind').eq('user_id', userId),
    db.from('routine_blocks').select('weekday, start_time, end_time, kind, label').eq('user_id', userId),
  ]);

  const timeZone = resolveTimeZone((profileRow?.timezone as string | null) ?? 'Asia/Kolkata');
  const local = getLocalTime(now, timeZone);

  const { data: tasks } = await db
    .from('tasks')
    .select('scheduled_date, scheduled_time, duration_minutes')
    .eq('user_id', userId)
    .eq('status', 'pending')
    .gte('scheduled_date', local.date)
    .not('scheduled_time', 'is', null)
    .limit(500);

  return {
    timeZone,
    today: local.date,
    nowMinutes: local.minutesOfDay,
    profile: (academic as AcademicProfile | null) ?? null,
    vault: new Set(((documents ?? []) as { kind: DocumentKind }[]).map((row) => row.kind)),
    routine: (routine ?? []) as RoutineBlockDraft[],
    busy: ((tasks ?? []) as { scheduled_date: string; scheduled_time: string; duration_minutes: number | null }[]).flatMap((task) => {
      const start = toMinutes(task.scheduled_time);
      if (start === null) return [];
      return [{ date: task.scheduled_date, start: fromMinutes(start), end: fromMinutes(start + (task.duration_minutes || DEFAULT_MINUTES)) }];
    }),
    automation: (profileRow as { automation?: unknown } | null)?.automation ?? null,
  };
}
