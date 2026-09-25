import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification, hasRecentNotification } from '@/lib/notifications/dispatch';
import { loadRecipients } from '@/lib/notifications/preferences';
import { getLocalTime } from '@/lib/notifications/time';
import { loadDayPlan } from '@/lib/plan/load';

/**
 * The morning plan: at 7 in the student's own timezone, one notification with
 * the day's headline — tasks, the nearest notice deadline, anything that
 * slipped. Only when there is something to say; once per local day.
 */

const MORNING_HOUR = 7;
const DEDUPE_WINDOW_MS = 36 * 3_600_000;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();
    const recipients = await loadRecipients(db);

    let sent = 0;
    for (const recipient of recipients) {
      try {
        const local = getLocalTime(now, recipient.timezone);
        if (local.hour !== MORNING_HOUR) continue;
        if (await hasRecentNotification(db, recipient.userId, 'daily_plan', 'local_date', local.date, dedupeSince)) continue;

        const plan = await loadDayPlan(db, recipient.userId, local.date, local.minutesOfDay);
        if (!plan.todo.length && !plan.dueSoon.length && !plan.carryOver.length) continue;

        await dispatchNotification(db, {
          recipient,
          type: 'daily_plan',
          title: 'Your plan for today',
          body: plan.headline,
          url: '/dashboard',
          data: { local_date: local.date, tasks: plan.todo.length, due_soon: plan.dueSoon.length },
          now,
        });
        sent += 1;
      } catch (error) {
        // An overlapping run already sent today's plan: the unique index on
        // (user, local date) stopped this one before anything was pushed.
        if ((error as { code?: string } | null)?.code === '23505') continue;
        console.error('[morning-plan] one user failed:', error instanceof Error ? error.message : error);
      }
    }

    return NextResponse.json({ ok: true, sent });
  } catch (error) {
    console.error('[morning-plan]', error);
    return NextResponse.json({ error: 'Morning plan failed' }, { status: 500 });
  }
}
