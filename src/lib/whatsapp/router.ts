import 'server-only';

import { generateWhatsAppReply, toWhatsAppReplyCandidate, type WhatsAppAgentReply } from './agent';
import { decideWhatsAppReply } from './policy';
import { sendWhatsAppText, type WhatsAppTextSendResult } from './send';
import type {
  NormalizedWhatsAppEvent,
  WhatsAppAgentContext,
  WhatsAppContactRecord,
  WhatsAppNumberRecord,
  WhatsAppPolicyInput,
  WhatsAppPolicyReason,
  WhatsAppReplyCandidate,
  WhatsAppSafetySnapshot,
} from './types';

export const DEFAULT_WHATSAPP_HUMAN_TAKEOVER_MS = 2 * 60 * 60 * 1_000;
const MIN_TAKEOVER_MS = 60_000;
const MAX_TAKEOVER_MS = 24 * 60 * 60 * 1_000;

export type WhatsAppDraftReason = WhatsAppPolicyReason | 'agent_unavailable' | 'send_failed';

export type WhatsAppRouteResult =
  | { kind: 'status_updated' }
  | { kind: 'contact_synced' }
  | { kind: 'phone_echo_recorded'; humanUntil: string }
  | { kind: 'duplicate' }
  | { kind: 'stored_only'; reason: 'unknown_number' | 'number_not_connected' | 'unknown_contact' | 'not_selected' | 'not_opted_in' | 'opted_out' | 'mode_not_ai' | 'unsupported_message_type' }
  | { kind: 'draft_created'; reason: WhatsAppDraftReason; candidate: WhatsAppReplyCandidate }
  | { kind: 'agent_unavailable' }
  | { kind: 'sent'; messageId: string; candidate: WhatsAppReplyCandidate }
  | { kind: 'send_failed_draft'; candidate: WhatsAppReplyCandidate };

export interface WhatsAppInboundProcessorPorts {
  /** Must atomically insert/claim the unique wamid; false means it was already processed. */
  recordInbound(event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>): Promise<boolean>;
  updateStatus(event: Extract<NormalizedWhatsAppEvent, { kind: 'status' }>): Promise<void>;
  syncContact(event: Extract<NormalizedWhatsAppEvent, { kind: 'contact' }>): Promise<void>;
  recordPhoneEcho(
    event: Extract<NormalizedWhatsAppEvent, { kind: 'echo' }>,
    humanUntil: string,
  ): Promise<void>;
  loadNumber(phoneNumberId: string): Promise<WhatsAppNumberRecord | null>;
  loadContact(number: WhatsAppNumberRecord, waId: string): Promise<WhatsAppContactRecord | null>;
  /** Read current counters and the latest API outbound time immediately before policy evaluation. */
  loadSafetySnapshot(
    number: WhatsAppNumberRecord,
    contact: WhatsAppContactRecord,
    now: Date,
  ): Promise<WhatsAppSafetySnapshot>;
  /** Atomically reserves/increments the automatic-send slot and pair cooldown; recordOutbound must not increment it again. */
  reserveApiMessage(
    number: WhatsAppNumberRecord,
    contact: WhatsAppContactRecord,
    now: Date,
  ): Promise<'reserved' | 'pair_cooldown' | 'daily_contact_cap' | 'monthly_free_tier_cap'>;
  /** Best-effort read receipt/typing indicator for a selected contact in AI mode. */
  markReadAndTyping?(number: WhatsAppNumberRecord, messageId: string): Promise<void>;
  loadAgentContext(
    number: WhatsAppNumberRecord,
    contact: WhatsAppContactRecord,
    event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>,
  ): Promise<WhatsAppAgentContext>;
  resolveAccessToken(number: WhatsAppNumberRecord): Promise<string>;
  saveDraft(input: {
    number: WhatsAppNumberRecord;
    contact: WhatsAppContactRecord;
    event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>;
    candidate: WhatsAppReplyCandidate;
    reason: WhatsAppDraftReason;
  }): Promise<void>;
  recordOutbound(input: {
    number: WhatsAppNumberRecord;
    contact: WhatsAppContactRecord;
    event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>;
    messageId: string;
    text: string;
    candidate: WhatsAppReplyCandidate;
  }): Promise<void>;
  /** An injected sender is useful for local simulation; production defaults to the guarded SDK adapter. */
  sendText?: typeof sendWhatsAppText;
  generateReply?: (input: { message: string; context: WhatsAppAgentContext }) => Promise<WhatsAppAgentReply>;
  now?: () => Date;
}

export function effectiveWhatsAppMode(
  contact: WhatsAppContactRecord,
  number: WhatsAppNumberRecord,
  now: Date,
) {
  const humanUntil = contact.human_until ? Date.parse(contact.human_until) : Number.NaN;
  if (Number.isFinite(humanUntil) && humanUntil > now.getTime()) return 'human' as const;
  if (contact.mode === 'human') {
    // An expired, explicit takeover returns to the number's configured default.
    // A malformed/missing expiry fails safe and leaves the chat with a person.
    if (!contact.human_until || !Number.isFinite(humanUntil)) return 'human' as const;
    return number.default_mode;
  }
  return contact.mode ?? number.default_mode;
}

function takeoverDuration(number: WhatsAppNumberRecord) {
  const configured = number.human_takeover_minutes;
  if (!Number.isSafeInteger(configured) || configured < MIN_TAKEOVER_MS / 60_000) {
    return DEFAULT_WHATSAPP_HUMAN_TAKEOVER_MS;
  }
  return Math.min(configured, MAX_TAKEOVER_MS / 60_000) * 60_000;
}

function signedCandidate(candidate: WhatsAppReplyCandidate, number: WhatsAppNumberRecord): WhatsAppReplyCandidate {
  const signature = number.assistant_signature.trim() || '— assistant';
  const reply = candidate.reply.trim();
  if (!reply || reply.endsWith(signature)) return { ...candidate, reply };
  return { ...candidate, reply: `${reply}\n${signature}`.slice(0, 4_096) };
}

function neutralFallbackCandidate(
  contact: WhatsAppContactRecord,
  number: WhatsAppNumberRecord,
): WhatsAppReplyCandidate {
  return signedCandidate({
    reply: "Thanks for your message. I'll check with the owner and get back to you.",
    language: contact.language ?? 'en',
    confidence: 0,
    intent: 'unknown',
  }, number);
}

function modeOnlyResult(
  contact: WhatsAppContactRecord,
  number: WhatsAppNumberRecord,
  now: Date,
): Extract<WhatsAppRouteResult, { kind: 'stored_only' }>['reason'] | null {
  if (!contact.auto_reply) return 'not_selected';
  if (contact.opted_out) return 'opted_out';
  if (effectiveWhatsAppMode(contact, number, now) !== 'ai') return 'mode_not_ai';
  return null;
}

function monthlyApiMessages(number: WhatsAppNumberRecord, now: Date): number {
  const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10);
  const bucket = number.api_messages_month_start;
  // A malformed/future bucket must never reopen auto-send. A valid older UTC
  // month is the normal rollover case and starts at zero.
  if (!/^\d{4}-\d{2}-01$/.test(bucket) || !Number.isFinite(Date.parse(`${bucket}T00:00:00Z`))) {
    return Number.MAX_SAFE_INTEGER;
  }
  if (bucket > currentMonthStart) return Number.MAX_SAFE_INTEGER;
  if (bucket < currentMonthStart) return 0;
  return number.api_messages_sent_month;
}

function inboundReplyText(event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>): string | null {
  const value = event.messageType === 'audio'
    ? event.transcript ?? event.text
    : event.messageType === 'text'
      ? event.text
      : null;
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, 4_000) : null;
}

function policyInput(
  event: Extract<NormalizedWhatsAppEvent, { kind: 'inbound' }>,
  number: WhatsAppNumberRecord,
  contact: WhatsAppContactRecord,
  snapshot: WhatsAppSafetySnapshot,
  candidate: WhatsAppReplyCandidate,
  inboundText: string,
  now: Date,
): WhatsAppPolicyInput {
  const mode = effectiveWhatsAppMode(contact, number, now);
  const recipient = event.from;
  return {
    now,
    recipient,
    isOneToOne: /^\+?[1-9]\d{6,14}$/.test(recipient) && !recipient.includes('@'),
    chosen: contact.auto_reply,
    // E1 has no separate opted_in column: enabling auto_reply is the explicit
    // per-contact opt-in; opted_out remains an independent hard stop.
    optedIn: contact.auto_reply,
    optedOut: contact.opted_out,
    mode,
    humanTakeoverActive: mode === 'human',
    lastInboundAt: event.occurredAt,
    lastApiOutboundAt: snapshot.last_api_outbound_at,
    contactApiMessagesToday: snapshot.contact_api_messages_today,
    monthlyApiMessages: monthlyApiMessages(number, now),
    globalKillSwitch: snapshot.global_kill_switch,
    inboundText,
    candidate,
  };
}

/**
 * The shared normalized-event processor for webhook delivery and cron replay.
 * All persistence, token decryption and notification work is injected through
 * ports; the function owns event routing, mode selection, AI policy and send gating.
 */
export async function routeWhatsAppInbound(
  event: NormalizedWhatsAppEvent,
  ports: WhatsAppInboundProcessorPorts,
): Promise<WhatsAppRouteResult> {
  const now = ports.now?.() ?? new Date();

  if (event.kind === 'status') {
    await ports.updateStatus(event);
    return { kind: 'status_updated' };
  }
  if (event.kind === 'contact') {
    // A Meta contact sync updates display metadata only; it never opts a person in.
    await ports.syncContact(event);
    return { kind: 'contact_synced' };
  }
  if (event.kind === 'echo') {
    const number = await ports.loadNumber(event.phoneNumberId);
    if (!number) return { kind: 'stored_only', reason: 'unknown_number' };
    const humanUntil = new Date(now.getTime() + takeoverDuration(number)).toISOString();
    await ports.recordPhoneEcho(event, humanUntil);
    return { kind: 'phone_echo_recorded', humanUntil };
  }

  const inserted = await ports.recordInbound(event);
  if (!inserted) return { kind: 'duplicate' };
  const replyText = inboundReplyText(event);
  if (!replyText) {
    return { kind: 'stored_only', reason: 'unsupported_message_type' };
  }

  const number = await ports.loadNumber(event.phoneNumberId);
  if (!number) return { kind: 'stored_only', reason: 'unknown_number' };
  if (number.status !== 'connected') return { kind: 'stored_only', reason: 'number_not_connected' };
  const contact = await ports.loadContact(number, event.from);
  if (!contact) return { kind: 'stored_only', reason: 'not_selected' };
  const modeResult = modeOnlyResult(contact, number, now);
  if (modeResult) return { kind: 'stored_only', reason: modeResult };

  // Read receipts and typing are optional UX signals. Provider failures must
  // never prevent the message from being answered or safely drafted.
  try { await ports.markReadAndTyping?.(number, event.messageId); } catch { /* best effort */ }

  let generated: WhatsAppAgentReply;
  try {
    const context = await ports.loadAgentContext(number, contact, event);
    generated = await (ports.generateReply ?? generateWhatsAppReply)({
      message: replyText,
      context,
    });
  } catch {
    const fallback = neutralFallbackCandidate(contact, number);
    try {
      await ports.saveDraft({ number, contact, event, candidate: fallback, reason: 'agent_unavailable' });
      return { kind: 'draft_created', reason: 'agent_unavailable', candidate: fallback };
    } catch {
      return { kind: 'agent_unavailable' };
    }
  }

  const candidate = signedCandidate(toWhatsAppReplyCandidate(generated), number);
  const snapshot = await ports.loadSafetySnapshot(number, contact, now);
  const input = policyInput(event, number, contact, snapshot, candidate, replyText, now);
  const decision = decideWhatsAppReply(input);

  if (decision.action !== 'send') {
    if (decision.action === 'draft') {
      await ports.saveDraft({ number, contact, event, candidate, reason: decision.reason });
      return { kind: 'draft_created', reason: decision.reason, candidate };
    }
    return { kind: 'stored_only', reason: 'mode_not_ai' };
  }

  let reservation: 'reserved' | 'pair_cooldown' | 'daily_contact_cap' | 'monthly_free_tier_cap';
  try {
    reservation = await ports.reserveApiMessage(number, contact, now);
  } catch {
    const fallback = neutralFallbackCandidate(contact, number);
    await ports.saveDraft({ number, contact, event, candidate: fallback, reason: 'send_failed' });
    return { kind: 'send_failed_draft', candidate: fallback };
  }
  if (reservation !== 'reserved') {
    await ports.saveDraft({ number, contact, event, candidate, reason: reservation });
    return { kind: 'draft_created', reason: reservation, candidate };
  }

  let sent: WhatsAppTextSendResult;
  try {
    sent = await (ports.sendText ?? sendWhatsAppText)(
      {
        accessToken: await ports.resolveAccessToken(number),
        phoneNumberId: number.phone_number_id,
        recipient: event.from,
        text: candidate.reply,
        policy: input,
      },
    );
  } catch {
    await ports.saveDraft({ number, contact, event, candidate, reason: 'send_failed' });
    return { kind: 'send_failed_draft', candidate };
  }

  if (sent.kind === 'not_sent') {
    if (sent.decision.action === 'draft') {
      await ports.saveDraft({ number, contact, event, candidate, reason: sent.decision.reason });
      return { kind: 'draft_created', reason: sent.decision.reason, candidate };
    }
    return { kind: 'stored_only', reason: 'mode_not_ai' };
  }

  await ports.recordOutbound({
    number,
    contact,
    event,
    messageId: sent.messageId,
    text: candidate.reply,
    candidate,
  });
  return { kind: 'sent', messageId: sent.messageId, candidate };
}
