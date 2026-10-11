import { NextResponse } from 'next/server';
import { authorizeCron } from '@/lib/notifications/cron';
import { createAdminClient } from '@/lib/supabase/admin';
import { retainWhatsAppData } from '@/lib/whatsapp/retention';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  try {
    const result = await retainWhatsAppData(createAdminClient());
    return NextResponse.json({ ok: true, ...result });
  } catch {
    // Do not include row contents, media paths, or payloads in logs/responses.
    console.error('[cron/whatsapp-retention] bounded cleanup failed');
    return NextResponse.json({ ok: false, error: 'WhatsApp retention could not run.' }, { status: 503 });
  }
}
