import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification, hasRecentNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { CRON_TASK_COLUMNS, relatedGoalTitle, taskStartUtc, type CronTaskRow } from '@/lib/notifications/tasks';
import { shiftDate, utcDateString } from '@/lib/notifications/time';

/** Matches the every-15-minutes cron cadence in vercel.json. */
const LOOKAHEAD_MS = 15 * 60_000;
/** A reminder for a task that already started is noise, so queued ones expire. */
const REMINDER_LIFETIME_MS = 30 * 60_000;
const DEDUPE_WINDOW_MS = 3 * 86_400_000;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const horizon = new Date(now.getTime() + LOOKAHEAD_MS);
    const utcToday = utcDateString(now);

    // Scan three UTC days: a user 13 hours ahead is already on tomorrow's local
    // date while one 11 hours behind is still on yesterday's. The per-user
    // timezone conversion below is what actually decides.
    const { data, error } = await db
      .from('tasks')
      .select(CRON_TASK_COLUMNS)
      .gte('scheduled_date', shiftDate(utcToday, -1))
      .lte('scheduled_date', shiftDate(utcToday, 1))
      .eq('status', 'pending')
      .not('scheduled_time', 'is', null);
    if (error) return NextResponse.json({ error: 'Unable to query tasks' }, { status: 500 });

    const tasks = (data ?? []) as CronTaskRow[];
    if (tasks.length === 0) return NextResponse.json({ processed: 0, queued: 0 });

    const recipients = await loadRecipientMap(db, tasks.map((task) => task.user_id));
    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();

    let processed = 0;
    let queued = 0;
    for (const task of tasks) {
      try {
        const recipient = recipients.get(task.user_id);
        if (!recipient) continue;

        const due = taskStartUtc(task, recipient.timezone);
        if (!due || due < now || due > horizon) continue;

        if (
          await hasRecentNotification(db, task.user_id, 'task_reminder', 'task_id', task.id, dedupeSince)
        ) {
          continue;
        }

        const goalTitle = relatedGoalTitle(task);
        const body = goalTitle
          ? `Time for "${task.title}". This moves you toward "${goalTitle}".`
          : `Time for "${task.title}".`;

        const result = await dispatchNotification(db, {
          recipient,
          type: 'task_reminder',
          title: 'Task reminder',
          body,
          url: '/dashboard',
          data: { task_id: task.id },
          expiresAt: new Date(due.getTime() + REMINDER_LIFETIME_MS),
          now,
        });
        if (result.queued) queued += 1;
        processed += 1;
      } catch {
        /* One bad task must not stop the rest of the sweep. */
      }
    }
    return NextResponse.json({ processed, queued });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}
