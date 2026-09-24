import { NextResponse } from 'next/server';
import { generateDailySummary } from '@/lib/ai/summary';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipients } from '@/lib/notifications/preferences';
import { completionPercent, type DayTally } from '@/lib/notifications/tasks';
import { getLocalTime } from '@/lib/notifications/time';

interface TaskRow {
  id: string;
  title: string;
  status: string | null;
  scheduled_time: string | null;
  skip_reason: string | null;
  points_earned: number | null;
  goal_id: string | null;
}

/**
 * Runs hourly and picks out the users whose own day has just ended, so the
 * summary is dated to their local day rather than to a fixed UTC hour.
 */
export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const recipients = await loadRecipients(db);

    let processed = 0;
    for (const recipient of recipients) {
      try {
        const local = getLocalTime(now, recipient.timezone);
        if (local.hour !== recipient.preferences.eod_hour) continue;

        const day = local.date;
        const { data: prior } = await db
          .from('summaries')
          .select('id')
          .eq('user_id', recipient.userId)
          .eq('type', 'daily')
          .eq('period_start', day)
          .limit(1);
        if ((prior?.length ?? 0) > 0) continue;

        const { data: taskData, error: tasksError } = await db
          .from('tasks')
          .select('id,title,status,scheduled_time,skip_reason,points_earned,goal_id')
          .eq('user_id', recipient.userId)
          .eq('scheduled_date', day);
        if (tasksError) continue;

        const tasks = (taskData ?? []) as TaskRow[];
        // A day with nothing scheduled has nothing honest to say about it.
        if (tasks.length === 0) continue;

        const [{ data: stats }, { data: goals }] = await Promise.all([
          db.from('user_stats').select('*').eq('user_id', recipient.userId).maybeSingle(),
          db
            .from('goals')
            .select('id,title,category,progress_pct,target_date')
            .eq('user_id', recipient.userId)
            .eq('status', 'active'),
        ]);

        const tally = tallyOf(tasks);
        const pointsToday = tasks.reduce((sum, task) => sum + (task.points_earned ?? 0), 0);
        const summaryStats = {
          planned: tally.total,
          completed: tally.completed,
          skipped: tally.skipped,
          missed: tally.missed,
          pending: tally.pending,
          completion_pct: completionPercent(tally),
          points_today: pointsToday,
        };

        // The prompt asks for points, streak and per-goal movement, so all three
        // have to actually be in the payload.
        const result = await generateDailySummary(
          {
            date: day,
            timezone: recipient.timezone,
            tasks,
            goals: goals ?? [],
            stats: stats ?? null,
            totals: summaryStats,
          },
          recipient.coachingTone,
          recipient.userId,
        );

        await db.from('summaries').insert({
          user_id: recipient.userId,
          type: 'daily',
          period_start: day,
          period_end: day,
          content: result.text,
          stats: summaryStats,
        });

        await dispatchNotification(db, {
          recipient,
          type: 'summary_ready',
          title: 'Daily summary ready',
          body: `Your daily summary is ready. You hit ${summaryStats.completion_pct}% of what you planned today.`,
          url: '/progress',
          data: { summary_type: 'daily', period_start: day },
          now,
        });
        processed++;
      } catch {
        /* Continue with other profiles if one summary fails. */
      }
    }
    return NextResponse.json({ processed });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}

function tallyOf(tasks: TaskRow[]): DayTally {
  const tally: DayTally = { total: 0, completed: 0, pending: 0, skipped: 0, missed: 0 };
  for (const task of tasks) {
    tally.total += 1;
    if (task.status === 'completed') tally.completed += 1;
    else if (task.status === 'skipped') tally.skipped += 1;
    else if (task.status === 'missed') tally.missed += 1;
    else tally.pending += 1;
  }
  return tally;
}
