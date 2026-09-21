import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { sendPush } from '@/lib/notifications/push';
import { generateDailySummary } from '@/lib/ai/summary';
export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const day = new Date().toISOString().slice(0, 10);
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
          .eq('type', 'daily')
          .eq('period_start', day)
          .maybeSingle();
        if (prior) continue;

        const { data: tasks, error: tasksError } = await db
          .from('tasks')
          .select('*')
          .eq('user_id', profile.id)
          .eq('scheduled_date', day);
        if (tasksError) continue;

        const result = await generateDailySummary({ tasks: tasks ?? [] }, profile.coaching_tone ?? 'balanced');
        await db.from('summaries').insert({
          user_id: profile.id,
          type: 'daily',
          period_start: day,
          period_end: day,
          content: result.text,
        });

        const body = 'Your daily summary is ready.';
        await db.from('notifications').insert({
          user_id: profile.id,
          type: 'summary_ready',
          title: 'Daily summary ready',
          body,
        });

        await sendPush(db, profile.id, { title: 'Daily summary ready', body, url: '/progress' });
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