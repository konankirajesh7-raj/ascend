import type { SupabaseClient } from '@supabase/supabase-js';

const BATCH_SIZE = 500;
const MEDIA_BUCKET = 'whatsapp-media';

interface ExpiredMessage {
  id: string;
  media_path: string | null;
}

interface ExpiredEvent {
  id: string;
}

/**
 * Delete one bounded batch of expired WhatsApp data. Media is removed through
 * Storage's API before its message row is deleted; the raw webhook JSON is
 * never selected or logged by the retention job.
 */
export async function retainWhatsAppData(
  db: SupabaseClient,
  now = new Date(),
): Promise<{ deletedMessages: number; deletedMedia: number; deletedEvents: number }> {
  // expires_at is set to created_at + the retention period at insert time.
  // Subtracting the retention period again would keep data for 60/28 days.
  const expiry = now.toISOString();
  const { data: messages, error: messageReadError } = await db
    .from('wa_messages')
    .select('id,media_path')
    .lt('expires_at', expiry)
    .limit(BATCH_SIZE);

  if (messageReadError) throw new Error('Could not list expired WhatsApp messages.');

  const rows = (messages ?? []) as ExpiredMessage[];
  const mediaPaths = rows.map((row) => row.media_path).filter((path): path is string => Boolean(path));
  if (mediaPaths.length) {
    const { error } = await db.storage.from(MEDIA_BUCKET).remove(mediaPaths);
    if (error) throw new Error('Could not remove expired WhatsApp media.');
  }

  const messageIds = rows.map((row) => row.id);
  if (messageIds.length) {
    const { error } = await db.from('wa_messages').delete().in('id', messageIds);
    if (error) throw new Error('Could not remove expired WhatsApp messages.');
  }

  const { data: events, error: eventReadError } = await db
    .from('wa_webhook_events')
    .select('id')
    .lt('expires_at', expiry)
    .limit(BATCH_SIZE);

  if (eventReadError) throw new Error('Could not list expired WhatsApp webhook events.');

  const eventIds = ((events ?? []) as ExpiredEvent[]).map((row) => row.id);
  if (eventIds.length) {
    const { error } = await db.from('wa_webhook_events').delete().in('id', eventIds);
    if (error) throw new Error('Could not remove expired WhatsApp webhook events.');
  }

  return {
    deletedMessages: messageIds.length,
    deletedMedia: mediaPaths.length,
    deletedEvents: eventIds.length,
  };
}
