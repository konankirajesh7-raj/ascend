import type { SupabaseClient } from '@supabase/supabase-js';
import { appliesToMe, buildReviewItems, eligibilityVerdict, scheduleItems } from '@/lib/circulars/logic';
import type { CircularExtraction } from '@/lib/circulars/schema';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import type { NotificationRecipient } from '@/types/notifications';
import { loadReviewContext } from './context';
import { decideAutoPlan, type ReviewCode } from './decide';
import { buildCommitPayload } from './payload';
import { parseAutomation } from './settings';

/**
 * The planner: for a notice that arrived on its own (a watched notice board,
 * and next Gmail and WhatsApp), run the same review a student would — who it
 * is for, what to do, when there is free time — and either add it to the plan
 * (with a notification that offers Undo) or leave it in the Inbox with the
 * reason it needs a look.
 *
 * `db` must be the service-role client: commit_circular_as is not callable by
 * students, and there is no signed-in user in a cron or a webhook.
 */

export interface AutoPlanOptions {
  /** The source is one the student chose (see decideAutoPlan). */
  trusted: boolean;
  /** Where it came from, for the notification: "your college notice board", "Gmail". */
  via?: string;
  /** Loaded already by the caller's sweep; otherwise fetched here. */
  recipient?: NotificationRecipient;
  /** False when the caller sends its own message (a WhatsApp reply, say). */
  notify?: boolean;
  now?: Date;
}

export interface AutoPlanResult {
  circularId: string;
  title: string;
  /** 'skipped': not ready, or already looked at. */
  action: 'added' | 'review' | 'skipped';
  code: ReviewCode | 'failed' | null;
  /** Why it waits for review, in the words the Inbox shows. */
  reason: string | null;
  tasks: number;
  batchId: string | null;
}

const DAY_MS = 24 * 3_600_000;

/**
 * Plans several notices that just arrived for one student, one after another
 * (each add uses up free time the next one must plan around). A notice that
 * fails is left for review; it never stops the rest.
 */
export async function autoPlanMany(
  db: SupabaseClient,
  userId: string,
  circularIds: string[],
  options: AutoPlanOptions,
): Promise<{ added: AutoPlanResult[]; waiting: AutoPlanResult[] }> {
  const added: AutoPlanResult[] = [];
  const waiting: AutoPlanResult[] = [];
  for (const circularId of circularIds) {
    try {
      const result = await autoPlan(db, userId, circularId, options);
      if (result.action === 'added') added.push(result);
      else if (result.action === 'review') waiting.push(result);
    } catch (error) {
      console.error('[autoplan] one notice failed:', error instanceof Error ? error.message : error);
    }
  }
  return { added, waiting };
}

export async function autoPlan(db: SupabaseClient, userId: string, circularId: string, options: AutoPlanOptions): Promise<AutoPlanResult> {
  const now = options.now ?? new Date();
  const skipped = (title = ''): AutoPlanResult => ({ circularId, title, action: 'skipped', code: null, reason: null, tasks: 0, batchId: null });

  // Claim it: two runs (a cron overlapping a webhook retry) must not both plan it.
  const { data: claimed, error: claimError } = await db
    .from('circulars')
    .update({ auto_checked_at: now.toISOString() })
    .eq('id', circularId)
    .eq('user_id', userId)
    .eq('status', 'ready')
    .is('auto_checked_at', null)
    .select('id, title, extraction, supersedes_id')
    .maybeSingle();
  if (claimError) throw new Error(`could not claim the notice: ${claimError.message}`);
  if (!claimed) return skipped();

  const title = (claimed.title as string) ?? 'Notice';
  const extraction = claimed.extraction as CircularExtraction | null;
  if (!extraction) return skipped(title);

  const context = await loadReviewContext(db, userId, now);
  const settings = parseAutomation(context.automation);

  const items = buildReviewItems(extraction, context.today, context.vault);
  const placements = scheduleItems(
    items.filter((item) => item.makeTask),
    context.routine,
    context.today,
    { nowMinutes: context.nowMinutes, busy: context.busy },
  );

  const { count } = await db
    .from('goals')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('auto_added', true)
    .gte('created_at', new Date(now.getTime() - DAY_MS).toISOString());

  const decision = decideAutoPlan({
    settings,
    trusted: options.trusted,
    revisesEarlier: Boolean(claimed.supersedes_id),
    applies: appliesToMe(extraction.audience, context.profile).verdict,
    eligibility: eligibilityVerdict(extraction.eligibility, context.profile).verdict,
    items,
    placements,
    today: context.today,
    addedToday: count ?? 0,
  });

  const leaveForReview = async (code: AutoPlanResult['code'], reason: string): Promise<AutoPlanResult> => {
    const { error } = await db.from('circulars').update({ auto_reason: reason.slice(0, 300) }).eq('id', circularId).eq('user_id', userId);
    if (error) console.error('[autoplan] could not record the reason:', error.message);
    return { circularId, title, action: 'review', code, reason, tasks: 0, batchId: null };
  };

  if (decision.action === 'review') return leaveForReview(decision.code, decision.reason);

  const payload = buildCommitPayload(items, placements);
  const { data, error } = await db.rpc('commit_circular_as', {
    p_user: userId,
    p_circular_id: circularId,
    p_items: payload,
    p_auto: true,
  });
  if (error) {
    console.error('[autoplan] commit failed:', error.message);
    return leaveForReview('failed', 'It could not be added automatically. Review it to add it.');
  }

  const committed = data as { tasks: number; batch_id: string | null; already?: boolean };
  const result: AutoPlanResult = {
    circularId,
    title,
    action: 'added',
    code: null,
    reason: null,
    tasks: committed.tasks ?? 0,
    batchId: committed.batch_id ?? null,
  };

  if (options.notify !== false && !committed.already) {
    try {
      const recipient = options.recipient ?? (await loadRecipientMap(db, [userId])).get(userId);
      if (recipient) {
        await dispatchNotification(db, {
          recipient,
          type: 'auto_added',
          title: `${result.tasks} ${result.tasks === 1 ? 'task' : 'tasks'} added to your plan`,
          body: `From “${title.slice(0, 80)}”${options.via ? ` · ${options.via}` : ''}. Tap to see them, or undo.`,
          url: `/inbox/${circularId}`,
          data: { circular_id: circularId, batch_id: result.batchId },
          now,
        });
      }
    } catch (notifyError) {
      // The tasks are in the plan either way; the Inbox shows them as added automatically.
      console.error('[autoplan] could not notify:', notifyError instanceof Error ? notifyError.message : notifyError);
    }
  }

  return result;
}
