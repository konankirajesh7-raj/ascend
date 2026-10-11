import { parseClock, parseIsoDate } from '@/lib/ai/actionTypes';
import { toMinutes, fromMinutes } from '@/lib/profile/routine';
import type { AcademicProfile, DocumentKind, RoutineBlockDraft } from '@/types/profile';
import type { CircularExtraction, Priority } from './schema';

/**
 * Everything between "the AI read the notice" and "tasks are in the plan",
 * as pure functions: cleaning the extraction, deciding whether it applies to
 * this student and whether they are eligible, turning it into a checklist,
 * fitting the work into free time, and the reminder ladder.
 */

/* -------------------------------------------------------------------------- */
/* Dates                                                                       */
/* -------------------------------------------------------------------------- */

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function formatDay(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

/* -------------------------------------------------------------------------- */
/* Cleaning the extraction                                                     */
/* -------------------------------------------------------------------------- */

const clip = (value: string | null | undefined, max: number) => {
  const text = value?.trim();
  return text ? text.slice(0, max) : null;
};
/**
 * The first clock time written in a quote ("10:00 AM - 1:00 PM" → 10:00,
 * "4.00 PM" → 16:00). Used when the model left a time empty but the line it
 * quoted states one.
 */
export function timeFromQuote(quote: string): string | null {
  const match = quote.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])|\b(\d{1,2})[:.](\d{2})\b/i);
  if (!match) return null;
  const text = match[4] !== undefined ? `${match[4]}:${match[5]}` : `${match[1]}:${match[2] ?? '00'} ${match[3]}`;
  return parseClock(text);
}

const confidence = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5);
const page = (value: number | null) => (value && value >= 1 && value <= 200 ? Math.round(value) : null);

/**
 * Validates every date and time (a "2026-09-31" becomes null, not a crash
 * later), bounds every string, and drops rows with nothing in them. The model
 * output is never trusted beyond its schema.
 */
export function cleanExtraction(raw: CircularExtraction): CircularExtraction {
  const cite = <T extends { page: number | null; quote: string; confidence: number }>(item: T) => ({
    ...item,
    page: page(item.page),
    quote: clip(item.quote, 300) ?? '',
    confidence: confidence(item.confidence),
  });
  return {
    ...raw,
    title: clip(raw.title, 200) ?? 'College notice',
    issued_on: parseIsoDate(raw.issued_on),
    reference_no: clip(raw.reference_no, 120),
    department: clip(raw.department, 200),
    contact: clip(raw.contact, 300),
    summary: clip(raw.summary, 2000) ?? '',
    summary_te: clip(raw.summary_te, 4000),
    revises: clip(raw.revises, 200),
    audience: {
      ...raw.audience,
      programs: raw.audience.programs.map((v) => v.trim()).filter(Boolean).slice(0, 10),
      branches: raw.audience.branches.map((v) => v.trim()).filter(Boolean).slice(0, 20),
      years: raw.audience.years.filter((v) => Number.isInteger(v) && v >= 1 && v <= 6),
      semesters: raw.audience.semesters.filter((v) => Number.isInteger(v) && v >= 1 && v <= 12),
      sections: raw.audience.sections.map((v) => v.trim()).filter(Boolean).slice(0, 20),
      notes: clip(raw.audience.notes, 500),
    },
    eligibility: {
      ...raw.eligibility,
      criteria: raw.eligibility.criteria.map((v) => v.trim()).filter(Boolean).slice(0, 15),
      min_cgpa: raw.eligibility.min_cgpa != null && raw.eligibility.min_cgpa > 0 && raw.eligibility.min_cgpa <= 10 ? raw.eligibility.min_cgpa : null,
      max_family_income: raw.eligibility.max_family_income != null && raw.eligibility.max_family_income > 0 ? raw.eligibility.max_family_income : null,
    },
    deadlines: raw.deadlines
      .filter((d) => d.label.trim())
      .slice(0, 20)
      .map((d) => cite({ ...d, label: d.label.trim().slice(0, 200), date: parseIsoDate(d.date), time: parseClock(d.time) ?? timeFromQuote(d.quote) })),
    actions: raw.actions
      .filter((a) => a.title.trim())
      .slice(0, 25)
      .map((a) =>
        cite({
          ...a,
          title: a.title.trim().slice(0, 200),
          details: clip(a.details, 1000),
          due_date: parseIsoDate(a.due_date),
          due_time: parseClock(a.due_time),
          minutes: Math.min(480, Math.max(10, Math.round(a.minutes) || 30)),
        }),
      ),
    documents: raw.documents
      .filter((d) => d.name.trim())
      .slice(0, 25)
      .map((d) => cite({ ...d, name: d.name.trim().slice(0, 200), copies: d.copies && d.copies > 0 ? Math.round(d.copies) : null })),
    fees: raw.fees
      .filter((f) => f.label.trim())
      .slice(0, 10)
      .map((f) =>
        cite({
          ...f,
          label: f.label.trim().slice(0, 200),
          amount: f.amount != null && f.amount >= 0 ? Math.round(f.amount * 100) / 100 : null,
          due_date: parseIsoDate(f.due_date),
          payment_mode: clip(f.payment_mode, 200),
          late_fine: clip(f.late_fine, 200),
        }),
      ),
    events: raw.events
      .filter((e) => e.title.trim())
      .slice(0, 10)
      .map((e) =>
        cite({ ...e, title: e.title.trim().slice(0, 200), date: parseIsoDate(e.date), time: parseClock(e.time) ?? timeFromQuote(e.quote), venue: clip(e.venue, 200) }),
      ),
  };
}

/* -------------------------------------------------------------------------- */
/* Does it apply to me? Am I eligible?                                         */
/* -------------------------------------------------------------------------- */

export interface HolidayProposal {
  date: string;
  title: string;
  quote: string;
  page: number | null;
}

const HOLIDAY_EVIDENCE = /\bholiday\b|\bno classes?\b|\bclasses?\s+(?:are\s+)?suspended\b|\bclasses?\s+will\s+not\s+be\s+held\b|\b(?:college|campus|university|institution)\s+(?:(?:will|shall)\s+)?(?:remain|be)\s+closed\b/i;
const MONTH_NAMES = ['jan(?:uary)?', 'feb(?:ruary)?', 'mar(?:ch)?', 'apr(?:il)?', 'may', 'jun(?:e)?', 'jul(?:y)?', 'aug(?:ust)?', 'sep(?:tember)?', 'oct(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?'];

function quoteContainsFullDate(quote: string, date: string) {
  const [year, monthText, dayText] = date.split('-');
  const month = Number(monthText);
  const day = Number(dayText);
  if (!year || !month || !day) return false;
  if (quote.includes(date)) return true;

  const monthPattern = MONTH_NAMES[month - 1];
  const dayPattern = `0?${day}(?:st|nd|rd|th)?`;
  const yearPattern = year.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namedDate = new RegExp(`\\b(?:${dayPattern}[\\s,./-]+${monthPattern}|${monthPattern}[\\s,./-]+${dayPattern})[\\s,./-]+${yearPattern}\\b`, 'i');
  if (namedDate.test(quote)) return true;

  // A numeric day/month order can be ambiguous; accept it only when the day
  // cannot be mistaken for the month in the opposite locale convention.
  if (day > 12) {
    const numericDayFirst = new RegExp(`\\b${String(day).padStart(2, '0')}[./-]${String(month).padStart(2, '0')}[./-]${yearPattern}\\b`);
    if (numericDayFirst.test(quote)) return true;
  }
  return false;
}

/**
 * Return only clearly cited holiday events. An event must have a high-confidence
 * holiday signal and its exact full date must appear in the source quote.
 */
export function holidayProposals(extraction: CircularExtraction): HolidayProposal[] {
  const byDate = new Map<string, HolidayProposal>();
  for (const event of extraction.events) {
    if (!event.date || event.confidence < 0.9 || !/^\d{4}-\d{2}-\d{2}$/.test(event.date)) continue;
    if (!HOLIDAY_EVIDENCE.test(event.quote) || !quoteContainsFullDate(event.quote, event.date)) continue;
    const parsed = new Date(`${event.date}T00:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== event.date) continue;
    if (!byDate.has(event.date)) {
      byDate.set(event.date, {
        date: event.date,
        title: event.title.trim().slice(0, 120) || 'College holiday',
        quote: event.quote.trim(),
        page: event.page,
      });
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const BRANCH_SYNONYMS: Record<string, string> = {
  COMPUTERSCIENCEANDENGINEERING: 'CSE',
  COMPUTERSCIENCE: 'CSE',
  CS: 'CSE',
  ELECTRONICSANDCOMMUNICATIONENGINEERING: 'ECE',
  ELECTRONICSANDCOMMUNICATION: 'ECE',
  EC: 'ECE',
  ELECTRICALANDELECTRONICSENGINEERING: 'EEE',
  EE: 'EEE',
  INFORMATIONTECHNOLOGY: 'IT',
  MECHANICALENGINEERING: 'MECH',
  MECHANICAL: 'MECH',
  ME: 'MECH',
  CIVILENGINEERING: 'CIVIL',
  CIVIL: 'CIVIL',
  CE: 'CIVIL',
  ARTIFICIALINTELLIGENCEANDDATASCIENCE: 'AIDS',
  AIDS: 'AIDS',
  AIDATASCIENCE: 'AIDS',
};

/** "Electronics & Communication Engg." and "ECE" compare equal. */
export function normaliseBranch(value: string): string {
  const letters = value.toUpperCase().replace(/&/g, 'AND').replace(/ENGG\.?/g, 'ENGINEERING').replace(/[^A-Z]/g, '');
  if (BRANCH_SYNONYMS[letters]) return BRANCH_SYNONYMS[letters];
  // "CSE (AI & ML)" → CSEAIANDML; keep the leading known code if there is one.
  for (const code of ['CSE', 'ECE', 'EEE', 'IT', 'MECH', 'CIVIL', 'AIDS']) {
    if (letters.startsWith(code)) return code;
  }
  return letters;
}

const normaliseProgram = (value: string) => value.toUpperCase().replace(/[^A-Z]/g, '');

export type AppliesVerdict = 'yes' | 'no' | 'unclear';

export function appliesToMe(
  audience: CircularExtraction['audience'],
  profile: Pick<AcademicProfile, 'program' | 'branch' | 'year_of_study' | 'semester' | 'section'> | null,
): { verdict: AppliesVerdict; reasons: string[] } {
  if (audience.everyone) return { verdict: 'yes', reasons: ['This notice is for all students.'] };

  const checks: { label: string; wanted: string[]; mine: string | null; same: (a: string, b: string) => boolean }[] = [
    { label: 'program', wanted: audience.programs, mine: profile?.program ?? null, same: (a, b) => normaliseProgram(a) === normaliseProgram(b) },
    { label: 'branch', wanted: audience.branches, mine: profile?.branch ?? null, same: (a, b) => normaliseBranch(a) === normaliseBranch(b) },
    { label: 'year', wanted: audience.years.map(String), mine: profile?.year_of_study?.toString() ?? null, same: (a, b) => a === b },
    { label: 'semester', wanted: audience.semesters.map(String), mine: profile?.semester?.toString() ?? null, same: (a, b) => a === b },
    { label: 'section', wanted: audience.sections, mine: profile?.section ?? null, same: (a, b) => a.trim().toUpperCase() === b.trim().toUpperCase() },
  ];

  const reasons: string[] = [];
  let unknown = false;
  for (const check of checks) {
    if (!check.wanted.length) continue;
    const list = check.wanted.join(', ');
    if (!check.mine) {
      unknown = true;
      reasons.push(`It is for ${check.label} ${list} — add your ${check.label} in My profile to check.`);
      continue;
    }
    if (!check.wanted.some((wanted) => check.same(wanted, check.mine!))) {
      return { verdict: 'no', reasons: [`It is for ${check.label} ${list}; you are ${check.label} ${check.mine}.`] };
    }
    reasons.push(`Matches your ${check.label} (${check.mine}).`);
  }

  if (unknown) return { verdict: 'unclear', reasons };
  if (!reasons.length) {
    return {
      verdict: audience.notes ? 'unclear' : 'yes',
      reasons: [audience.notes ?? 'No restriction on who it is for.'],
    };
  }
  return { verdict: 'yes', reasons };
}

export type EligibilityVerdict = 'eligible' | 'not_eligible' | 'check' | 'none';

export function eligibilityVerdict(
  rules: CircularExtraction['eligibility'],
  profile: Pick<AcademicProfile, 'cgpa' | 'residence'> | null,
): { verdict: EligibilityVerdict; reasons: string[] } {
  const reasons: string[] = [];
  let failed = false;
  let unsure = false;

  if (rules.min_cgpa != null) {
    if (profile?.cgpa == null) {
      unsure = true;
      reasons.push(`Needs a CGPA of at least ${rules.min_cgpa} — add yours in My profile.`);
    } else if (profile.cgpa < rules.min_cgpa) {
      failed = true;
      reasons.push(`Needs a CGPA of at least ${rules.min_cgpa}; yours is ${profile.cgpa}.`);
    } else {
      reasons.push(`Your CGPA ${profile.cgpa} meets the minimum ${rules.min_cgpa}.`);
    }
  }
  if (rules.hostel_only) {
    if (!profile?.residence) unsure = true;
    else if (profile.residence !== 'hostel') failed = true;
    reasons.push(profile?.residence === 'hostel' ? 'You live in the hostel, as required.' : 'Only for hostel students.');
  }
  if (rules.day_scholars_only) {
    if (!profile?.residence) unsure = true;
    else if (profile.residence !== 'day_scholar') failed = true;
    reasons.push(profile?.residence === 'day_scholar' ? 'You are a day scholar, as required.' : 'Only for day scholars.');
  }
  if (rules.max_family_income != null) {
    unsure = true;
    reasons.push(`Family income must be under ₹${rules.max_family_income.toLocaleString('en-IN')} a year — check your income certificate.`);
  }
  const other = rules.criteria.filter(
    (criterion) => !/cgpa|gpa|percentage|hostel|day scholar|income/i.test(criterion),
  );
  if (other.length) {
    unsure = true;
    reasons.push(...other.map((criterion) => `Check: ${criterion}`));
  }

  if (!reasons.length) return { verdict: 'none', reasons: [] };
  return { verdict: failed ? 'not_eligible' : unsure ? 'check' : 'eligible', reasons };
}

/* -------------------------------------------------------------------------- */
/* Checklist items                                                             */
/* -------------------------------------------------------------------------- */

export type ItemKind = 'deadline' | 'action' | 'document' | 'fee' | 'event';

export interface ReviewItem {
  key: string;
  kind: ItemKind;
  title: string;
  details: string | null;
  due_date: string | null;
  due_time: string | null;
  amount: number | null;
  document_kind: DocumentKind | null;
  priority: Priority;
  /** Becomes a scheduled task (vs. a checklist line only). */
  makeTask: boolean;
  minutes: number;
  done: boolean;
  page: number | null;
  quote: string;
  confidence: number;
}

const RANK: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };

const PENALTY = /\blate\b|\bfine\b|penalt/i;

/** A deadline close by is more urgent than the notice's own label says. */
export function escalate(base: Priority, due: string | null, today: string): Priority {
  if (!due) return base;
  const days = daysBetween(today, due);
  const floor: Priority = days <= 2 ? 'critical' : days <= 7 ? 'high' : base;
  return RANK[floor] < RANK[base] ? floor : base;
}

/**
 * Turns the extraction into the checklist the student reviews. Documents
 * already in the vault start ticked. Actions, fees and events become tasks;
 * a deadline with no action of its own also gets one, so nothing is only a
 * date on a list.
 */
/** A fine or penalty line: information, never a task or a checklist item. */
export const isPenalty = (item: { kind: string; title: string; task_id?: string | null }) =>
  item.kind === 'fee' && !item.task_id && PENALTY.test(item.title);

/** What counts toward "done": the steps and the papers, not the dates they restate. */
export const isTrackable = (item: { kind: string; title: string; task_id?: string | null }) =>
  item.kind !== 'deadline' && !isPenalty(item);

export function buildReviewItems(extraction: CircularExtraction, today: string, vaultKinds: Set<DocumentKind>): ReviewItem[] {
  const items: ReviewItem[] = [];
  const base = extraction.priority;
  const single = extraction.deadlines.length === 1 ? extraction.deadlines[0] : null;
  const firstDue = [...extraction.deadlines].filter((d) => d.date).sort((a, b) => a.date!.localeCompare(b.date!))[0] ?? null;

  extraction.deadlines.forEach((deadline, index) => {
    items.push({
      key: `deadline-${index}`,
      kind: 'deadline',
      title: deadline.label,
      details: null,
      due_date: deadline.date,
      due_time: deadline.time,
      amount: null,
      document_kind: null,
      priority: escalate(base, deadline.date, today),
      makeTask: extraction.actions.length === 0,
      minutes: 30,
      done: false,
      page: deadline.page,
      quote: deadline.quote,
      confidence: deadline.confidence,
    });
  });

  // Models sometimes list a payment both as a fee and as an action; the fee
  // (with its amount) is the one that becomes the task.
  const payable = extraction.fees.filter((fee) => !PENALTY.test(fee.label));
  const isPayment = (title: string) => payable.length > 0 && /\bpay\b|\bfee\b/i.test(title);

  // An action that is really a fixed-time event ("Collect hall tickets" next
  // to the event "Hall ticket collection", same day and time) is dropped:
  // the event, with its time and place, is the one to keep.
  const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? []);
  const stem = (word: string) => word.replace(/(ion|ing|s)$/, '');
  const shadowedByEvent = (action: CircularExtraction['actions'][number]) =>
    extraction.events.some((event) => {
      if (!event.date || event.date !== action.due_date) return false;
      if (event.time && action.due_time && event.time !== action.due_time) return false;
      const eventWords = new Set([...words(event.title)].map(stem));
      return [...words(action.title)].some((word) => eventWords.has(stem(word)));
    });

  extraction.actions.forEach((action, index) => {
    if (isPayment(action.title) || shadowedByEvent(action)) return;
    // An action with no date of its own belongs to the notice's deadline.
    const due = action.due_date ?? single?.date ?? firstDue?.date ?? null;
    items.push({
      key: `action-${index}`,
      kind: 'action',
      title: action.title,
      details: action.details,
      due_date: due,
      due_time: action.due_time ?? (action.due_date ? null : (single?.time ?? null)),
      amount: null,
      document_kind: null,
      priority: escalate(base, due, today),
      makeTask: true,
      minutes: action.minutes,
      done: false,
      page: action.page,
      quote: action.quote,
      confidence: action.confidence,
    });
  });

  extraction.documents.forEach((document, index) => {
    const have = document.kind !== 'other' && vaultKinds.has(document.kind);
    items.push({
      key: `document-${index}`,
      kind: 'document',
      title: document.name,
      details:
        [document.copies ? `${document.copies} ${document.copies === 1 ? 'copy' : 'copies'}` : null, document.attested ? 'attested' : null]
          .filter(Boolean)
          .join(', ') || null,
      due_date: firstDue?.date ?? null,
      due_time: null,
      amount: null,
      document_kind: document.kind === 'other' ? null : document.kind,
      priority: escalate(base, firstDue?.date ?? null, today),
      makeTask: false,
      minutes: 15,
      done: have,
      page: document.page,
      quote: document.quote,
      confidence: document.confidence,
    });
  });

  extraction.fees.forEach((fee, index) => {
    const penalty = PENALTY.test(fee.label);
    // A fine has no deadline of its own; borrowing the notice's first date
    // would show "Late fine — Sat 10 Oct" as if it were due then.
    const due = fee.due_date ?? (penalty ? null : (firstDue?.date ?? null));
    items.push({
      key: `fee-${index}`,
      kind: 'fee',
      title: penalty
        ? `${fee.label}${fee.amount != null ? ` — ₹${fee.amount.toLocaleString('en-IN')}` : ''} (only if late)`
        : fee.amount != null
          ? `Pay ${fee.label} — ₹${fee.amount.toLocaleString('en-IN')}`
          : `Pay ${fee.label}`,
      details: [fee.payment_mode, fee.late_fine ? `Late fine: ${fee.late_fine}` : null].filter(Boolean).join(' · ') || null,
      due_date: due,
      due_time: null,
      amount: fee.amount,
      document_kind: null,
      priority: escalate(base === 'low' ? 'medium' : base, due, today),
      // A fine is something to avoid, not a payment to plan.
      makeTask: !penalty,
      minutes: 20,
      done: false,
      page: fee.page,
      quote: fee.quote,
      confidence: fee.confidence,
    });
  });

  extraction.events.forEach((event, index) => {
    items.push({
      key: `event-${index}`,
      kind: 'event',
      title: event.title,
      details: event.venue,
      due_date: event.date,
      due_time: event.time,
      amount: null,
      document_kind: null,
      priority: escalate(base, event.date, today),
      makeTask: Boolean(event.date),
      minutes: 60,
      done: false,
      page: event.page,
      quote: event.quote,
      confidence: event.confidence,
    });
  });

  return items;
}

/* -------------------------------------------------------------------------- */
/* Scheduling into free time                                                   */
/* -------------------------------------------------------------------------- */

export interface Busy {
  date: string;
  start: string;
  end: string;
}

export interface Placement {
  key: string;
  scheduled_date: string;
  scheduled_time: string | null;
  /** No free slot was found before the deadline — shown as a warning. */
  tight: boolean;
  note: string;
}

const LEAD_DAYS: Record<Priority, number> = { critical: 3, high: 5, medium: 7, low: 10 };
const BUFFER_DAYS: Record<Priority, number> = { critical: 1, high: 1, medium: 0, low: 0 };

const DAY_START = 6 * 60;
const DAY_END = 22 * 60 + 30;

/** Free gaps on one date between the routine for that weekday and anything already placed. */
function gapsOn(date: string, routine: Pick<RoutineBlockDraft, 'weekday' | 'start_time' | 'end_time'>[], busy: Busy[], notBefore: number) {
  const intervals = [
    ...routine.filter((block) => block.weekday === weekdayOf(date)).map((block) => [toMinutes(block.start_time), toMinutes(block.end_time)]),
    ...busy.filter((slot) => slot.date === date).map((slot) => [toMinutes(slot.start), toMinutes(slot.end)]),
  ]
    .filter((span): span is [number, number] => span[0] !== null && span[1] !== null)
    .sort((a, b) => a[0] - b[0]);

  const gaps: [number, number][] = [];
  let cursor = Math.max(DAY_START, notBefore);
  for (const [start, end] of intervals) {
    if (start > cursor) gaps.push([cursor, Math.min(start, DAY_END)]);
    cursor = Math.max(cursor, end);
    if (cursor >= DAY_END) break;
  }
  if (cursor < DAY_END) gaps.push([cursor, DAY_END]);
  return gaps.filter(([start, end]) => end > start);
}

const EVENING = 17 * 60;
const AFTERNOON = 12 * 60;

/**
 * Students do paperwork after college, not at dawn: try the evening part of
 * each gap first, then afternoons, then mornings.
 */
function preferEvening(gaps: [number, number][]): [number, number][] {
  const slice = (from: number, to: number) =>
    gaps
      .map(([start, end]): [number, number] => [Math.max(start, from), Math.min(end, to)])
      .filter(([start, end]) => end > start);
  return [...slice(EVENING, DAY_END), ...slice(AFTERNOON, EVENING), ...slice(DAY_START, AFTERNOON)];
}

/**
 * The first free start time for `minutes` of work on `day` (evenings first),
 * finishing by `before` (minutes of the day) when given, or null.
 */
export function findSlot(
  day: string,
  minutes: number,
  routine: Pick<RoutineBlockDraft, 'weekday' | 'start_time' | 'end_time'>[],
  busy: Busy[],
  options: { notBefore?: number; before?: number | null } = {},
): string | null {
  for (const [start, end] of preferEvening(gapsOn(day, routine, busy, options.notBefore ?? 0))) {
    const limit = options.before == null ? end : Math.min(end, options.before);
    const begin = Math.ceil(start / 5) * 5;
    if (limit - begin >= minutes) return fromMinutes(begin);
  }
  return null;
}

/**
 * Places each task in the first free gap that fits (evenings first), inside a window that
 * opens a few days before the deadline (earlier for urgent items) and
 * preferably closes a buffer day before it; only when that is full does work
 * spill onto the deadline day itself (finishing before the stated time).
 * Earliest deadlines are placed first; placed tasks block the time for the
 * next ones. Events keep their own date and time. When nothing fits, the task
 * lands on its last buffered day, untimed, and is flagged "tight" so the
 * student sees it.
 */
export function scheduleItems(
  items: Pick<ReviewItem, 'key' | 'kind' | 'title' | 'due_date' | 'due_time' | 'priority' | 'minutes'>[],
  routine: Pick<RoutineBlockDraft, 'weekday' | 'start_time' | 'end_time'>[],
  today: string,
  options: { nowMinutes?: number; busy?: Busy[] } = {},
): Placement[] {
  const busy: Busy[] = [...(options.busy ?? [])];
  const nowMinutes = options.nowMinutes ?? 0;
  const placements = new Map<string, Placement>();

  // Fixed-time events first, so work is planned around them.
  for (const item of items) {
    if (item.kind !== 'event' || !item.due_date) continue;
    const start = item.due_time ?? null;
    placements.set(item.key, { key: item.key, scheduled_date: item.due_date, scheduled_time: start, tight: false, note: 'At the time the notice gives.' });
    if (start) {
      const minutes = toMinutes(start)!;
      busy.push({ date: item.due_date, start, end: fromMinutes(minutes + item.minutes) });
    }
  }

  const work = items
    .filter((item) => !placements.has(item.key))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || RANK[a.priority] - RANK[b.priority]);

  for (const item of work) {
    const due = item.due_date;
    const overdue = due !== null && due < today;
    const last = due === null ? addDays(today, 3) : overdue ? today : addDays(due, -BUFFER_DAYS[item.priority]) < today ? due : addDays(due, -BUFFER_DAYS[item.priority]);
    const first = due === null ? today : [today, addDays(due, -LEAD_DAYS[item.priority])].sort().at(-1)!;

    // The buffer is a preference: if the days before it are full, the
    // deadline day itself (before the stated time) still beats "no slot".
    const lastResort = due !== null && !overdue && due > last ? due : last;

    let placed: Placement | null = null;
    for (let day = first; day <= lastResort && !placed; day = addDays(day, 1)) {
      // Today, only time that has not passed yet (with 30 minutes to get going).
      const notBefore = day === today ? nowMinutes + 30 : 0;
      // On the deadline day itself, finish before the stated time.
      const before = day === due && item.due_time ? toMinutes(item.due_time) : null;
      const time = findSlot(day, item.minutes, routine, busy, { notBefore, before });
      if (time) {
        busy.push({ date: day, start: time, end: fromMinutes(toMinutes(time)! + item.minutes) });
        const lead = due ? Math.max(0, daysBetween(day, due)) : 0;
        placed = {
          key: item.key,
          scheduled_date: day,
          scheduled_time: time,
          tight: false,
          note: !due ? 'In your next free slot.' : lead === 0 ? 'On the deadline day, before it is due.' : `In free time, ${lead} day(s) before the deadline.`,
        };
      }
    }

    placements.set(
      item.key,
      placed ?? {
        key: item.key,
        scheduled_date: last,
        scheduled_time: null,
        tight: true,
        note: overdue ? 'The deadline has passed — do this today.' : 'No free slot fits before the deadline. Make room for it.',
      },
    );
  }

  return items.map((item) => placements.get(item.key)!);
}

/* -------------------------------------------------------------------------- */
/* Deadline clashes                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Weeks where three or more *different* commitments fall due — the
 * "everything is due at once" warning. Several steps of one notice are one
 * commitment, so entries sharing a `group` (the notice) count once.
 */
export function clashes(dates: { date: string; title: string; group?: string }[], window = 7, threshold = 3) {
  const sorted = [...dates].sort((a, b) => a.date.localeCompare(b.date));
  const warnings: { from: string; to: string; titles: string[] }[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const inWindow = sorted.filter((d) => d.date >= sorted[i].date && daysBetween(sorted[i].date, d.date) < window);
    const groups = new Map<string, (typeof inWindow)[number]>();
    for (const entry of inWindow) {
      const key = entry.group ?? entry.title;
      if (!groups.has(key)) groups.set(key, entry);
    }
    if (groups.size >= threshold) {
      const to = inWindow.at(-1)!.date;
      if (!warnings.some((w) => w.from <= sorted[i].date && w.to >= to)) {
        warnings.push({ from: sorted[i].date, to, titles: [...groups.values()].map((d) => d.title) });
      }
    }
  }
  return warnings;
}

/* -------------------------------------------------------------------------- */
/* Reminder ladder                                                             */
/* -------------------------------------------------------------------------- */

export type ReminderStep = '7d' | '3d' | '1d' | 'day' | 'overdue';

/** Which reminder (if any) is due today for a deadline. */
export function reminderStep(due: string, today: string): ReminderStep | null {
  const days = daysBetween(today, due);
  if (days === 7) return '7d';
  if (days === 3) return '3d';
  if (days === 1) return '1d';
  if (days === 0) return 'day';
  if (days === -1) return 'overdue';
  return null;
}

export function reminderText(step: ReminderStep, title: string, due: string) {
  switch (step) {
    case '7d':
      return { title: `A week left: ${title}`, body: `Due ${formatDay(due)}. Start now and it stays easy.` };
    case '3d':
      return { title: `3 days left: ${title}`, body: `Due ${formatDay(due)}. Check you have every document ready.` };
    case '1d':
      return { title: `Due tomorrow: ${title}`, body: `Last full day before ${formatDay(due)}. Do it today if you can.` };
    case 'day':
      return { title: `Due today: ${title}`, body: 'This is the last day. Finish it before the office closes.' };
    case 'overdue':
      return { title: `Missed yesterday: ${title}`, body: 'Ask the office today whether a late submission is still possible.' };
  }
}

/* -------------------------------------------------------------------------- */
/* Sharing and calendar export                                                 */
/* -------------------------------------------------------------------------- */

/** WhatsApp-ready message a class representative can forward. */
export function digestText(extraction: CircularExtraction, options: { telugu?: boolean } = {}) {
  const lines: string[] = [`📢 *${extraction.title}*${extraction.reference_no ? ` (Ref: ${extraction.reference_no})` : ''}`];
  if (extraction.summary) lines.push('', extraction.summary);
  if (options.telugu && extraction.summary_te) lines.push('', extraction.summary_te);

  const dated = [
    ...extraction.deadlines.filter((d) => d.date).map((d) => ({ label: d.label, date: d.date!, time: d.time })),
    ...extraction.events.filter((e) => e.date).map((e) => ({ label: e.title, date: e.date!, time: e.time })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  if (dated.length) {
    lines.push('', '⏰ *Dates*');
    for (const item of dated) lines.push(`• ${item.label} — ${formatDay(item.date)}${item.time ? `, ${item.time}` : ''}`);
  }
  if (extraction.documents.length) {
    lines.push('', '📄 *Documents*');
    for (const document of extraction.documents) lines.push(`• ${document.name}${document.copies ? ` × ${document.copies}` : ''}${document.attested ? ' (attested)' : ''}`);
  }
  if (extraction.fees.length) {
    lines.push('', '💰 *Fees*');
    for (const fee of extraction.fees) {
      lines.push(`• ${fee.label}${fee.amount != null ? ` — ₹${fee.amount.toLocaleString('en-IN')}` : ''}${fee.due_date ? ` by ${formatDay(fee.due_date)}` : ''}${fee.late_fine ? ` (late fine: ${fee.late_fine})` : ''}`);
    }
  }
  if (extraction.contact) lines.push('', `☎️ ${extraction.contact}`);
  lines.push('', '_Shared from ASCEND_');
  return lines.join('\n');
}

const icsEscape = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 lines are folded at 75 octets. */
function fold(line: string) {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join('\r\n');
}

/**
 * An .ics file for Google/Apple Calendar: one event per dated item, all-day
 * unless a time is known, each with a reminder the day before. Times are
 * written as floating local time — the student's own clock.
 */
export function buildIcs(
  calendarName: string,
  items: { id: string; title: string; date: string; time: string | null; details?: string | null }[],
  now = new Date(),
) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASCEND//Circulars//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEscape(calendarName)}`];
  for (const item of items) {
    const day = item.date.replace(/-/g, '');
    lines.push('BEGIN:VEVENT', `UID:${item.id}@ascend`, `DTSTAMP:${stamp}`);
    if (item.time) {
      const start = `${day}T${item.time.replace(':', '')}00`;
      const minutes = toMinutes(item.time)! + 30;
      const end = `${day}T${fromMinutes(Math.min(minutes, 23 * 60 + 59)).replace(':', '')}00`;
      lines.push(`DTSTART:${start}`, `DTEND:${end}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${addDays(item.date, 1).replace(/-/g, '')}`);
    }
    lines.push(`SUMMARY:${icsEscape(item.title)}`);
    if (item.details) lines.push(`DESCRIPTION:${icsEscape(item.details)}`);
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(item.title)}`, 'TRIGGER:-P1D', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
