import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { sendPush } from '@/lib/notifications/push';
export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const now = new Date();
    const soon = new Date(now.getTime() + 15 * 60_000);
    const day = now.toISOString().slice(0, 10);

    const { data, error } = await db
      .from('tasks')
      .select('id,user_id,title,scheduled_date,scheduled_time')
      .eq('scheduled_date', day)
      .eq('status', 'pending');
    if (error) return NextResponse.json({ error: 'Unable to query tasks' }, { status: 500 });

    let processed = 0;
    for (const task of data ?? []) {
      try {
        if (!task.scheduled_time) continue;
        const due = new Date(`${task.scheduled_date}T${task.scheduled_time}Z`);
        if (due < now || due > soon) continue;
        const { data: sent } = await db
          .from('notifications')
          .select('id')
          .eq('user_id', task.user_id)
          .eq('type', 'task_reminder')
          .contains('data', { task_id: task.id })
          .maybeSingle();
        if (sent) continue;
        const body = `Time for "${task.title}".`;
        await db.from('notifications').insert({
          user_id: task.user_id,
          type: 'task_reminder',
          title: 'Task reminder',
          body,
          data: { task_id: task.id },
        });
        await sendPush(db, task.user_id, { title: 'Task reminder', body, url: '/dashboard' });
        processed += 1;
      } catch {
        /* Continue with other tasks if one notification fails */
      }
    }
    return NextResponse.json({ processed });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Cron job failed' }, { status: 500 });
  }
}