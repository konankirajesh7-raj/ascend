import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { sendPush } from '@/lib/notifications/push';
import { generateWeeklySummary } from '@/lib/ai/summary';
export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const end = new Date();
    const start = new Date(end.getTime() - 6 * 86400_000);
    const from = start.toISOString().slice(0, 10);
    const to = end.toISOString().slice(0, 10);

    const { data: profiles, error: profilesError } = await db.from('profiles').select('id,coaching_tone');
    if (profilesError) {
      return NextResponse.json({ error: 'Failed to query profiles from database' }, { status: 500 });
    }

    let processed = 0;
    for (const profile of profiles ?? []) {
      try {
        const { data: prior } = await db
          .from('summaries')
          .select('id')
          .eq('user_id', profile.id)
          .eq('type', 'weekly')
          .eq('period_start', from)
          .maybeSingle();
        if (prior) continue;

        const { data: tasks, error: tasksError } = await db
          .from('tasks')
          .select('*')
          .eq('user_id', profile.id)
          .gte('scheduled_date', from)
          .lte('scheduled_date', to);
        if (tasksError) continue;

        const result = await generateWeeklySummary({ tasks: tasks ?? [] }, profile.coaching_tone ?? 'balanced');
        await db.from('summaries').insert({
          user_id: profile.id,
          type: 'weekly',
          period_start: from,
          period_end: to,
          content: result.text,
        });

        const body = 'Your weekly review is ready.';
        await db.from('notifications').insert({
          user_id: profile.id,
          type: 'summary_ready',
          title: 'Weekly review ready',
          body,
        });

        await sendPush(db, profile.id, { title: 'Weekly review ready', body, url: '/progress' });
        processed++;
      } catch {
        /* Continue with other profiles if one summary fails */
      }
    }
    return NextResponse.json({ processed });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Cron job failed' }, { status: 500 });
  }
}