import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { coachChat } from '@/lib/ai/coach';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification, hasRecentNotification } from '@/lib/notifications/dispatch';
import {
  buildNudgeMessage,
  getNudgeLevel,
  level4Fallback,
  shouldNudge,
  summarizeMisses,
  type MissRecord,
  type MissPattern,
} from '@/lib/notifications/nudges';
import { loadRecipients } from '@/lib/notifications/preferences';
import { CRON_TASK_COLUMNS, relatedGoalTitle, type CronTaskRow } from '@/lib/notifications/tasks';
import { getLocalTime, shiftDate } from '@/lib/notifications/time';
import type { NotificationRecipient } from '@/types/notifications';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

/** The escalation ladder looks at one trailing week of misses. */
const LOOKBACK_DAYS = 7;
/** Each title/level pair fires at most once a week, so the hourly run is safe. */
const DEDUPE_WINDOW_MS = 7 * 86_400_000;
/** Push bodies get truncated by the OS anyway; keep the coach's reply readable. */
const MAX_BODY_LENGTH = 400;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const dedupeSince = new Date(now.getTime() - DEDUPE_WINDOW_MS).toISOString();
    const recipients = await loadRecipients(db);

    let nudged = 0;
    let interventions = 0;

    for (const recipient of recipients) {
      try {
        // 'minimal' users never get a push; their misses ride along with the
        // weekly summary instead (plan P6-13).
        if (recipient.preferences.nudge_frequency === 'minimal') continue;

        const local = getLocalTime(now, recipient.timezone);
        const patterns = await loadMissPatterns(db, recipient.userId, local.date);
        const top = patterns[0];
        if (!top) continue;

        const level = getNudgeLevel(top);
        if (!shouldNudge(level, recipient.preferences.nudge_frequency)) continue;

        const nudgeKey = `${top.title}#${level}`;
        if (
          await hasRecentNotification(
            db,
            recipient.userId,
            'gentle_nudge',
            'nudge_key',
            nudgeKey,
            dedupeSince,
          )
        ) {
          continue;
        }

        const message =
          level === 4
            ? await coachIntervention(db, recipient, top)
            : buildNudgeMessage(level, top, local.date);
        if (!message) continue;
        if (level === 4) interventions += 1;

        await dispatchNotification(db, {
          recipient,
          type: 'gentle_nudge',
          title: message.title,
          body: message.body.slice(0, MAX_BODY_LENGTH),
          url: level === 4 ? '/coach' : '/goals',
          data: { nudge_key: nudgeKey, nudge_level: level, task_id: top.taskId },
          now,
        });
        nudged += 1;
      } catch {
        /* One user's failure must not end the sweep. */
      }
    }

    return NextResponse.json({ nudged, interventions });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}

async function loadMissPatterns(
  db: SupabaseClient,
  userId: string,
  localToday: string,
): Promise<MissPattern[]> {
  const { data, error } = await db
    .from('tasks')
    .select(CRON_TASK_COLUMNS)
    .eq('user_id', userId)
    .eq('status', 'missed')
    .gte('scheduled_date', shiftDate(localToday, -LOOKBACK_DAYS))
    .lte('scheduled_date', localToday);
  if (error) throw error;

  const history: MissRecord[] = ((data ?? []) as CronTaskRow[]).map((row) => ({
    id: row.id,
    title: row.title,
    scheduled_date: row.scheduled_date,
    scheduled_time: row.scheduled_time,
    goal_title: relatedGoalTitle(row),
  }));
  return summarizeMisses(history);
}

/**
 * Level 4 is the "full coaching intervention" rung: the message is written by
 * the coach against the user's real data rather than from a template. When both
 * AI providers are down we still send the honest template version.
 */
async function coachIntervention(
  db: SupabaseClient,
  recipient: NotificationRecipient,
  pattern: MissPattern,
): Promise<{ title: string; body: string }> {
  try {
    const [{ data: goals }, { data: tasks }] = await Promise.all([
      db.from('goals').select('*').eq('user_id', recipient.userId).eq('status', 'active'),
      db
        .from('tasks')
        .select('*')
        .eq('user_id', recipient.userId)
        .order('scheduled_date', { ascending: false })
        .limit(60),
    ]);

    const result = await coachChat(
      `${pattern.totalMisses} scheduled blocks across ${pattern.distinctTitles} different tasks were missed in the last week, the worst being "${pattern.title}" (${pattern.count} times). Write one short push notification, at most two sentences, naming that specific pattern and proposing one concrete change to the schedule. No greeting, no sign-off.`,
      {
        goals: (goals ?? []) as unknown as Goal[],
        tasks: (tasks ?? []) as unknown as Task[],
        tone: recipient.coachingTone,
        stats: { missedThisWeek: pattern.totalMisses, distinctTitles: pattern.distinctTitles },
      },
      { userId: recipient.userId, feature: 'cron.nudge' },
    );
    const body = result.text.trim();
    if (!body) return level4Fallback(pattern);
    return { title: 'The week needs a rethink', body };
  } catch {
    return level4Fallback(pattern);
  }
}
