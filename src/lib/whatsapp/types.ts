/** Database-shaped contracts used by the WhatsApp core without coupling it to Supabase. */

export type WhatsAppMode = 'ai' | 'human' | 'paused';
export type WhatsAppLanguage = 'en' | 'te' | 'hi';
export type WhatsAppReplyIntent =
  | 'faq'
  | 'schedule'
  | 'availability'
  | 'greeting'
  | 'thanks'
  | 'money'
  | 'otp'
  | 'password'
  | 'health'
  | 'emergency'
  | 'promise'
  | 'meeting'
  | 'unknown';

export interface WhatsAppPersona {
  name?: string;
  tone?: string;
  [key: string]: unknown;
}

/** wa_numbers row. Keep credentials server-side; never pass this row to a client or agent. */
export interface WhatsAppNumberRecord {
  id: string;
  user_id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone_number: string;
  encrypted_business_token: string;
  status: 'pending' | 'connected' | 'disconnected' | 'error';
  api_messages_sent_month: number;
  api_messages_month_start: string;
  default_mode: WhatsAppMode;
  persona: WhatsAppPersona;
  share_free_busy: boolean;
  share_class_task_names: boolean;
  human_takeover_minutes: number;
  assistant_signature: string;
}

/** wa_contacts row. auto_reply is the user's explicit selected/opt-in switch; opted_out is a hard stop. */
export interface WhatsAppContactRecord {
  id: string;
  user_id: string;
  wa_number_id: string;
  wa_id: string;
  name: string | null;
  auto_reply: boolean;
  mode: WhatsAppMode;
  human_until: string | null;
  language: WhatsAppLanguage | null;
  opted_out: boolean;
  last_inbound_at: string | null;
  running_summary: string | null;
  summary_expires_at: string | null;
  trusted_for_notices: boolean;
}

export type WhatsAppMessageDirection = 'inbound' | 'outbound';
export type WhatsAppMessageOrigin = 'contact' | 'your_phone' | 'ascend_ai' | 'ascend_manual';
export type WhatsAppMessageStatus = 'draft' | 'queued' | 'received' | 'sent' | 'delivered' | 'read' | 'failed';
export type WhatsAppMessageType =
  | 'text'
  | 'image'
  | 'document'
  | 'audio'
  | 'video'
  | 'sticker'
  | 'location'
  | 'interactive'
  | 'contacts'
  | 'reaction'
  | 'unknown';

/** wa_messages row. Names and enum values deliberately mirror E1. */
export interface WhatsAppMessageRecord {
  id: string;
  user_id: string;
  wa_number_id: string;
  wa_contact_id: string;
  wamid: string;
  direction: WhatsAppMessageDirection;
  origin: WhatsAppMessageOrigin;
  message_type: WhatsAppMessageType;
  body: string | null;
  media_path: string | null;
  status: WhatsAppMessageStatus;
  occurred_at: string;
  ai_model: string | null;
  ai_confidence: number | null;
  ai_intent: string | null;
  needs_approval: boolean;
  expires_at: string;
}

/** Normalized events are safe to pass from webhook parsing or cron replay into the router. */
export type NormalizedWhatsAppEvent =
  | {
      kind: 'inbound';
      phoneNumberId: string;
      messageId: string;
      from: string;
      occurredAt: string;
      messageType: WhatsAppMessageType;
      text?: string | null;
      /** Optional speech-to-text transcript; messageType remains `audio` for persistence. */
      transcript?: string | null;
      mediaId?: string | null;
    }
  | {
      kind: 'status';
      phoneNumberId: string;
      messageId: string;
      status: Exclude<WhatsAppMessageStatus, 'received'>;
      occurredAt: string;
      errorCode?: number | null;
    }
  | {
      kind: 'echo';
      phoneNumberId: string;
      messageId: string;
      contactWaId: string;
      occurredAt: string;
      messageType: WhatsAppMessageType;
      text?: string | null;
    }
  | {
      kind: 'contact';
      phoneNumberId: string;
      waId: string;
      displayName?: string | null;
    };

export interface WhatsAppFaqEntry {
  question: string;
  answer: string;
}

export interface WhatsAppHistoryMessage {
  speaker: 'contact' | 'assistant';
  text: string;
}

/** Only explicitly permitted, already-redacted schedule fields belong here. */
export interface WhatsAppScheduleContext {
  sharing: 'none' | 'free_busy' | 'class_and_task_names';
  availability?: string | null;
  nowNext?: string | null;
  items?: string[];
}

/** Least-privilege context supplied by a repository adapter; no marks, fees, documents, or other chats. */
export interface WhatsAppAgentContext {
  user_id: string;
  persona?: { name?: string | null; tone?: string | null };
  language?: WhatsAppLanguage | null;
  contactName?: string | null;
  runningSummary?: string | null;
  recentMessages: WhatsAppHistoryMessage[];
  matchingFaqs: WhatsAppFaqEntry[];
  schedule: WhatsAppScheduleContext;
}

/** Latest counters/timestamps needed for a fail-closed decision; loaded at send time. */
export interface WhatsAppSafetySnapshot {
  global_kill_switch: boolean;
  contact_api_messages_today: number;
  last_api_outbound_at: string | null;
}

export interface WhatsAppReplyCandidate {
  reply: string;
  language: WhatsAppLanguage;
  confidence: number;
  intent: WhatsAppReplyIntent;
}

export interface WhatsAppPolicyInput {
  now: Date;
  recipient: string;
  isOneToOne: boolean;
  chosen: boolean;
  optedIn: boolean;
  optedOut: boolean;
  mode: WhatsAppMode;
  humanTakeoverActive: boolean;
  lastInboundAt: string | null;
  lastApiOutboundAt: string | null;
  contactApiMessagesToday: number;
  monthlyApiMessages: number;
  perContactDailyCap?: number;
  globalKillSwitch: boolean;
  inboundText: string;
  candidate: WhatsAppReplyCandidate;
}

export type WhatsAppPolicyReason =
  | 'not_selected'
  | 'not_opted_in'
  | 'opted_out'
  | 'not_one_to_one'
  | 'mode_not_ai'
  | 'human_takeover'
  | 'empty_reply'
  | 'unsafe_intent'
  | 'sensitive_content'
  | 'low_confidence'
  | 'outside_24h_window'
  | 'pair_cooldown'
  | 'daily_contact_cap'
  | 'monthly_free_tier_cap'
  | 'global_kill_switch';

export type WhatsAppPolicyDecision =
  | { action: 'send'; reason: null }
  | { action: 'draft'; reason: WhatsAppPolicyReason }
  | { action: 'ignore'; reason: WhatsAppPolicyReason };
