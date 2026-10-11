import 'server-only';

import { after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  createWhatsAppWebhookHandlers,
  type WhatsAppWebhookEventInsert,
  type NormalizedWhatsAppWebhookEvent,
  type WhatsAppWebhookRepository,
} from '@/lib/whatsapp/webhook';
import { createWhatsAppApplicationProcessor } from '@/lib/whatsapp/processor';
import type { WhatsAppWebhookProcessor } from '@/lib/whatsapp/webhook';

export const maxDuration = 120;

let applicationProcessor: WhatsAppWebhookProcessor | undefined;
const processApplicationEvent: WhatsAppWebhookProcessor = (event, key) => {
  applicationProcessor ??= createWhatsAppApplicationProcessor(createAdminClient());
  return applicationProcessor(event, key);
};

function createRepository(): WhatsAppWebhookRepository {
  const supabase = createAdminClient();

  return {
    async resolvePhoneNumber(phoneNumberId) {
      const isWaba = phoneNumberId.startsWith('waba:');
      const { data, error } = await supabase.from('wa_numbers').select('id, user_id')
        .eq(isWaba ? 'waba_id' : 'phone_number_id', isWaba ? phoneNumberId.slice(5) : phoneNumberId)
        .limit(1).maybeSingle();

      if (error) throw new Error('WhatsApp phone number lookup failed.');
      if (!data?.id || !data.user_id) return null;
      return { wa_number_id: data.id, user_id: data.user_id };
    },

    async insertEvent(event: WhatsAppWebhookEventInsert) {
      const { error } = await supabase.from('wa_webhook_events').insert(event);
      if (!error) return;

      if (error.code === '23505') {
        const { data, error: lookupError } = await supabase
          .from('wa_webhook_events')
          .select('wa_number_id, dedupe_key')
          .eq('wa_number_id', event.wa_number_id)
          .eq('dedupe_key', event.dedupe_key)
          .maybeSingle();
        if (
          !lookupError &&
          data?.wa_number_id === event.wa_number_id &&
          data.dedupe_key === event.dedupe_key
        ) return;
      }

      throw new Error('WhatsApp webhook event persistence failed.');
    },

    async getEvent(identity) {
      const { data, error } = await supabase
        .from('wa_webhook_events')
        .select('raw_payload, processing_status, processing_attempts, processed_at')
        .eq('wa_number_id', identity.wa_number_id)
        .eq('dedupe_key', identity.dedupe_key)
        .maybeSingle();

      if (error) throw new Error('WhatsApp webhook event lookup failed.');
      if (!data) return null;
      return {
        raw_payload: data.raw_payload as NormalizedWhatsAppWebhookEvent,
        processing_status: data.processing_status as 'pending' | 'processing' | 'processed' | 'failed',
        processing_attempts: data.processing_attempts,
        processed_at: data.processed_at,
      };
    },

    async markProcessing(identity, expectedStatus, expectedAttempts) {
      const { data, error } = await supabase
        .from('wa_webhook_events')
        .update({ processing_status: 'processing', processing_attempts: expectedAttempts + 1, last_error: null })
        .eq('wa_number_id', identity.wa_number_id)
        .eq('dedupe_key', identity.dedupe_key)
        .eq('processing_status', expectedStatus)
        .eq('processing_attempts', expectedAttempts)
        .is('processed_at', null)
        .select('id')
        .maybeSingle();
      if (error) throw new Error('WhatsApp webhook completion update failed.');
      return Boolean(data);
    },

    async markProcessed(identity, attempts, processedAt) {
      const { data, error } = await supabase
        .from('wa_webhook_events')
        .update({ processing_status: 'processed', processed_at: processedAt, last_error: null })
        .eq('wa_number_id', identity.wa_number_id)
        .eq('dedupe_key', identity.dedupe_key)
        .eq('processing_status', 'processing')
        .eq('processing_attempts', attempts)
        .is('processed_at', null)
        .select('id')
        .maybeSingle();
      if (error || !data) throw new Error('WhatsApp webhook completion update failed.');
    },

    async markFailed(identity, attempts, safeErrorCode) {
      const { error } = await supabase
        .from('wa_webhook_events')
        .update({ processing_status: 'failed', last_error: safeErrorCode })
        .eq('wa_number_id', identity.wa_number_id)
        .eq('dedupe_key', identity.dedupe_key)
        .eq('processing_status', 'processing')
        .eq('processing_attempts', attempts)
        .is('processed_at', null);
      if (error) throw new Error('WhatsApp webhook retry marker update failed.');
    },
  };
}

const handlers = createWhatsAppWebhookHandlers({
  appSecret: process.env.WHATSAPP_APP_SECRET,
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN,
  getRepository: createRepository,
  schedule: (work) => after(work),
  processor: processApplicationEvent,
});

export const GET = handlers.GET;
export const POST = handlers.POST;
