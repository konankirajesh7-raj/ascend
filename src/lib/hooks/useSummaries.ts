'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type { SummaryCardData } from '@/components/coach/SummaryCard';
import type { AdjustmentProposalData } from '@/components/coach/AdjustmentProposal';

interface UseSummariesResult {
  summaries: SummaryCardData[];
  latestWeekly: SummaryCardData | null;
  proposal: AdjustmentProposalData | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  /** Asks the coach for a fresh timetable proposal. */
  requestProposal: () => Promise<void>;
  isProposing: boolean;
  dismissProposal: () => void;
  applyProposal: (proposal: AdjustmentProposalData) => Promise<void>;
}

/**
 * The daily and weekly summaries the cron jobs write, plus any timetable
 * adjustment the weekly review proposed. These were being generated and stored
 * but never read by anything, so the user never saw them.
 */
export function useSummaries(limit = 14): UseSummariesResult {
  const supabase = createClient();
  const { user, setUser } = useAuthStore();
  const [summaries, setSummaries] = useState<SummaryCardData[]>([]);
  const [proposal, setProposal] = useState<AdjustmentProposalData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProposing, setIsProposing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  const refresh = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) {
      setSummaries([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await supabase
        .from('summaries')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('period_start', { ascending: false })
        .limit(limit);

      if (queryError) throw queryError;
      const rows = (data ?? []) as unknown as SummaryCardData[];
      setSummaries(rows);

      // The weekly review stores its proposal alongside the summary text.
      const weekly = rows.find((row) => row.type === 'weekly');
      const stored = weekly?.suggestions as AdjustmentProposalData | null | undefined;
      if (stored && Array.isArray(stored.changes)) {
        setProposal({ ...stored, id: weekly?.id });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load your summaries.');
    } finally {
      setIsLoading(false);
    }
  }, [getEffectiveUser, limit, supabase]);

  useEffect(() => {
    // Deferred by a tick so the initial setIsLoading(true) lands outside the
    // effect body, matching useNotifications/useProgressStats.
    const timer = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(timer);
  }, [refresh]);

  const requestProposal = useCallback(async () => {
    setIsProposing(true);
    setError(null);
    try {
      const response = await fetch('/api/ai/suggest-adjustment', { method: 'POST' });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? 'The coach could not draft a proposal right now.');
      }
      const body = (await response.json()) as { proposal?: AdjustmentProposalData };
      if (body.proposal) setProposal(body.proposal);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The coach could not draft a proposal.');
    } finally {
      setIsProposing(false);
    }
  }, []);

  const dismissProposal = useCallback(() => setProposal(null), []);

  /**
   * One atomic RPC: every change lands or none do. Each change moves its task
   * and that routine's later pending instances in the same goal. The previous
   * client loop matched by title across all goals and could stop half-way.
   */
  const applyProposal = useCallback(
    async (accepted: AdjustmentProposalData) => {
      const changes = accepted.changes
        .filter((change) => change.task_id && change.to_time)
        .map((change) => ({ task_id: change.task_id, to_time: change.to_time }));
      if (changes.length === 0) {
        setProposal(null);
        return;
      }

      const { error: rpcError } = await supabase.rpc('apply_schedule_changes', {
        p_changes: changes,
      });
      if (rpcError) throw new Error(rpcError.message);

      setProposal(null);
      await refresh();
    },
    [refresh, supabase],
  );

  const latestWeekly = summaries.find((row) => row.type === 'weekly') ?? null;

  return {
    summaries,
    latestWeekly,
    proposal,
    isLoading,
    error,
    refresh,
    requestProposal,
    isProposing,
    dismissProposal,
    applyProposal,
  };
}
