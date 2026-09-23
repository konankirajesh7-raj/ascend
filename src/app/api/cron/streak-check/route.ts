import { NextResponse } from 'next/server';
import { syncAchievements } from '@/lib/notifications/achievements';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification, hasRecentNotification } from '@/lib/notifications/dispatch';
import { loadRecipients } from '@/lib/notifications/preferences';
import { tallyTasksForDate } from '@/lib/notifications/tasks';
import { getLocalTime } from '@/lib/notifications/time';

/** The rollover runs when the user's own clock has just passed midnight. */
const ROLLOVER_HOUR = 0;
/** "Before midnight" for the streak warning — late enough to be true, early enough to act on. */
const WARNING_HOUR = 20;
const DEDUPE_WINDOW_MS = 20 * 3_600_000;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();
    const recipients = await loadRecipients(db);

    let rolledOver = 0;
    let warned = 0;
    let badgesAnnounced = 0;

    for (const recipient of recipients) {
      try {
        const local = getLocalTime(now, recipient.timezone);

        if (local.hour === ROLLOVER_HOUR) {
          const { error } = await db.rpc('update_streak', { p_user_id: recipient.userId });
          if (!error) rolledOver += 1;
          // The streak that was just recomputed can itself unlock a badge, so
          // evaluate the criteria immediately after rather than a day later.
          badgesAnnounced += await syncAchievements(db, recipient, { now });
          continue;
        }

        if (local.hour !== WARNING_HOUR) continue;

        const { data: stats } = await db
          .from('user_stats')
          .select('current_streak')
          .eq('user_id', recipient.userId)
          .maybeSingle();
        const streak = (stats as { current_streak: number | null } | null)?.current_streak ?? 0;
        if (streak <= 0) continue;

        const tally = await tallyTasksForDate(db, recipient.userId, local.date);
        // Once anything is done today the streak is already safe.
        if (tally.completed > 0 || tally.pending === 0) continue;

        if (
          await hasRecentNotification(
            db,
            recipient.userId,
            'streak_warning',
            'local_date',
            local.date,
            dedupeSince,
          )
        ) {
          continue;
        }

        await dispatchNotification(db, {
          recipient,
          type: 'streak_warning',
          title: 'Streak at risk',
          body: `You have ${tally.pending} task${tally.pending === 1 ? '' : 's'} left today. Complete 1 to keep your ${streak}-day streak alive.`,
          url: '/dashboard',
          data: { local_date: local.date, streak, remaining: tally.pending },
          now,
        });
        warned += 1;
      } catch {
        /* Continue with the remaining users. */
      }
    }

    return NextResponse.json({ rolledOver, warned, badgesAnnounced });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}
