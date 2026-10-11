import type { AppliesVerdict, EligibilityVerdict, Placement, ReviewItem } from '@/lib/circulars/logic';
import type { AutomationSettings } from './settings';

/**
 * Should a notice that arrived on its own go straight into the plan, or wait
 * for the student? Pure, so every rule is tested (test/autoplan.test.mjs).
 *
 * The planner only adds what it is sure about and what the student could have
 * added with one tap anyway; anything else waits in the Inbox with the reason
 * in plain words. A wrong automatic add costs trust — and is one Undo away —
 * so the rules lean towards asking.
 */

export type ReviewCode =
  | 'off'
  | 'corrigendum'
  | 'untrusted'
  | 'not_for_you'
  | 'unclear_audience'
  | 'not_eligible'
  | 'check_eligibility'
  | 'nothing_to_do'
  | 'no_date'
  | 'unsure'
  | 'overdue'
  | 'no_time'
  | 'too_long'
  | 'daily_cap';

export type AutoPlanDecision = { action: 'add' } | { action: 'review'; code: ReviewCode; reason: string };

export interface DecisionInput {
  settings: Pick<AutomationSettings, 'autoAdd' | 'strictness' | 'dailyCap'>;
  /** The source is one the student chose: their own forward, a board they watch, a sender or contact they listed. */
  trusted: boolean;
  /** It revises an earlier notice (a corrigendum): the student should see what changed. */
  revisesEarlier: boolean;
  applies: AppliesVerdict;
  eligibility: EligibilityVerdict;
  items: Pick<ReviewItem, 'key' | 'title' | 'due_date' | 'makeTask' | 'confidence'>[];
  placements: Pick<Placement, 'key' | 'tight'>[];
  /** The student's local date. */
  today: string;
  /** Notices already added automatically in the last 24 hours. */
  addedToday: number;
}

/** How sure the reader must be of every step before the planner acts alone. */
export const CONFIDENCE = { balanced: 0.8, strict: 0.9 } as const;
/** More steps than this is a notice worth reading through first. */
export const MAX_AUTO_TASKS = 8;

const review = (code: ReviewCode, reason: string): AutoPlanDecision => ({ action: 'review', code, reason });

export function decideAutoPlan(input: DecisionInput): AutoPlanDecision {
  const { settings } = input;
  const strict = settings.strictness === 'strict';

  if (!settings.autoAdd) return review('off', 'Automatic adding is turned off.');
  if (input.revisesEarlier) return review('corrigendum', 'This changes an earlier notice. Check what changed.');
  if (!input.trusted) return review('untrusted', 'It is from a sender you have not marked as trusted.');

  if (input.applies === 'no') return review('not_for_you', 'It does not look like it is for you.');
  if (input.applies === 'unclear') return review('unclear_audience', 'It may not apply to you. Check who it is for.');

  if (input.eligibility === 'not_eligible') return review('not_eligible', 'You may not be eligible.');
  if (input.eligibility === 'check' && strict) return review('check_eligibility', 'Check the eligibility conditions first.');

  const tasks = input.items.filter((item) => item.makeTask);
  if (!tasks.length) return review('nothing_to_do', 'Nothing to schedule. It is for your information.');
  if (!tasks.some((item) => item.due_date)) return review('no_date', 'No clear date was found in it.');

  const needed = CONFIDENCE[settings.strictness];
  const shaky = tasks.find((item) => !(item.confidence >= needed));
  if (shaky) return review('unsure', `A step was hard to read: “${shaky.title.slice(0, 80)}”. Check it.`);

  if (tasks.some((item) => item.due_date !== null && item.due_date < input.today)) {
    return review('overdue', 'A deadline in it has already passed.');
  }

  const tight = new Set(input.placements.filter((placement) => placement.tight).map((placement) => placement.key));
  if (tasks.some((item) => tight.has(item.key))) {
    return review('no_time', 'There is no free time before the deadline. Choose when to do it.');
  }

  if (tasks.length > MAX_AUTO_TASKS) return review('too_long', `It has ${tasks.length} steps. Check the list before adding them.`);
  if (input.addedToday >= settings.dailyCap) return review('daily_cap', 'Today’s limit for automatic adding is reached.');

  return { action: 'add' };
}
