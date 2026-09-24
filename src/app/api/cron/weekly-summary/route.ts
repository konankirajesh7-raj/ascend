import { NextResponse } from 'next/server';
import { detectSkipPatterns, suggestAdjustment } from '@/lib/ai/coach';
import { generateWeeklySummary } from '@/lib/ai/summary';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { buildNudgeDigest, summarizeMisses, type MissPattern, type MissRecord } from '@/lib/notifications/nudges';
import { loadRecipients } from '@/lib/notifications/preferences';
import { getLocalTime, shiftDate } from '@/lib/notifications/time';
import type { NotificationRecipient } from '@/types/notifications';
import type { Task } from '@/types/tasks';

/**
 * The final hourly run of the UTC-Sunday cron window. Timezones west of UTC are
 * still mid-Sunday-afternoon locally at that point and their local evening
 * falls on UTC Monday, which this schedule never reaches — so they get their
 * review on the last Sunday run instead of missing it entirely.
 */
const FINAL_SUNDAY_UTC_HOUR = 23;
const SUNDAY = 0;

interface WeekTask {
  id: string;
  title: string;
  status: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  skip_reason: string | null;
  points_earned: number | null;
  goal_id: string | null;
}

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const isFinalSundayRun = now.getUTCHours() === FINAL_SUNDAY_UTC_HOUR;
    const recipients = await loadRecipients(db);

    let processed = 0;
    for (const recipient of recipients) {
      try {
        const local = getLocalTime(now, recipient.timezone);
        if (local.weekday !== SUNDAY) continue;
        if (local.hour < recipient.preferences.eod_hour && !isFinalSundayRun) continue;

        const to = local.date;
        const from = shiftDate(to, -6);

        const { data: prior } = await db
          .from('summaries')
          .select('id')
          .eq('user_id', recipient.userId)
          .eq('type', 'weekly')
          .eq('period_start', from)
          .limit(1);
        if ((prior?.length ?? 0) > 0) continue;

        const { data: taskData, error: tasksError } = await db
          .from('tasks')
          .select('id,title,status,scheduled_date,scheduled_time,skip_reason,points_earned,goal_id')
          .eq('user_id', recipient.userId)
          .gte('scheduled_date', from)
          .lte('scheduled_date', to);
        if (tasksError) continue;

        const tasks = (taskData ?? []) as WeekTask[];
        if (tasks.length === 0) continue;

        const [{ data: stats }, { data: goals }, { data: previous }] = await Promise.all([
          db.from('user_stats').select('*').eq('user_id', recipient.userId).maybeSingle(),
          db
            .from('goals')
            .select('id,title,category,progress_pct,status,target_date')
            .eq('user_id', recipient.userId)
            .in('status', ['active', 'completed']),
          db
            .from('summaries')
            .select('content,stats,period_start')
            .eq('user_id', recipient.userId)
            .eq('type', 'weekly')
            .eq('period_start', shiftDate(from, -7))
            .maybeSingle(),
        ]);

        const completed = tasks.filter((task) => task.status === 'completed').length;
        const totals = {
          planned: tasks.length,
          completed,
          skipped: tasks.filter((task) => task.status === 'skipped').length,
          missed: tasks.filter((task) => task.status === 'missed').length,
          consistency_pct: Math.round((completed / tasks.length) * 100),
          points_this_week: tasks.reduce((sum, task) => sum + (task.points_earned ?? 0), 0),
        };

        const misses: MissRecord[] = tasks
          .filter((task) => task.status === 'missed' || task.status === 'skipped')
          .map((task) => ({
            id: task.id,
            title: task.title,
            scheduled_date: task.scheduled_date,
            scheduled_time: task.scheduled_time,
          }));
        const patterns = summarizeMisses(misses);
        const nudgeDigest = buildNudgeDigest(patterns);
        const skipPatterns = detectSkipPatterns(tasks as unknown as Task[]);

        const result = await generateWeeklySummary(
          {
            week: { from, to },
            timezone: recipient.timezone,
            tasks,
            goals: goals ?? [],
            stats: stats ?? null,
            totals,
            previousSummary: previous ?? null,
            skipPatterns,
            // 'minimal' users opted out of push nudges, so the repeat-miss
            // record reaches them here instead (plan P6-13).
            missedTaskDigest: nudgeDigest,
            nudgeFrequency: recipient.preferences.nudge_frequency,
          },
          recipient.coachingTone,
          recipient.userId,
        );

        const suggestions = await buildSuggestions(recipient, tasks, patterns, nudgeDigest);

        await db.from('summaries').insert({
          user_id: recipient.userId,
          type: 'weekly',
          period_start: from,
          period_end: to,
          content: result.text,
          stats: totals,
          suggestions: suggestions.length > 0 ? suggestions : null,
        });

        await dispatchNotification(db, {
          recipient,
          type: 'summary_ready',
          title: 'Weekly review ready',
          body: `Your weekly review is ready. You completed ${completed} of ${tasks.length} planned blocks — ${totals.consistency_pct}%.`,
          url: '/progress',
          data: { summary_type: 'weekly', period_start: from },
          now,
        });
        processed++;
      } catch {
        /* Continue with other profiles if one summary fails. */
      }
    }

    // weekly_points has no per-user reset, so the rollover happens once a week
    // on the last run of the UTC Sunday window.
    let weeklyPointsReset = 0;
    if (isFinalSundayRun) {
      const { data: reset, error: resetError } = await db.rpc('reset_weekly_points');
      if (!resetError) weeklyPointsReset = typeof reset === 'number' ? reset : 0;
    }

    return NextResponse.json({ processed, weeklyPointsReset });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}

/**
 * The plan's "timetable adjustment proposal if patterns detected". Only asks the
 * model when a title was actually missed twice or more, and always returns plain
 * strings so SummaryCard can render them directly.
 */
async function buildSuggestions(
  recipient: NotificationRecipient,
  tasks: WeekTask[],
  patterns: MissPattern[],
  fallback: string[],
): Promise<string[]> {
  const repeats = patterns.filter((pattern) => pattern.count >= 2);
  if (repeats.length === 0) return [];

  try {
    const result = await suggestAdjustment(
      {
        tone: recipient.coachingTone,
        timezone: recipient.timezone,
        // task_id is the field name the prompt tells the model to echo back.
        tasks: tasks.map(({ id, ...task }) => ({ task_id: id, ...task })),
        repeatedMisses: repeats,
      },
      { userId: recipient.userId, feature: 'cron.weekly.adjustment' },
    );
    const titles = new Map(tasks.map((task) => [task.id, task.title]));
    const lines = result.object.changes
      .map((change) => {
        const title = titles.get(change.task_id) ?? null;
        const label = title ? `"${title}"` : 'that block';
        if (change.from_time && change.to_time) {
          return `Move ${label} from ${change.from_time} to ${change.to_time}${change.reason ? ` — ${change.reason}` : ''}.`;
        }
        return change.reason ? `${label}: ${change.reason}` : null;
      })
      .filter((line): line is string => Boolean(line));
    return lines.length > 0 ? lines : fallback;
  } catch {
    // No AI provider, or a non-JSON reply: the observed pattern is still worth
    // showing, so fall back to the plain repeat-miss digest.
    return fallback;
  }
}
