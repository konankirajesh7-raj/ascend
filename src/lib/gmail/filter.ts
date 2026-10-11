export interface GmailMessageMetadata {
  id: string;
  from: string;
  subject: string;
  snippet: string;
  labelIds: string[];
  internalDate: string;
}

export interface GmailAccountFilter {
  collegeDomains?: string[];
  includePrimary?: boolean;
}

const ALWAYS_EXCLUDED_LABELS = new Set([
  'SPAM',
  'TRASH',
  'CATEGORY_PROMOTIONS',
  'CATEGORY_SOCIAL',
]);

const BUILT_IN_COLLEGE_SUFFIXES = ['ac.in', 'edu.in'];
const MAX_FROM_LENGTH = 2048;
const MAX_LABELS = 100;
const MAX_FILTER_DOMAINS = 50;

function normalizeDomain(value: string): string | null {
  if (value.length > 260) return null;
  let domain = value.trim().toLowerCase();
  if (domain.startsWith('@') || domain.startsWith('.')) domain = domain.slice(1);
  if (domain.endsWith('.')) domain = domain.slice(0, -1);

  if (!domain || domain.length > 253 || !domain.includes('.')) return null;

  const labels = domain.split('.');
  if (
    labels.some(
      (label) =>
        label.length < 1 ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
    )
  ) {
    return null;
  }

  return domain;
}

function senderDomain(from: unknown): string | null {
  if (typeof from !== 'string' || from.length === 0 || from.length > MAX_FROM_LENGTH) {
    return null;
  }

  // Reject control characters rather than letting folded or injected headers
  // influence which address is inspected.
  if (/[\u0000-\u001f\u007f]/.test(from)) return null;

  const angleMatches = [...from.matchAll(/<([^<>]*)>/g)];
  let address: string;
  if (angleMatches.length > 0) {
    if (
      angleMatches.length !== 1 ||
      (from.match(/[<>]/g)?.length ?? 0) !== 2
    ) {
      return null;
    }

    const match = angleMatches[0];
    const displayName = `${from.slice(0, match.index)}${from.slice((match.index ?? 0) + match[0].length)}`;
    if (displayName.includes('@')) return null;
    address = match[1].trim();
  } else {
    address = from.trim();
  }

  const at = address.lastIndexOf('@');
  if (at <= 0 || at !== address.indexOf('@') || at === address.length - 1) return null;

  const localPart = address.slice(0, at);
  if (
    localPart.length > 64 ||
    !/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(localPart) ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..')
  ) {
    return null;
  }

  return normalizeDomain(address.slice(at + 1));
}

function isAtOrBelowDomain(sender: string, allowedDomain: string): boolean {
  return sender === allowedDomain || sender.endsWith(`.${allowedDomain}`);
}

/**
 * Applies the account's local eligibility rules to Gmail metadata only.
 * Message contents are treated strictly as data; this function never executes
 * or interprets instructions found in a message.
 */
export function isEligibleGmailMessage(
  message: GmailMessageMetadata,
  filter: GmailAccountFilter = {},
): boolean {
  if (!message || typeof message !== 'object') return false;
  if (
    !Array.isArray(message.labelIds) ||
    message.labelIds.length > MAX_LABELS ||
    message.labelIds.some((label) => typeof label !== 'string' || label.length > 128)
  ) {
    return false;
  }

  if (message.labelIds.some((label) => ALWAYS_EXCLUDED_LABELS.has(label))) {
    return false;
  }

  const labels = new Set(message.labelIds);
  const includePrimary = filter?.includePrimary !== false;
  if (includePrimary && labels.has('CATEGORY_PERSONAL')) return true;

  const domain = senderDomain(message.from);
  if (!domain) return false;

  if (BUILT_IN_COLLEGE_SUFFIXES.some((suffix) => isAtOrBelowDomain(domain, suffix))) {
    return true;
  }

  const chosenDomains = Array.isArray(filter?.collegeDomains)
    ? filter.collegeDomains.slice(0, MAX_FILTER_DOMAINS)
    : [];

  return chosenDomains.some((chosen) => {
    if (typeof chosen !== 'string') return false;
    const normalized = normalizeDomain(chosen);
    return normalized !== null && isAtOrBelowDomain(domain, normalized);
  });
}
