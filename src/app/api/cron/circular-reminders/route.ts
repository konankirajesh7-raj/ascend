import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { getLocalTime } from '@/lib/notifications/time';
import { addDays, reminderStep, reminderText } from '@/lib/circulars/logic';

/**
 * The deadline reminder ladder for college notices: 7 days, 3 days, 1 day,
 * the day itself, and the day after if it is still not done. Runs hourly and
 * sends once the student's own clock reaches the morning; reminder_log makes
 * each step fire exactly once however often this runs.
 */

const MORNING_HOUR = 8;

interface DueItem {
  id: string;
  user_id: string;
  circular_id: string;
  title: string;
  due_date: string;
  kind: string;
}

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    // Wide enough to cover every timezone's "yesterday" to "a week ahead".
    const utcToday = now.toISOString().slice(0, 10);
    const { data, error } = await db
      .from('circular_items')
      .select('id, user_id, circular_id, title, due_date, kind')
      .eq('done', false)
      .in('kind', ['deadline', 'action', 'fee', 'event'])
      .gte('due_date', addDays(utcToday, -2))
      .lte('due_date', addDays(utcToday, 8))
      .limit(2000);
    if (error) throw error;

    const items = (data ?? []) as DueItem[];
    const recipients = await loadRecipientMap(db, items.map((item) => item.user_id));

    let sent = 0;
    for (const item of items) {
      const recipient = recipients.get(item.user_id);
      if (!recipient) continue;
      const local = getLocalTime(now, recipient.timezone);
      if (local.hour < MORNING_HOUR) continue;

      const step = reminderStep(item.due_date, local.date);
      if (!step) continue;

      // Claim the step first; a concurrent run that loses the insert skips it.
      const { data: claimed, error: claimError } = await db
        .from('reminder_log')
        .upsert({ item_id: item.id, step, user_id: item.user_id }, { onConflict: 'item_id,step', ignoreDuplicates: true })
        .select('item_id');
      if (claimError || !claimed?.length) continue;

      const text = reminderText(step, item.title, item.due_date);
      try {
        await dispatchNotification(db, {
          recipient,
          type: 'deadline_reminder',
          title: text.title,
          body: text.body,
          url: `/inbox/${item.circular_id}`,
          data: { item_id: item.id, circular_id: item.circular_id, step },
          now,
        });
        sent += 1;
      } catch (dispatchError) {
        // Give the step back so the next run can try again.
        await db.from('reminder_log').delete().eq('item_id', item.id).eq('step', step);
        console.error('[circular-reminders] dispatch failed:', dispatchError);
      }
    }

    return NextResponse.json({ ok: true, candidates: items.length, sent });
  } catch (error) {
    console.error('[circular-reminders]', error);
    return NextResponse.json({ error: 'Circular reminders failed' }, { status: 500 });
  }
}
