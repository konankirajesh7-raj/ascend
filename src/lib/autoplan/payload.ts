import type { Placement, ReviewItem } from '@/lib/circulars/logic';

/**
 * The rows commit_circular() expects: one checklist item per reviewed line,
 * with a `task` on the ones that are scheduled. Built here so the review
 * screen (a person pressed "Add to my plan") and the planner (nobody did)
 * save exactly the same thing.
 */

export interface CommitTask {
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number;
}

export interface CommitItem {
  kind: ReviewItem['kind'];
  title: string;
  details: string | null;
  due_date: string | null;
  due_time: string | null;
  amount: number | null;
  document_kind: ReviewItem['document_kind'];
  priority: ReviewItem['priority'];
  done: boolean;
  source_page: number | null;
  source_quote: string;
  confidence: number;
  task?: CommitTask;
}

export interface CommitChoices {
  /** Lines the student unticked. Missing keys count as included. */
  included?: Record<string, boolean>;
  /** A day or time the student picked instead of the planner's. `time: null` means "no set time". */
  overrides?: Record<string, { date?: string; time?: string | null }>;
}

export function buildCommitPayload(
  items: ReviewItem[],
  placements: Map<string, Placement> | Placement[],
  choices: CommitChoices = {},
): CommitItem[] {
  const placed = placements instanceof Map ? placements : new Map(placements.map((placement) => [placement.key, placement]));
  const included = choices.included ?? {};
  const overrides = choices.overrides ?? {};

  return items
    .filter((item) => included[item.key] !== false)
    // A late fine is a warning to show, not something to tick off.
    .filter((item) => !(item.kind === 'fee' && !item.makeTask))
    .map((item) => {
      const placement = placed.get(item.key);
      const override = overrides[item.key] ?? {};
      const title = item.title.trim() || 'Untitled';
      return {
        kind: item.kind,
        title,
        details: item.details,
        due_date: item.due_date,
        due_time: item.due_time,
        amount: item.amount,
        document_kind: item.document_kind,
        priority: item.priority,
        done: item.done,
        source_page: item.page,
        source_quote: item.quote,
        confidence: item.confidence,
        task:
          item.makeTask && placement
            ? {
                title,
                scheduled_date: override.date ?? placement.scheduled_date,
                scheduled_time: override.time !== undefined ? override.time : placement.scheduled_time,
                duration_minutes: item.minutes,
              }
            : undefined,
      };
    });
}
