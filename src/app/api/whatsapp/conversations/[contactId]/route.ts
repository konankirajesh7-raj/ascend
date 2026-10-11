import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Text } from 'whatsapp-api-js/messages';
import { createAdminClient } from '@/lib/supabase/admin';
import { decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { createWhatsAppCloudClient, isWhatsAppGraphErrorResponse } from '@/lib/whatsapp/send';
import { consumeRateLimit } from '@/lib/utils/rate-limit';
import {
  authenticatedWhatsAppRequest,
  isSameOriginMutation,
  readJson,
  serverError,
  validContactWaId,
  WHATSAPP_PAIR_LIMIT,
  WHATSAPP_SEND_LIMIT,
  WHATSAPP_WRITE_LIMIT,
} from '../../_utils';

const contactParams = z.object({ contactId: z.string().uuid() });
const patchSchema = z.object({
  mode: z.enum(['ai', 'human', 'paused']).optional(),
  auto_reply: z.boolean().optional(),
  language: z.enum(['en', 'te', 'hi']).nullable().optional(),
  trusted_for_notices: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);

type RouteContext = { params: Promise<{ contactId: string }> };
const sendSchema = z.object({
  action: z.enum(['send', 'approve', 'edit', 'discard']),
  messageId: z.string().uuid().optional(),
  requestId: z.string().uuid().optional(),
  text: z.string().trim().max(4096).optional(),
}).strict().refine((value) => {
  if (value.action === 'send') return Boolean(value.text && value.requestId);
  if (value.action === 'edit') return Boolean(value.messageId && value.text);
  if (value.action === 'approve' || value.action === 'discard') return Boolean(value.messageId);
  return false;
});

const DRAFT_SELECT = 'id, body, occurred_at, ai_confidence, ai_intent, status, needs_approval';

async function ownedContact(auth: { supabase: Awaited<ReturnType<typeof import('@/lib/supabase/server').createClient>>; user: { id: string } }, contactId: string) {
  const { data, error } = await auth.supabase
    .from('wa_contacts')
    .select('id, user_id, wa_number_id, wa_id, name, auto_reply, mode, human_until, language, opted_out, last_inbound_at, trusted_for_notices')
    .eq('id', contactId)
    .eq('user_id', auth.user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data || !validContactWaId(data.wa_id)) return null;
  return data;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const auth = await authenticatedWhatsAppRequest('conversation');
    if ('response' in auth) return auth.response;
    const params = contactParams.safeParse(await context.params);
    if (!params.success) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

    const contact = await ownedContact(auth, params.data.contactId);
    if (!contact) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

    const [{ data: number, error: numberError }, { data: messages, error: messagesError }] = await Promise.all([
      auth.supabase
        .from('wa_numbers')
        .select('id, display_phone_number, status, api_messages_sent_month, api_messages_month_start, default_mode, persona, share_free_busy, share_class_task_names, human_takeover_minutes, assistant_signature')
        .eq('id', contact.wa_number_id)
        .eq('user_id', auth.user.id)
        .maybeSingle(),
      auth.supabase
        .from('wa_messages')
        .select('id, wamid, direction, origin, message_type, body, media_path, status, status_error_code, status_error, occurred_at, ai_model, ai_confidence, ai_intent, needs_approval')
        .eq('user_id', auth.user.id)
        .eq('wa_number_id', contact.wa_number_id)
        .eq('wa_contact_id', contact.id)
        .gt('expires_at', new Date().toISOString())
        .order('occurred_at', { ascending: true })
        .limit(300),
    ]);
    if (numberError || messagesError) return serverError();
    if (!number) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });

    const safeMediaPaths = [...new Set((messages ?? []).map((message) => message.media_path).filter((path): path is string => {
      return Boolean(path && path.startsWith(`${auth.user.id}/`) &&
        !path.split('/').some((part: string) => !part || part === '.' || part === '..'));
    }))];
    const signedUrls = new Map<string, string>();
    if (safeMediaPaths.length) {
      const { data, error } = await auth.supabase.storage.from('whatsapp-media').createSignedUrls(safeMediaPaths, 300);
      if (!error) {
        for (const entry of data ?? []) {
          if (entry.path && entry.signedUrl) signedUrls.set(entry.path, entry.signedUrl);
        }
      }
    }
    const enrichedMessages = (messages ?? []).map((message) => ({
      ...message,
      media_path: undefined,
      mediaUrl: message.media_path ? signedUrls.get(message.media_path) ?? null : null,
    }));

    return NextResponse.json({
      contact: {
        id: contact.id,
        waNumberId: contact.wa_number_id,
        waId: contact.wa_id,
        name: contact.name,
        autoReply: contact.auto_reply,
        mode: contact.mode,
        humanUntil: contact.human_until,
        language: contact.language,
        optedOut: contact.opted_out,
        lastInboundAt: contact.last_inbound_at,
        trustedForNotices: contact.trusted_for_notices,
      },
      number,
      messages: enrichedMessages,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return serverError();
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    if (!isSameOriginMutation(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
    const auth = await authenticatedWhatsAppRequest('contact-settings', WHATSAPP_WRITE_LIMIT);
    if ('response' in auth) return auth.response;
    const params = contactParams.safeParse(await context.params);
    const parsed = patchSchema.safeParse(await readJson(request));
    if (!params.success || !parsed.success) return NextResponse.json({ error: 'Invalid contact settings.' }, { status: 400 });

    const contact = await ownedContact(auth, params.data.contactId);
    if (!contact) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
    if (parsed.data.auto_reply === true && contact.opted_out) {
      return NextResponse.json({ error: 'This contact has opted out and cannot be enabled for auto-reply.' }, { status: 409 });
    }

    const update: Record<string, string | boolean | null> = { ...parsed.data };
    if (parsed.data.mode === 'human') {
      const { data: number } = await auth.supabase
        .from('wa_numbers')
        .select('human_takeover_minutes')
        .eq('id', contact.wa_number_id)
        .eq('user_id', auth.user.id)
        .maybeSingle();
      const minutes = Math.max(15, Math.min(1440, number?.human_takeover_minutes ?? 120));
      update.human_until = new Date(Date.now() + minutes * 60_000).toISOString();
    } else if (parsed.data.mode) {
      update.human_until = null;
    }

    const { data, error } = await auth.supabase
      .from('wa_contacts')
      .update(update)
      .eq('id', contact.id)
      .eq('user_id', auth.user.id)
      .select('id, wa_number_id, wa_id, name, auto_reply, mode, human_until, language, opted_out, last_inbound_at, trusted_for_notices')
      .single();
    if (error || !data) return serverError();
    return NextResponse.json({ contact: data });
  } catch {
    return serverError();
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    if (!isSameOriginMutation(request)) return NextResponse.json({ error: 'Request origin is not allowed.' }, { status: 403 });
    const auth = await authenticatedWhatsAppRequest('send', WHATSAPP_SEND_LIMIT);
    if ('response' in auth) return auth.response;
    const params = contactParams.safeParse(await context.params);
    const parsed = sendSchema.safeParse(await readJson(request));
    if (!params.success || !parsed.success) return NextResponse.json({ error: 'Invalid reply request.' }, { status: 400 });

    const contact = await ownedContact(auth, params.data.contactId);
    if (!contact) return NextResponse.json({ error: 'Conversation not found.' }, { status: 404 });
    if (contact.opted_out) return NextResponse.json({ error: 'This contact has opted out; replies are disabled.' }, { status: 409 });

    let draftId: string | null = null;
    let text = parsed.data.text?.trim() ?? '';
    if (parsed.data.action !== 'send') {
      const { data: draft, error } = await auth.supabase
        .from('wa_messages')
        .select(DRAFT_SELECT)
        .eq('id', parsed.data.messageId!)
        .eq('user_id', auth.user.id)
        .eq('wa_number_id', contact.wa_number_id)
        .eq('wa_contact_id', contact.id)
        .eq('direction', 'outbound')
        .eq('origin', 'ascend_ai')
        .eq('needs_approval', true)
        .maybeSingle();
      if (error) return serverError();
      if (!draft) return NextResponse.json({ error: 'That draft is no longer available.' }, { status: 404 });
      draftId = draft.id;

      if (parsed.data.action === 'discard') {
        const admin = createAdminClient();
        const { error: deleteError } = await admin
          .from('wa_messages')
          .delete()
          .eq('id', draft.id)
          .eq('user_id', auth.user.id)
          .eq('wa_contact_id', contact.id)
          .eq('needs_approval', true);
        if (deleteError) return serverError();
        return NextResponse.json({ discarded: true });
      }
      if (parsed.data.action === 'approve') text = draft.body?.trim() ?? '';
    }
    if (!text || text.length > 4096) return NextResponse.json({ error: 'Write a reply of up to 4,096 characters.' }, { status: 400 });

    const requestId = parsed.data.action === 'send' ? parsed.data.requestId! : null;
    const admin = createAdminClient();
    if (requestId) {
      const { data: previousAttempt, error: attemptLookupError } = await admin.from('wa_messages')
        .select('id, wa_contact_id, wamid, body, status, occurred_at')
        .eq('user_id', auth.user.id)
        .eq('client_request_id', requestId)
        .maybeSingle();
      if (attemptLookupError) return serverError();
      if (previousAttempt) {
        if (previousAttempt.wa_contact_id !== contact.id) return NextResponse.json({ error: 'This request ID was already used.' }, { status: 409 });
        if (previousAttempt.status === 'sent') {
          return NextResponse.json({ sent: true, message: { wamid: previousAttempt.wamid, direction: 'outbound', origin: 'ascend_manual', message_type: 'text', body: previousAttempt.body, status: 'sent', occurred_at: previousAttempt.occurred_at } }, { headers: { 'Cache-Control': 'no-store' } });
        }
        return NextResponse.json({ error: 'This send is already queued. Check WhatsApp before trying again.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    const lastInbound = contact.last_inbound_at ? Date.parse(contact.last_inbound_at) : NaN;
    const now = Date.now();
    if (!Number.isFinite(lastInbound) || lastInbound > now || now - lastInbound >= 24 * 60 * 60_000) {
      return NextResponse.json({ error: 'The 24-hour reply window has closed. Reply from your WhatsApp app instead.' }, { status: 409 });
    }
    if (process.env.WHATSAPP_GLOBAL_KILL_SWITCH?.toLowerCase() === 'true') {
      return NextResponse.json({ error: 'WhatsApp API sending is temporarily paused.' }, { status: 503 });
    }

    const pairLimit = await consumeRateLimit(`whatsapp:pair:${auth.user.id}:${contact.id}`, WHATSAPP_PAIR_LIMIT);
    if (!pairLimit.allowed) {
      return NextResponse.json({ error: 'Wait six seconds before replying to this contact again.' }, { status: 429, headers: { 'Retry-After': '6' } });
    }

    const [{ data: number, error: numberError }, { count: recentOutbound, error: recentError }] = await Promise.all([
      auth.supabase
        .from('wa_numbers')
        .select('id, phone_number_id, display_phone_number, status, api_messages_sent_month, api_messages_month_start')
        .eq('id', contact.wa_number_id)
        .eq('user_id', auth.user.id)
        .maybeSingle(),
      auth.supabase
        .from('wa_messages')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', auth.user.id)
        .eq('wa_contact_id', contact.id)
        .eq('direction', 'outbound')
        .gte('occurred_at', new Date(now - 6_000).toISOString()),
    ]);
    if (numberError || recentError) return serverError();
    if (!number || number.status !== 'connected') return NextResponse.json({ error: 'This WhatsApp number is not connected.' }, { status: 409 });
    if ((recentOutbound ?? 0) > 0) return NextResponse.json({ error: 'Wait six seconds before replying to this contact again.' }, { status: 429, headers: { 'Retry-After': '6' } });

    const utcMonth = new Date(now).toISOString().slice(0, 7) + '-01';
    const countThisMonth = number.api_messages_month_start === utcMonth ? number.api_messages_sent_month : 0;
    if (countThisMonth >= 1000) return NextResponse.json({ error: 'The free monthly WhatsApp message allowance is used up.' }, { status: 429 });

    const today = new Date(now).toISOString().slice(0, 10) + 'T00:00:00.000Z';
    const { count: dailyOutbound, error: dailyError } = await auth.supabase
      .from('wa_messages')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', auth.user.id)
      .eq('wa_contact_id', contact.id)
      .eq('direction', 'outbound')
      .gte('occurred_at', today);
    if (dailyError) return serverError();
    if ((dailyOutbound ?? 0) >= 20) return NextResponse.json({ error: 'The daily reply limit for this contact has been reached.' }, { status: 429 });

    const { data: credentials, error: credentialsError } = await admin
      .from('wa_numbers')
      .select('phone_number_id, encrypted_business_token')
      .eq('id', number.id)
      .eq('user_id', auth.user.id)
      .eq('status', 'connected')
      .maybeSingle();
    if (credentialsError || !credentials) return serverError();

    // One database transaction enforces both the shared contact cooldown and
    // the number-wide monthly cap across concurrent API/webhook instances.
    const { data: reservation, error: reserveError } = await admin.rpc('reserve_whatsapp_api_message', {
      p_user_id: auth.user.id,
      p_number_id: number.id,
      p_contact_id: contact.id,
      p_now: new Date(now).toISOString(),
      p_automatic: false,
    });
    if (reserveError) return serverError();
    if (reservation === 'pair_cooldown') {
      return NextResponse.json({ error: 'Wait six seconds before replying to this contact again.' }, { status: 429, headers: { 'Retry-After': '6' } });
    }
    if (reservation === 'daily_contact_cap') {
      return NextResponse.json({ error: 'The daily reply limit for this contact has been reached.' }, { status: 429 });
    }
    if (reservation === 'monthly_free_tier_cap') {
      return NextResponse.json({ error: 'The free monthly WhatsApp message allowance is used up.' }, { status: 429 });
    }
    if (reservation !== 'reserved') return NextResponse.json({ error: 'This WhatsApp connection or contact is no longer available.' }, { status: 409 });

    let pendingMessageId: string;
    if (draftId) {
      // Claim an approval draft before the provider call. If Meta accepts the
      // send but persistence later fails, the queued row remains non-retryable.
      const { data: claimed, error: claimError } = await admin.from('wa_messages')
        .update({ origin: 'ascend_manual', status: 'queued', body: text, needs_approval: false, occurred_at: new Date(now).toISOString() })
        .eq('id', draftId)
        .eq('user_id', auth.user.id)
        .eq('wa_contact_id', contact.id)
        .eq('origin', 'ascend_ai')
        .eq('needs_approval', true)
        .select('id')
        .maybeSingle();
      if (claimError || !claimed) return NextResponse.json({ error: 'This draft is already being sent or is no longer available.' }, { status: 409 });
      pendingMessageId = claimed.id;
    } else {
      const { data: queued, error: queueError } = await admin.from('wa_messages').insert({
        user_id: auth.user.id,
        wa_number_id: number.id,
        wa_contact_id: contact.id,
        wamid: `manual-pending:${requestId}`,
        client_request_id: requestId,
        direction: 'outbound',
        origin: 'ascend_manual',
        message_type: 'text',
        body: text,
        status: 'queued',
        occurred_at: new Date(now).toISOString(),
        needs_approval: false,
      }).select('id').single();
      if (queueError || !queued) {
        if (queueError?.code === '23505') {
          return NextResponse.json({ error: 'This send request was already recorded. Check WhatsApp before retrying.' }, { status: 409, headers: { 'Cache-Control': 'no-store' } });
        }
        return serverError();
      }
      pendingMessageId = queued.id;
    }

    let wamid: string;
    try {
      const accessToken = decryptIntegrationSecret(credentials.encrypted_business_token);
      const api = createWhatsAppCloudClient(accessToken);
      const sent = await api.sendMessage(
        credentials.phone_number_id,
        contact.wa_id.replace(/^\+/, ''),
        new Text(text, false),
      );
      if (isWhatsAppGraphErrorResponse(sent)) {
        throw new Error(`Graph API rejected message (${sent.error.code}).`);
      }
      wamid = sent.messages?.[0]?.id ?? '';
      if (!wamid.startsWith('wamid.')) throw new Error('WhatsApp returned an invalid message receipt.');
    } catch {
      return NextResponse.json({ error: 'WhatsApp could not confirm this send. Check the chat before trying again.' }, { status: 502 });
    }

    const sentAt = new Date().toISOString();
    const { data: saved, error: saveError } = await admin.from('wa_messages').update({ wamid, body: text, status: 'sent', occurred_at: sentAt, needs_approval: false })
      .eq('id', pendingMessageId).eq('user_id', auth.user.id).eq('wa_contact_id', contact.id).eq('status', 'queued').select('id').maybeSingle();
    if (saveError || !saved) {
      return NextResponse.json({ sent: true, saved: false, messageId: wamid }, { headers: { 'Cache-Control': 'no-store' } });
    }
    return NextResponse.json({ sent: true, message: { wamid, direction: 'outbound', origin: 'ascend_manual', message_type: 'text', body: text, status: 'sent', occurred_at: sentAt } });
  } catch {
    return serverError();
  }
}
