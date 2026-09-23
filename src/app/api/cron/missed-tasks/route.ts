import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { isQuietHours } from '@/lib/notifications/quiet-hours';
import { CRON_TASK_COLUMNS, taskWindowEndUtc, type CronTaskRow } from '@/lib/notifications/tasks';
import { shiftDate, utcDateString } from '@/lib/notifications/time';

/** Slack after a task's scheduled end before it is written off. */
const GRACE_MINUTES = 60;
/** How far back to sweep, so the job stays bounded on a long-dormant account. */
const LOOKBACK_DAYS = 30;
const UPDATE_CHUNK = 100;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const utcToday = utcDateString(now);

    const { data, error } = await db
      .from('tasks')
      .select(CRON_TASK_COLUMNS)
      .eq('status', 'pending')
      .gte('scheduled_date', shiftDate(utcToday, -LOOKBACK_DAYS))
      .lte('scheduled_date', shiftDate(utcToday, 1));
    if (error) return NextResponse.json({ error: 'Unable to query tasks' }, { status: 500 });

    const tasks = (data ?? []) as CronTaskRow[];
    if (tasks.length === 0) return NextResponse.json({ missed: 0, heldForQuietHours: 0 });

    const recipients = await loadRecipientMap(db, tasks.map((task) => task.user_id));

    const toMiss: string[] = [];
    let heldForQuietHours = 0;

    for (const task of tasks) {
      const recipient = recipients.get(task.user_id);
      if (!recipient) continue;

      const windowEnd = taskWindowEndUtc(task, recipient.timezone, GRACE_MINUTES);
      if (!windowEnd || now <= windowEnd) continue;

      // The plan is explicit: do not write a task off while the user is inside
      // their quiet window. They may well still do it when they surface.
      if (isQuietHours(recipient.preferences, now, recipient.timezone)) {
        heldForQuietHours += 1;
        continue;
      }
      toMiss.push(task.id);
    }

    let missed = 0;
    for (let index = 0; index < toMiss.length; index += UPDATE_CHUNK) {
      const chunk = toMiss.slice(index, index + UPDATE_CHUNK);
      const { error: updateError } = await db
        .from('tasks')
        .update({ status: 'missed' })
        .in('id', chunk)
        .eq('status', 'pending');
      if (!updateError) missed += chunk.length;
    }

    return NextResponse.json({ missed, heldForQuietHours });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}
