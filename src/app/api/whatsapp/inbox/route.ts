import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedWhatsAppRequest, serverError, validContactWaId } from '../_utils';

const filterSchema = z.enum(['all', 'approval', 'ai', 'human', 'paused', 'unread']);

export async function GET(request: Request) {
  try {
    const auth = await authenticatedWhatsAppRequest('inbox');
    if ('response' in auth) return auth.response;

    const params = new URL(request.url).searchParams;
    const numberId = params.get('numberId');
    const query = (params.get('q') ?? '').trim().slice(0, 100).toLocaleLowerCase();
    const parsedFilter = filterSchema.safeParse(params.get('filter') ?? 'all');
    if (!parsedFilter.success || (numberId && !z.string().uuid().safeParse(numberId).success)) {
      return NextResponse.json({ error: 'Invalid inbox filters.' }, { status: 400 });
    }

    const { data: numbers, error: numbersError } = await auth.supabase
      .from('wa_numbers')
      .select('id, display_phone_number, status, api_messages_sent_month, api_messages_month_start')
      .eq('user_id', auth.user.id)
      .eq('status', 'connected')
      .order('created_at', { ascending: true })
      .limit(10);
    if (numbersError) return serverError();

    const connectedNumbers = numbers ?? [];
    if (!connectedNumbers.length) {
      return NextResponse.json({ numbers: [], conversations: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const numberIds = connectedNumbers.map((number) => number.id);
    if (numberId && !numberIds.includes(numberId)) {
      return NextResponse.json({ error: 'That WhatsApp number is not connected to this account.' }, { status: 404 });
    }
    const scopedNumberIds = numberId ? [numberId] : numberIds;

    const { data: contacts, error: contactsError } = await auth.supabase
      .from('wa_contacts')
      .select('id, wa_number_id, wa_id, name, auto_reply, mode, human_until, language, opted_out, last_inbound_at, trusted_for_notices, updated_at')
      .eq('user_id', auth.user.id)
      .in('wa_number_id', scopedNumberIds)
      .order('last_inbound_at', { ascending: false, nullsFirst: false })
      .limit(500);
    if (contactsError) return serverError();

    const directContacts = (contacts ?? []).filter((contact) => validContactWaId(contact.wa_id));
    if (!directContacts.length) {
      return NextResponse.json({ numbers: connectedNumbers, conversations: [] }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { data: messages, error: messagesError } = await auth.supabase
      .from('wa_messages')
      .select('id, wa_number_id, wa_contact_id, direction, origin, message_type, body, media_path, status, status_error_code, status_error, occurred_at, ai_model, ai_confidence, ai_intent, needs_approval')
      .eq('user_id', auth.user.id)
      .in('wa_number_id', scopedNumberIds)
      .gte('occurred_at', cutoff)
      .gt('expires_at', new Date().toISOString())
      .order('occurred_at', { ascending: false })
      .limit(2000);
    if (messagesError) return serverError();

    const latest = new Map<string, (typeof messages extends (infer T)[] | null ? T : never)>();
    const awaitingApproval = new Set<string>();
    const inboundAt = new Map<string, number>();
    const outboundAt = new Map<string, number>();
    for (const message of messages ?? []) {
      if (!latest.has(message.wa_contact_id)) latest.set(message.wa_contact_id, message);
      if (message.direction === 'outbound' && message.needs_approval) awaitingApproval.add(message.wa_contact_id);
      const at = Date.parse(message.occurred_at);
      const target = message.direction === 'inbound' ? inboundAt : outboundAt;
      if (Number.isFinite(at) && at > (target.get(message.wa_contact_id) ?? 0)) target.set(message.wa_contact_id, at);
    }

    const numberById = new Map(connectedNumbers.map((number) => [number.id, number]));
    let conversations = directContacts.filter((contact) => latest.has(contact.id)).map((contact) => {
      const message = latest.get(contact.id) ?? null;
      const inbound = inboundAt.get(contact.id) ?? 0;
      const outbound = outboundAt.get(contact.id) ?? 0;
      return {
        id: contact.id,
        waNumberId: contact.wa_number_id,
        displayNumber: numberById.get(contact.wa_number_id)?.display_phone_number ?? '',
        waId: contact.wa_id,
        name: contact.name,
        autoReply: contact.auto_reply,
        mode: contact.mode,
        humanUntil: contact.human_until,
        language: contact.language,
        optedOut: contact.opted_out,
        lastInboundAt: contact.last_inbound_at,
        trustedForNotices: contact.trusted_for_notices,
        updatedAt: contact.updated_at,
        latestMessage: message,
        needsApproval: awaitingApproval.has(contact.id),
        unread: inbound > outbound,
      };
    }).sort((left, right) => Date.parse(right.latestMessage?.occurred_at ?? '') - Date.parse(left.latestMessage?.occurred_at ?? ''));

    if (parsedFilter.data === 'approval') conversations = conversations.filter((item) => item.needsApproval);
    if (['ai', 'human', 'paused'].includes(parsedFilter.data)) {
      conversations = conversations.filter((item) => item.mode === parsedFilter.data);
    }
    if (parsedFilter.data === 'unread') conversations = conversations.filter((item) => item.unread);
    if (query) {
      const matchingMessageContacts = new Set((messages ?? [])
        .filter((message) => message.body?.toLocaleLowerCase().includes(query))
        .map((message) => message.wa_contact_id));
      conversations = conversations.filter((item) =>
        `${item.name ?? ''} ${item.waId}`.toLocaleLowerCase().includes(query) || matchingMessageContacts.has(item.id),
      );
    }

    return NextResponse.json({ numbers: connectedNumbers, conversations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return serverError();
  }
}
