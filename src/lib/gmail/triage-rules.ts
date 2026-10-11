import type { GmailMessageMetadata } from './filter';

const MAX_TRIAGE_FIELD_LENGTH = 5000;

function senderDomain(from: string): string | null {
  const value = boundedText(from);
  const matches = [...value.matchAll(/<([^<>\s]+@[^<>\s]+)>/g)];
  const address = matches.length === 1
    ? matches[0][1]
    : matches.length === 0 && /^[^\s<>]+@[^\s<>]+$/.test(value.trim())
      ? value.trim()
      : '';
  const at = address.lastIndexOf('@');
  if (at <= 0 || at === address.length - 1) return null;
  const domain = address.slice(at + 1).toLowerCase();
  return /^[a-z0-9.-]+$/.test(domain) && !domain.includes('..') ? domain : null;
}

/** Full message content is considered only for college-related candidates. */
export function hasAcademicContext(
  message: GmailMessageMetadata,
  allowedDomains: readonly string[] = [],
): boolean {
  const text = `${boundedText(message.subject)}\n${boundedText(message.snippet)}`;
  if (COLLEGE_CUE.test(text)) return true;

  const domain = senderDomain(message.from);
  if (!domain) return false;
  return ['ac.in', 'edu.in', ...allowedDomains].some((candidate) => {
    const normalized = candidate.trim().toLowerCase().replace(/^@/, '').replace(/^\*\./, '');
    return Boolean(normalized) && (domain === normalized || domain.endsWith(`.${normalized}`));
  });
}

const DEADLINE_CUE =
  /\b(?:deadline|due\s+date|due\s+by|last\s+date|last\s+day(?:\s+to)?|closing\s+date|payment\s+due|fee\s+due|no\s+later\s+than|submit\s+by|apply\s+by|register\s+by)\b/i;

const ACTION_CUE =
  /\b(?:action\s+(?:required|needed)|please\s+(?:submit|apply|register|complete|fill\s+(?:out|in)|upload|pay|respond|confirm)|(?:submit|apply|register|complete|fill\s+(?:out|in)|upload|pay|respond|confirm\s+attendance)\s+(?:the\s+)?(?:form|application|registration|documents?|fee|payment|details|attendance|exam(?:ination)?\s+form))\b/i;

const COLLEGE_CUE =
  /\b(?:college|university|campus|academic|student|students|department|registrar|examination|exam|semester|timetable|time\s*table|academic\s+calendar|scholarship|internship|placement|admission|hostel|tuition|faculty|circular|notice)\b/i;

const NOTICE_CUE =
  /\b(?:circular|notice|notification|exam(?:ination)?\s+(?:schedule|timetable|results?)|semester\s+(?:dates?|schedule)|academic\s+calendar|scholarship|internship|placement|admission|hostel|fee\s+(?:notice|schedule))\b/i;

const PROMOTION_OR_NEWSLETTER_CUE =
  /\b(?:unsubscribe|view\s+in\s+browser|newsletter|weekly\s+digest|marketing\s+email|promotional|special\s+offer|limited\s+time\s+offer|discount|coupon|sale|sponsored|new\s+collection|black\s+friday)\b/i;

function boundedText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .slice(0, MAX_TRIAGE_FIELD_LENGTH)
    .replace(/[\u0000-\u001f\u007f]/g, ' ');
}

/**
 * Small deterministic triage rules for untrusted email metadata. No message
 * text is treated as an instruction, and no network or AI service is called.
 */
export function localTriage(
  message: GmailMessageMetadata,
): 'actionable' | 'likely_relevant' | 'irrelevant' {
  if (!message || typeof message !== 'object') return 'irrelevant';

  const subject = boundedText(message.subject);
  const snippet = boundedText(message.snippet);
  const text = `${subject}\n${snippet}`;
  if (!text.trim()) return 'irrelevant';

  const hasDeadline = DEADLINE_CUE.test(text);
  const hasAction = ACTION_CUE.test(text);
  const hasCollegeContext = COLLEGE_CUE.test(text);
  const hasAcademicAction = hasCollegeContext && (hasDeadline || hasAction);

  // Marketing/newsletter boilerplate is noise unless it also contains a clear
  // college-related deadline or request that a student may need to act on.
  if (PROMOTION_OR_NEWSLETTER_CUE.test(text) && !hasAcademicAction) {
    return 'irrelevant';
  }

  if (hasDeadline || hasAction) return 'actionable';
  if (hasCollegeContext || NOTICE_CUE.test(text)) return 'likely_relevant';
  return 'irrelevant';
}
