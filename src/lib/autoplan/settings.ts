/**
 * The student's automation settings, stored in `profiles.automation` (JSONB).
 * Every key is optional there, so readers go through `parseAutomation` and
 * never cast. No server imports: the settings page uses this too.
 */

export type Strictness = 'balanced' | 'strict';

export interface AutomationSettings {
  /** Add notices the planner is sure about without asking first. */
  autoAdd: boolean;
  /** Strict wants more certainty (and settled eligibility) before adding on its own. */
  strictness: Strictness;
  /** At most this many notices are added automatically in 24 hours. */
  dailyCap: number;
  /** Mail senders whose notices may be added automatically: full addresses or "@domain". */
  trustedSenders: string[];
  /** WhatsApp numbers (digits only, with country code) whose notices may be added automatically. */
  trustedContacts: string[];
}

export const DEFAULT_AUTOMATION: AutomationSettings = {
  autoAdd: true,
  strictness: 'balanced',
  dailyCap: 10,
  trustedSenders: [],
  trustedContacts: [],
};

export const MAX_TRUSTED = 50;
export const DAILY_CAP_RANGE = { min: 1, max: 30 } as const;

/** "Exam Cell <Exam@College.AC.in>" → "exam@college.ac.in"; "college.ac.in" → "@college.ac.in". */
export function normaliseSender(value: string): string | null {
  const raw = value.trim().toLowerCase();
  const bracketed = raw.match(/<([^<>\s]+)>/)?.[1] ?? raw;
  const cleaned = bracketed.replace(/^mailto:/, '').replace(/[\s,;]+$/, '');
  if (/^[^@\s]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(cleaned)) return cleaned;
  const domain = cleaned.replace(/^@/, '').replace(/^\*\./, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) return `@${domain}`;
  return null;
}

/** "+91 98765 43210" → "919876543210". Null when it is not a full number. */
export function normaliseContact(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

function cleanList(value: unknown, normalise: (entry: string) => string | null): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string') continue;
    const cleaned = normalise(entry);
    if (cleaned) seen.add(cleaned);
    if (seen.size >= MAX_TRUSTED) break;
  }
  return [...seen];
}

export function parseAutomation(raw: unknown): AutomationSettings {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const cap = typeof value.dailyCap === 'number' && Number.isFinite(value.dailyCap) ? Math.round(value.dailyCap) : DEFAULT_AUTOMATION.dailyCap;
  return {
    autoAdd: typeof value.autoAdd === 'boolean' ? value.autoAdd : DEFAULT_AUTOMATION.autoAdd,
    strictness: value.strictness === 'strict' ? 'strict' : 'balanced',
    dailyCap: Math.min(DAILY_CAP_RANGE.max, Math.max(DAILY_CAP_RANGE.min, cap)),
    trustedSenders: cleanList(value.trustedSenders, normaliseSender),
    trustedContacts: cleanList(value.trustedContacts, normaliseContact),
  };
}

/**
 * Whether mail from `from` may be planned without asking: the exact address is
 * listed, or its domain is (a listed "@college.ac.in" also covers
 * "exam.college.ac.in").
 */
export function isTrustedSender(from: string, settings: Pick<AutomationSettings, 'trustedSenders'>): boolean {
  const address = normaliseSender(from);
  if (!address || address.startsWith('@')) return false;
  const domain = address.slice(address.indexOf('@') + 1);
  return settings.trustedSenders.some((entry) =>
    entry.startsWith('@') ? domain === entry.slice(1) || domain.endsWith(`.${entry.slice(1)}`) : entry === address,
  );
}

export function isTrustedContact(number: string, settings: Pick<AutomationSettings, 'trustedContacts'>): boolean {
  const digits = normaliseContact(number);
  return digits !== null && settings.trustedContacts.includes(digits);
}
