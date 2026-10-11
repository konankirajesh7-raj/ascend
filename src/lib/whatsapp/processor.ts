import 'server-only';

import { decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { transcribeVoice } from '@/lib/ai/transcribe';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { createAdminClient } from '@/lib/supabase/admin';
import type { SupabaseClient } from '@supabase/supabase-js';
import { downloadWhatsAppMedia, markWhatsAppMessageRead } from './send';
import { routeWhatsAppInbound, type WhatsAppInboundProcessorPorts } from './router';
import type { NormalizedWhatsAppEvent, WhatsAppAgentContext, WhatsAppContactRecord, WhatsAppNumberRecord, WhatsAppMessageType } from './types';
import type { NormalizedWhatsAppWebhookEvent, WhatsAppWebhookProcessor } from './webhook';

type UnknownRecord = Record<string, unknown>;
type ContextQueryResult<T> = { data: T[] | null; error: unknown | null };
type RoutineContextRow = { kind?: string; label?: string; start_time?: string | null; end_time?: string | null };
type TaskContextRow = { title?: string; scheduled_time?: string | null; duration_minutes?: number | null; status?: string };
const isRecord = (value: unknown): value is UnknownRecord => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown, max = 4_000): string | null => typeof value === 'string' ? value.slice(0, max) : null;

function localScheduleClock(date: Date, timezone: string | null): { date: string; weekday: number; minute: number } {
  let zone = timezone || 'UTC';
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(date); } catch { zone = 'UTC'; }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const field = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  const dateString = `${field('year')}-${field('month')}-${field('day')}`;
  return { date: dateString, weekday: new Date(`${dateString}T00:00:00Z`).getUTCDay(), minute: Number(field('hour')) * 60 + Number(field('minute')) };
}

function isoTimestamp(value: unknown): string {
  const seconds = typeof value === 'string' && /^\d{1,12}$/.test(value) ? Number(value) : NaN;
  if (!Number.isSafeInteger(seconds) || seconds < 0 || seconds * 1_000 > 8_640_000_000_000_000) return '1970-01-01T00:00:00.000Z';
  return new Date(seconds * 1_000).toISOString();
}

function normalizedMessageType(value: unknown): WhatsAppMessageType {
  return value === 'text' || value === 'image' || value === 'document' || value === 'audio' || value === 'video' || value === 'sticker' || value === 'location' || value === 'interactive' || value === 'contacts' || value === 'reaction'
    ? value : 'unknown';
}

function messageText(type: WhatsAppMessageType, message: UnknownRecord): string | null {
  if (type === 'text' && isRecord(message.text)) return text(message.text.body);
  if ((type === 'image' || type === 'document' || type === 'video') && isRecord(message[type])) return text(message[type].caption);
  if (type === 'interactive' && isRecord(message.interactive)) {
    const button = isRecord(message.interactive.button_reply) ? message.interactive.button_reply.title : null;
    const list = isRecord(message.interactive.list_reply) ? message.interactive.list_reply.title : null;
    return text(button ?? list);
  }
  return null;
}

function contactName(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const name = text(isRecord(value.profile) ? value.profile.name : value.full_name ?? value.name, 320)?.trim();
  return name || null;
}

function phoneDigits(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\+?[1-9]\d{6,14}$/.test(value)) return null;
  return value.replace(/^\+/, '');
}

export function isExplicitAccountDisconnect(value: unknown): boolean {
  if (!isRecord(value) || typeof value.event !== 'string') return false;
  return value.event === 'PARTNER_REMOVED' || value.event === 'ACCOUNT_DELETED';
}

function historyMessageRows(value: UnknownRecord): UnknownRecord[] {
  const history = Array.isArray(value.history) ? value.history : [];
  const rows: UnknownRecord[] = [];
  for (const thread of history) {
    if (!isRecord(thread)) continue;
    const messages = Array.isArray(thread.messages) ? thread.messages : [];
    for (const message of messages) if (isRecord(message)) rows.push(message);
  }
  return rows.slice(0, 200);
}

async function ingestDirectHistory(db: SupabaseClient, event: NormalizedWhatsAppWebhookEvent) {
  const numberQuery = db.from('wa_numbers').select('id,user_id,display_phone_number,default_mode');
  const { data: number, error } = event.phone_number_id.startsWith('waba:')
    ? await numberQuery.eq('waba_id', event.phone_number_id.slice('waba:'.length)).limit(1).maybeSingle()
    : await numberQuery.eq('phone_number_id', event.phone_number_id).maybeSingle();
  if (error || !number) return;
  const owner = phoneDigits(number.display_phone_number);
  if (!owner) return;
  const rows = historyMessageRows(event.value);
  for (const message of rows) {
    if (typeof message.id !== 'string' || !message.id || message.id.length > 255) continue;
    const from = phoneDigits(message.from);
    const to = phoneDigits(message.to);
    if (!from || !to) continue; // excludes groups and incomplete/ambiguous history shapes
    const outbound = from === owner;
    const inbound = to === owner;
    if (outbound === inbound) continue;
    const contactWaId = outbound ? to : from;
    const messageType = normalizedMessageType(message.type);
    const { error: contactError } = await db.from('wa_contacts').upsert({ user_id: number.user_id, wa_number_id: number.id, wa_id: contactWaId, mode: number.default_mode }, { onConflict: 'wa_number_id,wa_id', ignoreDuplicates: true });
    if (contactError) throw new Error('WhatsApp history contact sync failed.');
    const { data: contact, error: lookupError } = await db.from('wa_contacts').select('id')
      .eq('wa_number_id', number.id).eq('wa_id', contactWaId).maybeSingle();
    if (lookupError || !contact) throw new Error('WhatsApp history contact lookup failed.');
    const { error: messageError } = await db.from('wa_messages').upsert({
      user_id: number.user_id,
      wa_number_id: number.id,
      wa_contact_id: contact.id,
      wamid: message.id,
      direction: outbound ? 'outbound' : 'inbound',
      origin: outbound ? 'your_phone' : 'contact',
      message_type: messageType,
      body: messageText(messageType, message),
      media_path: null,
      status: outbound ? 'sent' : 'received',
      occurred_at: isoTimestamp(message.timestamp),
      needs_approval: false,
    }, { onConflict: 'wa_number_id,wamid', ignoreDuplicates: true });
    if (messageError) throw new Error('WhatsApp history message sync failed.');
  }
}

/** Parse only documented Cloud API fields into the small internal event union. */
export function normalizeWhatsAppApplicationEvents(event: NormalizedWhatsAppWebhookEvent): NormalizedWhatsAppEvent[] {
  const value = event.value;
  const result: NormalizedWhatsAppEvent[] = [];
  const stateSync = Array.isArray(value.state_sync) ? value.state_sync : [];
  const syncedContacts = stateSync.flatMap((entry) => isRecord(entry) && entry.type === 'contact' && isRecord(entry.contact) ? [entry.contact] : []);
  const contactRows = [...(Array.isArray(value.contacts) ? value.contacts.filter(isRecord) : []), ...syncedContacts];
  const names = new Map(contactRows.flatMap((row) => typeof row.wa_id === 'string' ? [[row.wa_id, contactName(row)] as const] : []));
  const isEcho = event.field === 'smb_message_echoes';

  for (const row of contactRows) {
    const waId = phoneDigits(row.wa_id ?? row.phone_number);
    if (waId) {
      result.push({ kind: 'contact', phoneNumberId: event.phone_number_id, waId, displayName: contactName(row) });
    }
  }

  if (Array.isArray(value.messages)) for (const raw of value.messages) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length > 255) continue;
    const type = normalizedMessageType(raw.type);
    if (isEcho) {
      const to = typeof raw.to === 'string' ? raw.to : typeof raw.recipient_id === 'string' ? raw.recipient_id : null;
      const phoneTo = phoneDigits(to);
      if (!phoneTo) continue;
      if (!names.has(phoneTo)) result.push({ kind: 'contact', phoneNumberId: event.phone_number_id, waId: phoneTo, displayName: null });
      result.push({ kind: 'echo', phoneNumberId: event.phone_number_id, messageId: raw.id, contactWaId: phoneTo, occurredAt: isoTimestamp(raw.timestamp), messageType: type, text: messageText(type, raw) });
      continue;
    }
    const from = phoneDigits(raw.from);
    if (!from) continue;
    const media = isRecord(raw[type]) ? raw[type] : null;
    result.push({
      kind: 'inbound', phoneNumberId: event.phone_number_id, messageId: raw.id, from,
      occurredAt: isoTimestamp(raw.timestamp), messageType: type, text: messageText(type, raw),
      ...(typeof media?.id === 'string' ? { mediaId: media.id } : {}),
    });
  }

  if (Array.isArray(value.statuses)) for (const status of value.statuses) {
    if (!isRecord(status) || typeof status.id !== 'string') continue;
    if (status.status !== 'sent' && status.status !== 'delivered' && status.status !== 'read' && status.status !== 'failed') continue;
    const error = Array.isArray(status.errors) && isRecord(status.errors[0]) ? status.errors[0].code : null;
    result.push({ kind: 'status', phoneNumberId: event.phone_number_id, messageId: status.id, status: status.status, occurredAt: isoTimestamp(status.timestamp), errorCode: typeof error === 'number' && Number.isSafeInteger(error) ? error : null });
  }
  return result;
}

export function isClearWhatsAppHumanRequest(value: string | null | undefined): boolean {
  if (!value) return false;
  const message = value.trim().toLocaleLowerCase();
  return /\b(?:please\s+)?(?:talk|speak)\s+to\s+(?:a\s+)?(?:human|person|real person|someone)\b|\bconnect me to (?:a )?(?:human|person|agent)\b|\b(?:human|person)\s+please\b|మనిషితో\s+మాట్లాడ(?:ాలి|ండి)|వ్యక్తితో\s+మాట్లాడ(?:ాలి|ండి)|మానవ\s+సహాయం|\b(?:manishi tho matladali|manishi tho maatladali)\b|इंसान से बात|व्यक्ति से बात|मानव एजेंट से बात|\b(?:insaan se baat|aadmi se baat)\b/iu.test(message);
}

export function isClearWhatsAppOptOut(value: string | null | undefined): boolean {
  if (!value) return false;
  const message = value.trim().toLocaleLowerCase().replace(/[.!?。！؟]+$/gu, '').trim();
  return /^(?:stop|unsubscribe|unsubscribe me|stop messaging me|stop sending me messages|do not message me|don't message me|opt out|ఆపు|ఆపండి|సందేశాలు ఆపండి|చందా రద్దు|बंद|रोकें|रोक दो|अनसब्सक्राइब|संदेश बंद करो|संदेश रोकें)$/iu.test(message);
}

type WhatsAppInboundControl = Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>;
type WhatsAppControlAction = 'human_request' | 'opt_out';

const MIME_ALLOWLIST: Record<string, ReadonlySet<string>> = {
  audio: new Set(['audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'audio/wav', 'audio/webm']),
  image: new Set(['image/jpeg', 'image/png', 'image/webp']),
  document: new Set(['application/pdf', 'text/plain']),
};

function safeExtension(mime: string): string | null {
  return ({ 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/wav': 'wav', 'audio/webm': 'webm', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/plain': 'txt' } as Record<string, string>)[mime] ?? null;
}

function makePorts(db: SupabaseClient, mediaPathByWamid: Map<string, string>): WhatsAppInboundProcessorPorts {
  const getNumber = async (phoneNumberId: string) => {
    const numberQuery = db.from('wa_numbers').select('*');
    const { data, error } = phoneNumberId.startsWith('waba:')
      ? await numberQuery.eq('waba_id', phoneNumberId.slice('waba:'.length)).limit(1).maybeSingle()
      : await numberQuery.eq('phone_number_id', phoneNumberId).maybeSingle();
    if (error) throw new Error('WhatsApp account lookup failed.');
    return data as WhatsAppNumberRecord | null;
  };
  const ensureContact = async (number: WhatsAppNumberRecord, waId: string, name: string | null = null) => {
    const { error: upsertError } = await db.from('wa_contacts').upsert({ user_id: number.user_id, wa_number_id: number.id, wa_id: waId, mode: number.default_mode, ...(name ? { name } : {}) }, { onConflict: 'wa_number_id,wa_id', ignoreDuplicates: true });
    if (upsertError) throw new Error('WhatsApp contact could not be saved.');
    const { data, error } = await db.from('wa_contacts').select('*').eq('wa_number_id', number.id).eq('wa_id', waId).maybeSingle();
    if (error || !data) throw new Error('WhatsApp contact could not be loaded.');
    return data as WhatsAppContactRecord;
  };
  return {
    async reserveApiMessage(number, contact, now) {
      const rpcDb = db as unknown as { rpc(name: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> };
      const { data, error } = await rpcDb.rpc('reserve_whatsapp_api_message', {
        p_user_id: number.user_id,
        p_number_id: number.id,
        p_contact_id: contact.id,
        p_now: now.toISOString(),
        p_automatic: true,
      });
      if (error) throw new Error('WhatsApp API message reservation failed.');
      if (data === 'reserved' || data === 'pair_cooldown' || data === 'daily_contact_cap' || data === 'monthly_free_tier_cap') return data;
      throw new Error('WhatsApp number is unavailable.');
    },
    async markReadAndTyping(number, messageId) {
      try {
        await markWhatsAppMessageRead({
          accessToken: decryptIntegrationSecret(number.encrypted_business_token),
          phoneNumberId: number.phone_number_id,
          messageId,
          showTypingIndicator: true,
        });
      } catch {
        // Read/typing signals are not allowed to block safe message handling.
      }
    },
    async loadNumber(id) { return getNumber(id); },
    async loadContact(number, waId) {
      const { data, error } = await db.from('wa_contacts').select('*').eq('wa_number_id', number.id).eq('wa_id', waId).maybeSingle();
      if (error) throw new Error('WhatsApp contact lookup failed.');
      return data as WhatsAppContactRecord | null;
    },
    async syncContact(event) {
      const number = await getNumber(event.phoneNumberId);
      if (!number) return;
      const { data: existing, error: lookupError } = await db.from('wa_contacts').select('id').eq('wa_number_id', number.id).eq('wa_id', event.waId).maybeSingle();
      if (lookupError) throw new Error('WhatsApp contact sync lookup failed.');
      if (!existing) await ensureContact(number, event.waId, event.displayName ?? null);
      else if (event.displayName) {
        const { error } = await db.from('wa_contacts').update({ name: event.displayName }).eq('id', existing.id).eq('user_id', number.user_id);
        if (error) throw new Error('WhatsApp contact sync failed.');
      }
    },
    async recordInbound(event) {
      const number = await getNumber(event.phoneNumberId);
      if (!number) return false;
      const contact = await ensureContact(number, event.from);
      const { error } = await db.from('wa_messages').insert({ user_id: number.user_id, wa_number_id: number.id, wa_contact_id: contact.id, wamid: event.messageId, direction: 'inbound', origin: 'contact', message_type: event.messageType, body: event.transcript ?? event.text ?? null, media_path: mediaPathByWamid.get(event.messageId) ?? null, status: 'received', occurred_at: event.occurredAt, needs_approval: false });
      if (error?.code === '23505') return false;
      if (error) throw new Error('WhatsApp inbound message could not be saved.');
      const { error: updateError } = await db.from('wa_contacts').update({ last_inbound_at: event.occurredAt }).eq('id', contact.id).eq('user_id', number.user_id);
      if (updateError) throw new Error('WhatsApp contact activity could not be saved.');
      return true;
    },
    async updateStatus(event) {
      const number = await getNumber(event.phoneNumberId);
      if (!number) return;
      const safeCode = event.status === 'failed' && event.errorCode !== null && event.errorCode !== undefined ? String(event.errorCode).slice(0, 64) : null;
      const { error } = await db.from('wa_messages').update({ status: event.status, status_error_code: safeCode, status_error: safeCode ? `Provider error ${safeCode}` : null }).eq('wa_number_id', number.id).eq('wamid', event.messageId).eq('direction', 'outbound');
      if (error) throw new Error('WhatsApp message status update failed.');
    },
    async recordPhoneEcho(event, humanUntil) {
      const number = await getNumber(event.phoneNumberId);
      if (!number) return;
      const contact = await ensureContact(number, event.contactWaId);
      const { error: updateError } = await db.from('wa_contacts').update({ mode: 'human', human_until: humanUntil }).eq('id', contact.id).eq('user_id', number.user_id);
      if (updateError) throw new Error('WhatsApp human handoff could not be saved.');
      const { error } = await db.from('wa_messages').insert({ user_id: number.user_id, wa_number_id: number.id, wa_contact_id: contact.id, wamid: event.messageId, direction: 'outbound', origin: 'your_phone', message_type: event.messageType, body: event.text ?? null, status: 'sent', occurred_at: event.occurredAt, needs_approval: false });
      if (error && error.code !== '23505') throw new Error('WhatsApp phone message could not be saved.');
    },
    async loadSafetySnapshot(number, contact, now) {
      const dayStart = new Date(now); dayStart.setUTCHours(0, 0, 0, 0);
      const dayBucket = dayStart.toISOString().slice(0, 10);
      const [{ count, error }, { data: counter, error: counterError }] = await Promise.all([
        db.from('wa_messages').select('id', { count: 'exact', head: true }).eq('wa_contact_id', contact.id).eq('direction', 'outbound').in('origin', ['ascend_ai', 'ascend_manual']).gte('occurred_at', dayStart.toISOString()),
        db.from('wa_contacts').select('api_messages_sent_today,api_messages_day_start').eq('id', contact.id).eq('user_id', number.user_id).eq('wa_number_id', number.id).maybeSingle(),
      ]);
      if (error || counterError || !counter) throw new Error('WhatsApp safety counters unavailable.');
      const counterDay = typeof counter.api_messages_day_start === 'string' ? counter.api_messages_day_start.slice(0, 10) : '';
      const validCounterDay = /^\d{4}-\d{2}-\d{2}$/.test(counterDay) && Number.isFinite(Date.parse(`${counterDay}T00:00:00Z`));
      const reservedToday = !validCounterDay
        ? Number.MAX_SAFE_INTEGER
        : counterDay === dayBucket
          ? (Number.isSafeInteger(counter.api_messages_sent_today) && counter.api_messages_sent_today >= 0 ? counter.api_messages_sent_today : Number.MAX_SAFE_INTEGER)
          : counterDay > dayBucket ? Number.MAX_SAFE_INTEGER : 0;
      const { data: latest } = await db.from('wa_messages').select('occurred_at').eq('wa_contact_id', contact.id).eq('direction', 'outbound').in('origin', ['ascend_ai', 'ascend_manual']).order('occurred_at', { ascending: false }).limit(1).maybeSingle();
      return { global_kill_switch: process.env.WHATSAPP_GLOBAL_KILL_SWITCH?.toLowerCase() === 'true', contact_api_messages_today: Math.max(count ?? 0, reservedToday), last_api_outbound_at: latest?.occurred_at ?? null };
    },
    async loadAgentContext(number, contact, event) {
      const { data: history, error: historyError } = await db.from('wa_messages').select('direction, body')
        .eq('wa_contact_id', contact.id).eq('user_id', number.user_id)
        .order('occurred_at', { ascending: false }).limit(20);
      if (historyError) throw new Error('WhatsApp conversation context unavailable.');
      const messageWords = [...new Set((event.transcript ?? event.text ?? '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].slice(0, 4);
      const faqQueries = await Promise.all(messageWords.map((word) => db.from('kb_entries')
        .select('question, answer, language').eq('user_id', number.user_id)
        .ilike('question', `%${word}%`).limit(8)));
      if (faqQueries.some((query) => query.error)) throw new Error('WhatsApp FAQ context unavailable.');
      const faqRows = [...new Map(faqQueries.flatMap((query) => query.data ?? []).map((faq) => [`${faq.question}\n${faq.answer}`, faq])).values()];
      const words = new Set(messageWords);
      const matchingFaqs = faqRows.map((faq) => ({ faq, score: (faq.question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word: string) => words.has(word)).length })).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 5).map(({ faq }) => ({ question: faq.question, answer: faq.answer }));
      const sharing = number.share_class_task_names ? 'class_and_task_names' : number.share_free_busy ? 'free_busy' : 'none';
      let schedule: WhatsAppAgentContext['schedule'] = { sharing };
      if (sharing !== 'none') {
        const now = new Date();
        const { data: profile, error: profileError } = await db.from('profiles').select('timezone').eq('id', number.user_id).maybeSingle();
        if (profileError) throw new Error('WhatsApp schedule timezone unavailable.');
        const local = localScheduleClock(now, profile?.timezone ?? null);
        const routineQuery = db.from('routine_blocks').select(sharing === 'class_and_task_names' ? 'kind,label,start_time,end_time' : 'start_time,end_time').eq('user_id', number.user_id).eq('weekday', local.weekday) as unknown as Promise<ContextQueryResult<RoutineContextRow>>;
        const taskQuery = db.from('tasks').select(sharing === 'class_and_task_names' ? 'title,scheduled_time,duration_minutes,status' : 'scheduled_time,duration_minutes,status').eq('user_id', number.user_id).eq('scheduled_date', local.date).limit(100) as unknown as Promise<ContextQueryResult<TaskContextRow>>;
        const [routineResult, taskResult] = await Promise.all([routineQuery, taskQuery]);
        if (routineResult.error || taskResult.error) throw new Error('WhatsApp schedule context unavailable.');
        const routines = (routineResult.data ?? []) as RoutineContextRow[];
        const tasks = (taskResult.data ?? []) as TaskContextRow[];
        if (sharing === 'free_busy') {
          const intervals: Array<[number, number]> = [];
          const minute = (value: unknown) => typeof value === 'string' && /^\d{2}:\d{2}/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null;
          for (const row of routines) {
            const start = minute(row.start_time); const end = minute(row.end_time);
            if (start !== null && end !== null && end > start) intervals.push([start, end]);
          }
          for (const row of tasks) {
            if (row.status === 'done') continue;
            const start = minute(row.scheduled_time); const duration = Number(row.duration_minutes);
            if (start !== null && Number.isFinite(duration) && duration > 0) intervals.push([start, Math.min(1440, start + duration)]);
          }
          intervals.sort((a, b) => a[0] - b[0]);
          let busy = 0; let end = local.minute;
          for (const [rawStart, stop] of intervals) {
            const start = Math.max(rawStart, local.minute);
            const nextStart = Math.max(start, end);
            if (stop > nextStart) busy += stop - nextStart;
            end = Math.max(end, stop);
          }
          schedule = { sharing, availability: `${Math.max(0, 1440 - local.minute - busy)} minutes free for the rest of today` };
        } else {
          const minute = (value: unknown) => typeof value === 'string' && /^\d{2}:\d{2}/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null;
          const timed = [
            ...routines.filter((row) => row.kind === 'class' && typeof row.label === 'string').map((row) => ({ label: row.label?.trim() ?? '', start: minute(row.start_time), end: minute(row.end_time) })),
            ...tasks.filter((row) => row.status !== 'done' && typeof row.title === 'string').map((row) => { const start = minute(row.scheduled_time); const duration = Number(row.duration_minutes); return { label: row.title?.trim() ?? '', start, end: start === null || !Number.isFinite(duration) ? null : start + duration }; }),
          ].filter((row) => row.label && row.start !== null && row.end !== null).sort((a, b) => a.start! - b.start!);
          const clock = (value: number | null) => value === null ? '' : `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
          const current = timed.find((row) => row.start! <= local.minute && row.end! > local.minute);
          const next = timed.find((row) => row.start! >= local.minute && row !== current);
          const itemNames = timed.filter((row) => row.end! > local.minute).slice(0, 8).map((row) => `${row.label} ${clock(row.start)}–${clock(row.end)}`);
          schedule = { sharing, nowNext: [current ? `Now: ${current.label} until ${clock(current.end)}` : null, next ? `Next: ${next.label} at ${clock(next.start)}` : null].filter(Boolean).join('. '), items: itemNames };
        }
      }
      const recentMessages = (history ?? []).reverse().map((row) => ({ speaker: row.direction === 'inbound' ? 'contact' as const : 'assistant' as const, text: String(row.body ?? '').slice(0, 800) }));
      const summaryIsCurrent = Boolean(contact.summary_expires_at && Date.parse(contact.summary_expires_at) > Date.now());
      return { user_id: number.user_id, persona: { name: typeof number.persona?.name === 'string' ? number.persona.name : null, tone: typeof number.persona?.tone === 'string' ? number.persona.tone : null }, language: contact.language, contactName: contact.name, runningSummary: summaryIsCurrent ? contact.running_summary : null, recentMessages, matchingFaqs, schedule };
    },
    async resolveAccessToken(number) { return decryptIntegrationSecret(number.encrypted_business_token); },
    async saveDraft({ number, contact, event, candidate, reason }) {
      const { error } = await db.from('wa_messages').insert({ user_id: number.user_id, wa_number_id: number.id, wa_contact_id: contact.id, wamid: `draft:${event.messageId}`, direction: 'outbound', origin: 'ascend_ai', message_type: 'text', body: candidate.reply, status: 'draft', occurred_at: new Date().toISOString(), ai_confidence: candidate.confidence, ai_intent: candidate.intent, needs_approval: true });
      if (error && error.code !== '23505') throw new Error('WhatsApp draft could not be saved.');
      const recipient = (await loadRecipientMap(db, [number.user_id])).get(number.user_id);
      if (recipient) await dispatchNotification(db, { recipient, type: 'integration_issue', title: 'WhatsApp reply needs your review', body: 'A message is waiting for your approval.', url: '/whatsapp', data: { whatsapp_contact_id: contact.id, whatsapp_message_id: `draft:${event.messageId}`, reason } });
    },
    async recordOutbound({ number, contact, messageId, text: body, candidate }) {
      const { error } = await db.from('wa_messages').insert({ user_id: number.user_id, wa_number_id: number.id, wa_contact_id: contact.id, wamid: messageId, direction: 'outbound', origin: 'ascend_ai', message_type: 'text', body, status: 'sent', occurred_at: new Date().toISOString(), ai_confidence: candidate.confidence, ai_intent: candidate.intent, needs_approval: false });
      if (error && error.code !== '23505') throw new Error('WhatsApp sent message could not be saved.');
    },
  };
}

async function prepareMedia(db: SupabaseClient, event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>, number: WhatsAppNumberRecord, trustedForNotices = false): Promise<Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>> {
  if (!event.mediaId || !MIME_ALLOWLIST[event.messageType]) return event;
  try {
    const media = await downloadWhatsAppMedia({ accessToken: decryptIntegrationSecret(number.encrypted_business_token), phoneNumberId: number.phone_number_id, mediaId: event.mediaId, maxBytes: event.messageType === 'audio' ? 20_000_000 : 10_000_000 });
    const mime = media.mimeType.split(';')[0].trim().toLowerCase();
    if (!MIME_ALLOWLIST[event.messageType].has(mime)) return event;
    const ext = safeExtension(mime);
    if (!ext) return event;
    const objectPath = `${number.user_id}/${number.id}/${event.messageId.replace(/[^A-Za-z0-9._-]/g, '_')}.${ext}`;
    const { error } = await db.storage.from('whatsapp-media').upload(objectPath, media.bytes, { contentType: mime, upsert: false });
    if (!error) {
      const portMap = MEDIA_PATHS.get(db);
      portMap?.set(event.messageId, objectPath);
    }
    let transcript: string | null = null;
    if (event.messageType === 'audio' && mime.startsWith('audio/')) {
      try { transcript = (await transcribeVoice({ data: media.bytes, mediaType: mime }, { userId: number.user_id, language: 'en' })).text.slice(0, 4_000) || null; } catch { transcript = null; }
    }
    if ((event.messageType === 'document' || event.messageType === 'image') && !error) {
      const circularPath = `${number.user_id}/whatsapp/${event.messageId.replace(/[^A-Za-z0-9._-]/g, '_')}.${ext}`;
      const { BUCKET: circularsBucket, createCircular } = await import('@/lib/circulars/server');
      const { autoPlan } = await import('@/lib/autoplan/run');
      const copied = await db.storage.from(circularsBucket).upload(circularPath, media.bytes, { contentType: mime, upsert: false });
      if (!copied.error) {
        const circular = await createCircular(db as never, number.user_id, { paths: [circularPath], text: event.text ?? null, source: 'whatsapp', origin: { message_id: event.messageId } });
        if (circular.status === 'ready') await autoPlan(db, number.user_id, circular.id, { trusted: trustedForNotices, via: 'WhatsApp' });
      }
    }
    return { ...event, ...(transcript ? { transcript } : {}) };
  } catch {
    return event;
  }
}

// WeakMap keeps media paths request-local and avoids adding fields to shared core contracts.
const MEDIA_PATHS = new WeakMap<SupabaseClient, Map<string, string>>();

export function createWhatsAppApplicationProcessor(db: SupabaseClient): WhatsAppWebhookProcessor {
  const mediaPaths = new Map<string, string>();
  const ports = makePorts(db, mediaPaths);
  MEDIA_PATHS.set(db, mediaPaths);
  const humanNotifications = new Set<string>();
  return async (webhookEvent) => {
    if (webhookEvent.field === 'account_update') {
      if (!isExplicitAccountDisconnect(webhookEvent.value) || !webhookEvent.entry_id || !/^[A-Za-z0-9_-]{1,255}$/.test(webhookEvent.entry_id)) return;
      const { error } = await db.from('wa_numbers').update({ status: 'disconnected' }).eq('waba_id', webhookEvent.entry_id).neq('status', 'disconnected');
      if (error) throw new Error('WhatsApp account state could not be updated.');
      return;
    }
    if (webhookEvent.field === 'history') {
      await ingestDirectHistory(db, webhookEvent);
      return;
    }
    const normalized = normalizeWhatsAppApplicationEvents(webhookEvent);
    if (webhookEvent.field === 'smb_app_state_sync') {
      for (const event of normalized) if (event.kind === 'contact') await routeWhatsAppInbound(event, ports);
      return;
    }
    try {
      await processWhatsAppApplicationEvents(
        normalized,
        ports,
        async (event) => {
          const number = await ports.loadNumber(event.phoneNumberId);
          if (!number) return event;
          const contact = await ports.loadContact(number, event.from);
          return prepareMedia(db, event, number, contact?.trusted_for_notices === true);
        },
        async (event, action, phase) => {
          const number = await ports.loadNumber(event.phoneNumberId);
          if (!number) return;
          if (phase === 'before') {
            const contact = await ports.loadContact(number, event.from);
            if (action === 'human_request' && contact?.opted_out) return;
            const takeoverMinutes = Math.min(24 * 60, Math.max(15, number.human_takeover_minutes || 120));
            const { error } = await db.from('wa_contacts').upsert({
              user_id: number.user_id,
              wa_number_id: number.id,
              wa_id: event.from,
              ...(action === 'opt_out'
                ? { opted_out: true, auto_reply: false, mode: 'paused', human_until: null }
                : { mode: 'human', human_until: new Date(Date.now() + takeoverMinutes * 60_000).toISOString() }),
            }, { onConflict: 'wa_number_id,wa_id' });
            if (error) throw new Error('WhatsApp contact control could not be saved.');
            if (action === 'human_request') humanNotifications.add(event.messageId);
            return;
          }
          if (!humanNotifications.delete(event.messageId)) return;
          const contact = await ports.loadContact(number, event.from);
          if (!contact || contact.opted_out) return;
          const recipient = (await loadRecipientMap(db, [number.user_id])).get(number.user_id);
          if (recipient) await dispatchNotification(db, {
            recipient,
            type: 'integration_issue',
            title: 'WhatsApp request needs you',
            body: 'A contact asked to speak with a person.',
            url: '/whatsapp',
            data: { whatsapp_contact_id: contact.id },
          });
        },
        async (event) => {
          const number = await ports.loadNumber(event.phoneNumberId);
          if (!number) return false;
          const { data, error } = await db.from('wa_messages').select('id').eq('wa_number_id', number.id).eq('wamid', event.messageId).maybeSingle();
          if (error) throw new Error('WhatsApp message dedupe lookup failed.');
          return Boolean(data);
        },
      );
    } finally {
      for (const event of normalized) if (event.kind === 'inbound') mediaPaths.delete(event.messageId);
    }
  };
}

/** Event loop seam keeps event order and failure behavior deterministic in tests. */
export async function processWhatsAppApplicationEvents(
  events: NormalizedWhatsAppEvent[],
  ports: WhatsAppInboundProcessorPorts,
  prepareInbound?: (event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>) => Promise<Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>>,
  controlInbound?: (event: WhatsAppInboundControl, action: WhatsAppControlAction, phase: 'before' | 'after') => Promise<void>,
  isDuplicateInbound?: (event: WhatsAppInboundControl) => Promise<boolean>,
): Promise<void> {
  for (const event of events) {
    if (event.kind === 'inbound' && prepareInbound) {
      if (await isDuplicateInbound?.(event)) continue;
      let prepared = event;
      try { prepared = await prepareInbound(event); } catch { /* media/transcription failure does not lose the message */ }
      const controlAction: WhatsAppControlAction | null = isClearWhatsAppOptOut(prepared.transcript ?? prepared.text)
        ? 'opt_out'
        : isClearWhatsAppHumanRequest(prepared.transcript ?? prepared.text) ? 'human_request' : null;
      if (controlAction) await controlInbound?.(prepared, controlAction, 'before');
      try {
        await routeWhatsAppInbound(prepared, ports);
      } finally {
        if (controlAction === 'human_request') await controlInbound?.(prepared, controlAction, 'after');
      }
    } else await routeWhatsAppInbound(event, ports);
  }
}

export function createProductionWhatsAppApplicationProcessor(): WhatsAppWebhookProcessor {
  return createWhatsAppApplicationProcessor(createAdminClient());
}
