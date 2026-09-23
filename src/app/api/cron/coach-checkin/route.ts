import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification, hasRecentNotification } from '@/lib/notifications/dispatch';
import { loadRecipients } from '@/lib/notifications/preferences';
import { tallyTasksForDate } from '@/lib/notifications/tasks';
import { getLocalTime } from '@/lib/notifications/time';

/**
 * Local hour the check-in fires at. The plan says "no activity by midday"; 13:00
 * gives the midday block itself a chance to be ticked off first.
 */
const CHECK_IN_HOUR = 13;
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
        if (local.hour !== CHECK_IN_HOUR) continue;

        const tally = await tallyTasksForDate(db, recipient.userId, local.date);
        // Nothing planned means nothing to check in about, and a completed task
        // means they are clearly around.
        if (tally.total === 0 || tally.completed > 0) continue;

        if (
          await hasRecentNotification(
            db,
            recipient.userId,
            'coach_check_in',
            'local_date',
            local.date,
            dedupeSince,
          )
        ) {
          continue;
        }

        const remaining = tally.pending;
        const body =
          remaining > 0
            ? `Nothing is checked off yet today and you still have ${remaining} block${remaining === 1 ? '' : 's'} on the schedule. Everything okay?`
            : 'Nothing is checked off yet today. Everything okay?';

        await dispatchNotification(db, {
          recipient,
          type: 'coach_check_in',
          title: 'Checking in',
          body,
          url: '/coach',
          data: { local_date: local.date, planned: tally.total, remaining },
          now,
        });
        sent += 1;
      } catch {
        /* Continue with the remaining users. */
      }
    }

    return NextResponse.json({ sent });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}
