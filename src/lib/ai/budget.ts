import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * A daily allowance for AI work nobody asked for: reading notices that arrive
 * from a watched board, and (next) Gmail and WhatsApp. The free model tiers
 * are small and shared by everyone using the app, so one busy mailbox must not
 * use them all — when a student's AI use for the day passes the ceiling,
 * automatic reads wait until tomorrow. What a student starts themselves (an
 * upload, the coach, capture) is never held back by this.
 *
 * Use is counted from `ai_events`, one row per model attempt, whatever started it.
 */

export const AUTO_AI_CEILING = 40;

/** Shown where an automatic read was put off. */
export const OVER_BUDGET_NOTE = 'Today’s automatic reading limit is reached. It will be read tomorrow.';

const DAY_MS = 24 * 3_600_000;

export interface AutoBudget {
  attempts: number;
  left: number;
  allowed: boolean;
}

export function autoBudget(attempts: number, ceiling: number = AUTO_AI_CEILING): AutoBudget {
  const used = Number.isFinite(attempts) && attempts > 0 ? Math.floor(attempts) : 0;
  return { attempts: used, left: Math.max(0, ceiling - used), allowed: used < ceiling };
}

/**
 * The student's allowance right now. If the count cannot be read the work is
 * allowed: a telemetry hiccup should not stop notices from being read.
 */
export async function autoReadBudget(db: SupabaseClient, userId: string, now: Date = new Date(), ceiling: number = AUTO_AI_CEILING): Promise<AutoBudget> {
  const { count, error } = await db
    .from('ai_events')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .gte('created_at', new Date(now.getTime() - DAY_MS).toISOString());
  if (error) {
    console.warn('[ai.budget] could not count today’s use:', error.message);
    return autoBudget(0, ceiling);
  }
  return autoBudget(count ?? 0, ceiling);
}
