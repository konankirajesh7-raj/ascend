import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
export async function GET(request: Request) {
  const denied = authorizeCron(request); if (denied) return denied;
  const db = cronClient(); if (!db) return NextResponse.json({ processed: 0, skipped: true });
  const { data: profiles, error } = await db.from('profiles').select('id'); if (error) return NextResponse.json({ error: 'Unable to query profiles' }, { status: 500 });
  let processed = 0; for (const profile of profiles ?? []) { const result = await db.rpc('update_streak', { p_user_id: profile.id }); if (!result.error) processed++; }
  return NextResponse.json({ processed });
}