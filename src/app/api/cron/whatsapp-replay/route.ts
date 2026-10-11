import { NextResponse } from 'next/server';
import { authorizeCron } from '@/lib/notifications/cron';
import { createWhatsAppApplicationProcessor } from '@/lib/whatsapp/processor';
import {
  processWhatsAppWebhookEvent,
  type StoredWhatsAppWebhookEvent,
  type WhatsAppWebhookRepository,
} from '@/lib/whatsapp/webhook';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const BATCH_LIMIT = 20;
const MIN_AGE_MS = 60_000;
const STALE_PROCESSING_AGE_MS = 5 * 60_000;
const STALE_BATCH_LIMIT = Math.floor(BATCH_LIMIT / 2);

function createRepository(): WhatsAppWebhookRepository {
  const db = createAdminClient();
  return {
    async resolvePhoneNumber(phoneNumberId) {
      const { data, error } = await db.from('wa_numbers').select('id,user_id').eq('phone_number_id', phoneNumberId).maybeSingle();
      if (error) throw new Error('WhatsApp account lookup failed.');
      return data ? { wa_number_id: data.id, user_id: data.user_id } : null;
    },
    async insertEvent() { throw new Error('Replay cannot insert webhook events.'); },
    async getEvent(identity) {
      const { data, error } = await db.from('wa_webhook_events').select('raw_payload,processing_status,processing_attempts,processed_at').eq('wa_number_id', identity.wa_number_id).eq('dedupe_key', identity.dedupe_key).maybeSingle();
      if (error) throw new Error('WhatsApp event lookup failed.');
      return data as StoredWhatsAppWebhookEvent | null;
    },
    async markProcessing(identity, expectedStatus, expectedAttempts) {
      const { data, error } = await db.from('wa_webhook_events').update({ processing_status: 'processing', processing_attempts: expectedAttempts + 1, last_error: null }).eq('wa_number_id', identity.wa_number_id).eq('dedupe_key', identity.dedupe_key).eq('processing_status', expectedStatus).eq('processing_attempts', expectedAttempts).is('processed_at', null).select('dedupe_key').maybeSingle();
      if (error) throw new Error('WhatsApp event claim failed.');
      return Boolean(data);
    },
    async markProcessed(identity, attempts, processedAt) {
      const { data, error } = await db.from('wa_webhook_events').update({ processing_status: 'processed', processed_at: processedAt, last_error: null }).eq('wa_number_id', identity.wa_number_id).eq('dedupe_key', identity.dedupe_key).eq('processing_status', 'processing').eq('processing_attempts', attempts).is('processed_at', null).select('dedupe_key').maybeSingle();
      if (error || !data) throw new Error('WhatsApp event completion failed.');
    },
    async markFailed(identity, attempts, safeErrorCode) {
      const { error } = await db.from('wa_webhook_events').update({ processing_status: 'failed', last_error: safeErrorCode }).eq('wa_number_id', identity.wa_number_id).eq('dedupe_key', identity.dedupe_key).eq('processing_status', 'processing').eq('processing_attempts', attempts).is('processed_at', null);
      if (error) throw new Error('WhatsApp event retry marker failed.');
    },
  };
}

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  try {
    const db = createAdminClient();
    const repository = createRepository();
    const processor = createWhatsAppApplicationProcessor(db);
    const cutoff = new Date(Date.now() - MIN_AGE_MS).toISOString();
    const staleCutoff = new Date(Date.now() - STALE_PROCESSING_AGE_MS).toISOString();
    const { data: staleRows, error: staleError } = await db.from('wa_webhook_events')
      .select('wa_number_id,dedupe_key,processing_attempts')
      .eq('processing_status', 'processing')
      .lt('created_at', staleCutoff)
      .is('processed_at', null)
      .order('created_at', { ascending: true })
      .limit(STALE_BATCH_LIMIT);
    if (staleError) throw new Error('WhatsApp stale replay lookup failed.');

    const retryLimit = BATCH_LIMIT - (staleRows?.length ?? 0);
    const { data: retryRows, error: retryError } = await db.from('wa_webhook_events')
      .select('wa_number_id,dedupe_key')
      .in('processing_status', ['pending', 'failed'])
      .lt('created_at', cutoff)
      .order('created_at', { ascending: true })
      .limit(retryLimit);
    if (retryError) throw new Error('WhatsApp replay queue lookup failed.');

    let processed = 0;
    let skipped = 0;
    let failed = 0;
    for (const row of staleRows ?? []) {
      try {
        const { data: reclaimed, error: reclaimError } = await db.from('wa_webhook_events')
          .update({ processing_status: 'failed', last_error: 'stale_processing_recovered' })
          .eq('wa_number_id', row.wa_number_id)
          .eq('dedupe_key', row.dedupe_key)
          .eq('processing_status', 'processing')
          .eq('processing_attempts', row.processing_attempts)
          .lt('created_at', staleCutoff)
          .is('processed_at', null)
          .select('dedupe_key')
          .maybeSingle();
        if (reclaimError) throw new Error('WhatsApp stale event recovery failed.');
        if (!reclaimed) { skipped += 1; continue; }
        const result = await processWhatsAppWebhookEvent({ wa_number_id: row.wa_number_id, dedupe_key: row.dedupe_key }, repository, processor);
        if (result === 'processed') processed += 1;
        else skipped += 1;
      } catch {
        failed += 1;
      }
    }
    for (const row of retryRows ?? []) {
      try {
        const result = await processWhatsAppWebhookEvent({ wa_number_id: row.wa_number_id, dedupe_key: row.dedupe_key }, repository, processor);
        if (result === 'processed') processed += 1;
        else skipped += 1;
      } catch {
        failed += 1;
      }
    }
    return NextResponse.json({ ok: failed === 0, scanned: (staleRows?.length ?? 0) + (retryRows?.length ?? 0), processed, skipped, failed, limit: BATCH_LIMIT }, { status: failed === 0 ? 200 : 503 });
  } catch {
    console.error('[cron/whatsapp-replay] bounded replay failed');
    return NextResponse.json({ ok: false, error: 'WhatsApp replay could not run.' }, { status: 503 });
  }
}
