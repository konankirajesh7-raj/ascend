import type {
  WhatsAppPolicyDecision,
  WhatsAppPolicyInput,
  WhatsAppPolicyReason,
  WhatsAppReplyIntent,
} from './types';

export const WHATSAPP_FREE_FORM_WINDOW_MS = 24 * 60 * 60 * 1_000;
export const WHATSAPP_PAIR_INTERVAL_MS = 6_000;
export const WHATSAPP_AUTO_SEND_MONTHLY_LIMIT = 900;
export const WHATSAPP_DEFAULT_CONTACT_DAILY_LIMIT = 20;
export const WHATSAPP_MAX_CONTACT_DAILY_LIMIT = 20;
export const WHATSAPP_AUTO_SEND_MIN_CONFIDENCE = 0.75;

const AUTO_SEND_INTENTS = new Set<WhatsAppReplyIntent>([
  'faq',
  'schedule',
  'availability',
  'greeting',
  'thanks',
]);

const RISK_PATTERNS: ReadonlyArray<readonly [WhatsAppPolicyReason, RegExp]> = [
  [
    'sensitive_content',
    /(?:₹|\b(?:inr|rs\.?|rupees?|money|cash|loan|borrow|lend(?:ing)?|payment|fees?|bank|transfer)\b|\bpay(?:\s+(?:me|you|it|for|back))?\b|\b\d[\d,]*(?:\.\d{1,2})?\s*(?:rs\.?|inr|rupees?)\b|డబ్బు|రూపాయ|పైస|పేమెంట్|లోన్|బ్యాంక్|पैसे|रुपये|रुपए|ऋण|कर्ज|भुगतान|बैंक)/iu,
  ],
  [
    'sensitive_content',
    /(?:\botp\b|\bone[- ]time (?:password|code|pin)\b|\bverification code\b|\bpass(?:word|code)\b|\bpin\s*(?:number|code)?\b|\bcredentials?\b|\blogin code\b|ఓటీపీ|పాస్‌వర్డ్|పాస్వర్డ్|పిన్ కోడ్|వెరిఫికేషన్ కోడ్|ओटीपी|पासवर्ड|पिन कोड|सत्यापन कोड)/iu,
  ],
  [
    'sensitive_content',
    /(?:\b(?:health|medical|medicine|medication|diagnos(?:is|e)|symptom|doctor|hospital|fever|pain|injur(?:y|ed)|dose|prescription)\b|ఆరోగ్యం|వైద్యం|మందు|డాక్టర్|ఆసుపత్రి|జ్వరం|నొప్పి|स्वास्थ्य|दवा|डॉक्टर|अस्पताल|बुखार|दर्द|इलाज)/iu,
  ],
  [
    'sensitive_content',
    /(?:\b(?:emergency|urgent|ambulance|police|danger|help me now|suicid(?:e|al)|self[- ]harm|accident|threat)\b|అత్యవసర|సహాయం కావాలి|ప్రమాదం|ఆత్మహత్య|ఎమర్జెన్సీ|आपातकाल|एम्बुलेंस|मदद करो|खतरा|आत्महत्या|दुर्घटना)/iu,
  ],
  [
    'sensitive_content',
    /(?:\b(?:promise|guarantee|commit(?:ment)?|vouch for)\b|\b(?:let'?s|shall we) meet\b|\bmeet(?:ing)?\b|\bappointment\b|\bmeet ?up\b|కలుద్దాం|సమావేశం|భేటీ|मिलते हैं|मुलाकात|बैठक)/iu,
  ],
];

const GENERATED_COMMITMENT_PATTERN =
  /(?:\b(?:i|we|i'll|we'll|i\s+will|we\s+will)\s+(?:definitely\s+)?(?:do|send|pay|lend|borrow|meet|come|call|attend|arrange|book|confirm|promise|make sure|take care)\b|\b(?:i|we)\s+can\s+(?:meet|come|call|attend|arrange|book|confirm)\b|\b(?:i|we)\s+promise\b|\bi guarantee\b)/iu;

/** Returns the first deterministic high-risk signal; model intent never overrides this scan. */
export function detectWhatsAppSensitiveContent(inboundText: string, replyText = ''): boolean {
  const combined = `${inboundText}\n${replyText}`;
  return RISK_PATTERNS.some(([, pattern]) => pattern.test(combined)) || GENERATED_COMMITMENT_PATTERN.test(replyText);
}

function isValidPhoneRecipient(recipient: string): boolean {
  // WhatsApp group IDs and opaque non-phone identifiers are intentionally not sendable here.
  return /^\+?[1-9]\d{6,14}$/.test(recipient);
}

function dateMs(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function dailyLimit(requested?: number): number {
  if (!Number.isSafeInteger(requested) || (requested ?? 0) < 1) {
    return WHATSAPP_DEFAULT_CONTACT_DAILY_LIMIT;
  }
  return Math.min(requested!, WHATSAPP_MAX_CONTACT_DAILY_LIMIT);
}

function draft(reason: WhatsAppPolicyReason): WhatsAppPolicyDecision {
  return { action: 'draft', reason };
}

function ignore(reason: WhatsAppPolicyReason): WhatsAppPolicyDecision {
  return { action: 'ignore', reason };
}

/** Pure, fail-closed decision for an AI free-form reply. Templates are never a possible outcome. */
export function decideWhatsAppReply(input: WhatsAppPolicyInput): WhatsAppPolicyDecision {
  if (!input.chosen) return ignore('not_selected');
  if (!input.optedIn) return ignore('not_opted_in');
  if (input.optedOut) return ignore('opted_out');
  if (!input.isOneToOne || !isValidPhoneRecipient(input.recipient)) return ignore('not_one_to_one');
  if (input.mode !== 'ai') return ignore('mode_not_ai');
  if (input.humanTakeoverActive) return ignore('human_takeover');

  const reply = input.candidate.reply.trim();
  if (!reply) return draft('empty_reply');
  if (!AUTO_SEND_INTENTS.has(input.candidate.intent)) return draft('unsafe_intent');
  if (detectWhatsAppSensitiveContent(input.inboundText, reply)) return draft('sensitive_content');
  if (
    !Number.isFinite(input.candidate.confidence) ||
    input.candidate.confidence < WHATSAPP_AUTO_SEND_MIN_CONFIDENCE
  ) {
    return draft('low_confidence');
  }

  const now = input.now.getTime();
  const lastInbound = dateMs(input.lastInboundAt);
  if (!Number.isFinite(now) || lastInbound === null || lastInbound > now || now - lastInbound >= WHATSAPP_FREE_FORM_WINDOW_MS) {
    return draft('outside_24h_window');
  }

  const lastOutbound = dateMs(input.lastApiOutboundAt);
  if (lastOutbound !== null && now - lastOutbound < WHATSAPP_PAIR_INTERVAL_MS) {
    return draft('pair_cooldown');
  }

  if (
    !Number.isSafeInteger(input.contactApiMessagesToday) ||
    input.contactApiMessagesToday < 0 ||
    input.contactApiMessagesToday >= dailyLimit(input.perContactDailyCap)
  ) {
    return draft('daily_contact_cap');
  }
  if (!Number.isSafeInteger(input.monthlyApiMessages) || input.monthlyApiMessages < 0 || input.monthlyApiMessages >= WHATSAPP_AUTO_SEND_MONTHLY_LIMIT) {
    return draft('monthly_free_tier_cap');
  }
  if (input.globalKillSwitch) return draft('global_kill_switch');

  return { action: 'send', reason: null };
}
