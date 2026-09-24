import type { DocumentKind, RoutineBlockDraft, RoutineKind } from '@/types/profile';

/**
 * Pure helpers for the weekly routine and the documents vault. No React and no
 * Supabase, so the scheduler (Phase 3) and the tests can use them directly.
 */

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Display order: the college week first. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];

export const ROUTINE_KIND_LABEL: Record<RoutineKind, string> = {
  class: 'Class',
  lab: 'Lab',
  commute: 'Commute',
  meal: 'Meal',
  sleep: 'Sleep',
  study: 'Study',
  work: 'Work',
  exercise: 'Exercise',
  other: 'Other',
};

export const ROUTINE_KIND_COLOUR: Record<RoutineKind, string> = {
  class: '#6C63FF',
  lab: '#A855F7',
  commute: '#94A3B8',
  meal: '#F59E0B',
  sleep: '#334155',
  study: '#64FFDA',
  work: '#00D4FF',
  exercise: '#10B981',
  other: '#EC4899',
};

export const DOCUMENT_KIND_LABEL: Record<DocumentKind, string> = {
  aadhaar: 'Aadhaar card',
  pan: 'PAN card',
  passport_photo: 'Passport-size photo',
  college_id: 'College ID card',
  marksheet_10: '10th marks memo',
  marksheet_12: 'Intermediate / 12th marks memo',
  semester_marksheet: 'Semester marks memo',
  transfer_certificate: 'Transfer certificate (TC)',
  bonafide: 'Bonafide certificate',
  income_certificate: 'Income certificate',
  caste_certificate: 'Caste certificate',
  residence_certificate: 'Residence certificate',
  bank_passbook: 'Bank passbook',
  fee_receipt: 'Fee receipt',
  other: 'Other document',
};

/** "9:05", "09:05:00" → minutes since midnight; null when it is not a time. */
export function toMinutes(value: string): number | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function fromMinutes(total: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(total)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

/** "HH:mm" for display and for writing back. */
export const hhmm = (value: string) => fromMinutes(toMinutes(value) ?? 0);

export interface BlockProblem {
  index: number;
  message: string;
}

/**
 * Checks drafts before saving: valid times, end after start, and no two blocks
 * on the same day overlapping. Overnight blocks must be split at midnight.
 */
export function validateBlocks(blocks: RoutineBlockDraft[]): BlockProblem[] {
  const problems: BlockProblem[] = [];
  const spans = blocks.map((block) => ({
    start: toMinutes(block.start_time),
    end: toMinutes(block.end_time),
  }));

  blocks.forEach((block, index) => {
    const { start, end } = spans[index];
    if (!block.label.trim()) problems.push({ index, message: 'Give it a name.' });
    if (start === null || end === null) {
      problems.push({ index, message: 'Times must look like 09:30.' });
    } else if (end <= start) {
      problems.push({ index, message: 'It must end after it starts (split overnight blocks at midnight).' });
    }
  });

  for (let a = 0; a < blocks.length; a += 1) {
    for (let b = a + 1; b < blocks.length; b += 1) {
      if (blocks[a].weekday !== blocks[b].weekday) continue;
      const x = spans[a];
      const y = spans[b];
      if (x.start === null || x.end === null || y.start === null || y.end === null) continue;
      if (x.start < y.end && y.start < x.end) {
        problems.push({
          index: b,
          message: `Overlaps “${blocks[a].label}” on ${WEEKDAY_NAMES[blocks[a].weekday]}.`,
        });
      }
    }
  }
  return problems;
}

/**
 * Free windows in one day between the busy blocks, within waking hours.
 * The Phase 3 scheduler places tasks into these.
 */
export function freeWindows(
  blocks: Pick<RoutineBlockDraft, 'weekday' | 'start_time' | 'end_time'>[],
  weekday: number,
  options: { dayStart?: string; dayEnd?: string; minMinutes?: number } = {},
): { start: string; end: string; minutes: number }[] {
  const dayStart = toMinutes(options.dayStart ?? '06:00') ?? 360;
  const dayEnd = toMinutes(options.dayEnd ?? '22:30') ?? 1350;
  const minMinutes = options.minMinutes ?? 20;

  const busy = blocks
    .filter((block) => block.weekday === weekday)
    .map((block) => [toMinutes(block.start_time), toMinutes(block.end_time)] as const)
    .filter((span): span is readonly [number, number] => span[0] !== null && span[1] !== null)
    .sort((x, y) => x[0] - y[0]);

  const windows: { start: string; end: string; minutes: number }[] = [];
  let cursor = dayStart;
  for (const [start, end] of busy) {
    if (start > cursor) {
      const until = Math.min(start, dayEnd);
      if (until - cursor >= minMinutes) windows.push({ start: fromMinutes(cursor), end: fromMinutes(until), minutes: until - cursor });
    }
    cursor = Math.max(cursor, end);
    if (cursor >= dayEnd) break;
  }
  if (dayEnd - cursor >= minMinutes) windows.push({ start: fromMinutes(cursor), end: fromMinutes(dayEnd), minutes: dayEnd - cursor });
  return windows;
}

export type ExpiryState = 'expired' | 'expiring' | 'valid' | 'none';

/** Expiring = within 30 days. Dates are "YYYY-MM-DD" compared as local days. */
export function expiryState(expiresOn: string | null, today: string): ExpiryState {
  if (!expiresOn) return 'none';
  if (expiresOn < today) return 'expired';
  const days = (Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return days <= 30 ? 'expiring' : 'valid';
}

/** One line per day for the coach: "Mon: 09:00–10:00 DBMS (class), …". */
export function describeRoutine(blocks: Pick<RoutineBlockDraft, 'weekday' | 'start_time' | 'end_time' | 'label' | 'kind'>[], weekday?: number) {
  const days = weekday === undefined ? WEEK_ORDER : [weekday];
  return days
    .map((day) => {
      const list = blocks
        .filter((block) => block.weekday === day)
        .sort((x, y) => (toMinutes(x.start_time) ?? 0) - (toMinutes(y.start_time) ?? 0))
        .map((block) => `${hhmm(block.start_time)}–${hhmm(block.end_time)} ${block.label} (${block.kind})`);
      return list.length ? `${WEEKDAY_SHORT[day]}: ${list.join(', ')}` : null;
    })
    .filter(Boolean)
    .join('\n');
}
