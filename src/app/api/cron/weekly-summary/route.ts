import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { sendPush } from '@/lib/notifications/push';
import { generateWeeklySummary } from '@/lib/ai/summary';
export async function GET(request: Request) {
  const denied = authorizeCron(request); if (denied) return denied;
  const db = cronClient(); if (!db) return NextResponse.json({ processed: 0, skipped: true });
  const end = new Date(); const start = new Date(end.getTime() - 6 * 86400_000); const from = start.toISOString().slice(0, 10); const to = end.toISOString().slice(0, 10); const { data: profiles } = await db.from('profiles').select('id,coaching_tone'); let processed = 0;
  for (const profile of profiles ?? []) {
    const { data: prior } = await db.from('summaries').select('id').eq('user_id', profile.id).eq('type', 'weekly').eq('period_start', from).maybeSingle(); if (prior) continue;
    const { data: tasks } = await db.from('tasks').select('*').eq('user_id', profile.id).gte('scheduled_date', from).lte('scheduled_date', to);
    try {
      const result = await generateWeeklySummary({ tasks: tasks ?? [] }, profile.coaching_tone ?? 'balanced');
      await db.from('summaries').insert({ user_id: profile.id, type: 'weekly', period_start: from, period_end: to, content: result.text });
      const body = 'Your weekly review is ready.'; await db.from('notifications').insert({ user_id: profile.id, type: 'summary_ready', title: 'Weekly review ready', body }); await sendPush(db, profile.id, { title: 'Weekly review ready', body, url: '/progress' }); processed++;
    } catch { /* AI credentials are optional. */ }
  }
  return NextResponse.json({ processed });
}