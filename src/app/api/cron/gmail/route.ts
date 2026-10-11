import { NextResponse } from 'next/server';
import { authorizeCron } from '@/lib/notifications/cron';
import { createAdminClient } from '@/lib/supabase/admin';
import { syncDueGmailAccounts } from '@/lib/gmail/sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;
  try {
    const result = await syncDueGmailAccounts(createAdminClient());
    return NextResponse.json({ ok: true, ...result });
  } catch {
    console.error('[cron/gmail] bounded sync failed');
    return NextResponse.json({ ok: false, error: 'Gmail sync could not run.' }, { status: 503 });
  }
}
