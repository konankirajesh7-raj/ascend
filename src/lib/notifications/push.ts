import webpush from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';

export type PushSubscription = {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
};

const publicKey = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
const subject = process.env.VAPID_SUBJECT || 'mailto:admin@ascend.app';

const configured = Boolean(
  publicKey &&
  privateKey &&
  !publicKey.startsWith('your_') &&
  !privateKey.startsWith('your_')
);

let vapidConfigured = false;

if (configured) {
  try {
    webpush.setVapidDetails(
      subject,
      publicKey!,
      privateKey!,
    );
    vapidConfigured = true;
  } catch (err) {
    console.error('Failed to configure VAPID details:', err);
  }
}

export function isPushConfigured() {
  return vapidConfigured;
}

export async function sendPush(
  supabase: SupabaseClient,
  userId: string,
  payload: { title: string; body: string; url?: string },
) {
  if (!vapidConfigured) return { sent: 0, skipped: true };
  const { data: subscriptions, error } = await supabase
    .from('push_subscriptions')
    .select('id, subscription')
    .eq('user_id', userId);
  if (error) throw error;

  let sent = 0;
  for (const row of subscriptions ?? []) {
    try {
      await webpush.sendNotification(row.subscription as PushSubscription, JSON.stringify(payload));
      sent += 1;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        await supabase.from('push_subscriptions').delete().eq('id', row.id);
      }
    }
  }
  return { sent, skipped: false };
}
