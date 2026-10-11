'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type { Circular, CircularItem } from '@/types/circulars';
import { isTrackable } from '@/lib/circulars/logic';

/**
 * Circulars (college notices) for the signed-in student. Reads go straight to
 * Supabase under RLS; creating and reading a notice goes through the API,
 * which runs the AI.
 */

const LIST_COLUMNS =
  'id, user_id, title, source, status, file_paths, issued_on, reference_no, department, summary_en, priority, applies_to_me, supersedes_id, goal_id, import_batch_id, auto_added, auto_reason, auto_checked_at, origin, error, created_at, updated_at';

function useUserId() {
  const supabase = useMemo(() => createClient(), []);
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const resolve = useCallback(async () => {
    if (user) return user.id;
    const found = await resolveUserFast(supabase);
    if (found) setUser(found);
    return found?.id ?? null;
  }, [setUser, supabase, user]);
  return { supabase, userId: user?.id ?? null, resolve };
}

export interface CircularSummary extends Omit<Circular, 'extraction' | 'raw_text' | 'summary_te' | 'provider' | 'model'> {
  items_total: number;
  items_done: number;
  next_due: string | null;
}

export function useCircularList() {
  const { supabase, userId, resolve } = useUserId();
  const [circulars, setCirculars] = useState<CircularSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const id = await resolve();
      if (!id) return;
      const [{ data: rows, error }, { data: items }] = await Promise.all([
        supabase.from('circulars').select(LIST_COLUMNS).eq('user_id', id).neq('status', 'dismissed').order('created_at', { ascending: false }).limit(100),
        supabase.from('circular_items').select('circular_id, done, due_date, kind, title, task_id').eq('user_id', id).limit(2000),
      ]);
      if (error) throw error;
      const byCircular = new Map<string, { total: number; done: number; next: string | null }>();
      for (const item of (items ?? []) as Pick<CircularItem, 'circular_id' | 'done' | 'due_date' | 'kind' | 'title' | 'task_id'>[]) {
        if (!isTrackable(item)) continue;
        const entry = byCircular.get(item.circular_id) ?? { total: 0, done: 0, next: null };
        entry.total += 1;
        if (item.done) entry.done += 1;
        else if (item.due_date && (!entry.next || item.due_date < entry.next)) entry.next = item.due_date;
        byCircular.set(item.circular_id, entry);
      }
      setCirculars(
        ((rows ?? []) as CircularSummary[]).map((row) => {
          const stats = byCircular.get(row.id);
          return { ...row, items_total: stats?.total ?? 0, items_done: stats?.done ?? 0, next_due: stats?.next ?? null };
        }),
      );
    } catch (error) {
      console.error('Could not load notices:', error);
    } finally {
      setIsLoading(false);
    }
  }, [resolve, supabase]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, userId]);

  return { circulars, isLoading, reload: load };
}

export function useCircular(circularId: string) {
  const { supabase, userId, resolve } = useUserId();
  const [circular, setCircular] = useState<Circular | null>(null);
  const [items, setItems] = useState<CircularItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  /** A read that has been "processing" for minutes died without recording an outcome. */
  const [stale, setStale] = useState(false);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const id = await resolve();
      if (!id) return;
      const [{ data: row, error }, { data: rows }] = await Promise.all([
        supabase.from('circulars').select('*').eq('id', circularId).eq('user_id', id).maybeSingle(),
        supabase.from('circular_items').select('*').eq('circular_id', circularId).eq('user_id', id).order('position'),
      ]);
      if (error) throw error;
      if (!row) {
        setMissing(true);
        return;
      }
      setCircular(row as Circular);
      setItems((rows ?? []) as CircularItem[]);
      setStale(row.status === 'processing' && Date.now() - Date.parse(row.updated_at as string) > 3 * 60 * 1000);
    } catch (error) {
      console.error('Could not load the notice:', error);
    } finally {
      setIsLoading(false);
    }
  }, [circularId, resolve, supabase]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, userId]);

  // While the AI is still reading (another tab, or a refresh mid-read), check back.
  useEffect(() => {
    if (circular?.status !== 'processing') return;
    pollRef.current = setTimeout(() => void load(), 4000);
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [circular, load]);

  const readAgain = useCallback(async () => {
    const response = await fetch(`/api/circulars/${circularId}/extract`, { method: 'POST' });
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    await load();
    if (!response.ok) throw new Error(payload.error ?? 'Could not read the notice again.');
  }, [circularId, load]);

  const dismiss = useCallback(async () => {
    const { error } = await supabase.from('circulars').update({ status: 'dismissed' }).eq('id', circularId);
    if (error) throw new Error('Could not dismiss this notice.');
  }, [circularId, supabase]);

  const commit = useCallback(
    async (payload: unknown[]) => {
      const { data, error } = await supabase.rpc('commit_circular', { p_circular_id: circularId, p_items: payload });
      if (error) throw new Error('Could not add these to your plan. Try again.');
      await load();
      return data as { goal_id: string; tasks: number; items: number; batch_id: string | null };
    },
    [circularId, load, supabase],
  );

  /**
   * Takes what one commit added back out of the plan (the tasks, the
   * checklist and the goal) and returns the notice to review. Refused once a
   * task from it has been completed or skipped.
   */
  const undo = useCallback(async () => {
    const batch = circular?.import_batch_id;
    if (!batch) throw new Error('There is nothing to undo for this notice.');
    const { data, error } = await supabase.rpc('undo_import', { p_batch: batch });
    if (error) throw new Error('Could not undo that. Try again.');
    const result = data as { undone: boolean; reason?: 'started' | 'not_found'; tasks?: number };
    if (!result.undone) {
      throw new Error(
        result.reason === 'started'
          ? 'You have already started on these tasks, so they stay. Remove the ones you do not want from the goal.'
          : 'This was already taken out of your plan.',
      );
    }
    await load();
    return { tasks: result.tasks ?? 0 };
  }, [circular?.import_batch_id, load, supabase]);

  const setDone = useCallback(
    async (item: CircularItem, done: boolean) => {
      setItems((current) => current.map((row) => (row.id === item.id ? { ...row, done } : row)));
      const { data, error } = await supabase.rpc('set_circular_item_done', { p_item_id: item.id, p_done: done });
      if (error) {
        setItems((current) => current.map((row) => (row.id === item.id ? { ...row, done: !done } : row)));
        throw new Error('Could not update that item.');
      }
      return data as { done: boolean; completion: { points_earned?: number } | null };
    },
    [supabase],
  );

  /** Short-lived links to the original pages. */
  const fileLinks = useCallback(async () => {
    if (!circular?.file_paths.length) return [];
    const { data, error } = await supabase.storage.from('circulars').createSignedUrls(circular.file_paths, 120);
    if (error) throw new Error('Could not open the original notice.');
    return ((data ?? []) as { signedUrl: string | null }[])
      .map((entry) => entry.signedUrl)
      .filter((url): url is string => Boolean(url));
  }, [circular, supabase]);

  return { circular, items, isLoading, missing, stale, reload: load, readAgain, dismiss, commit, undo, setDone, fileLinks };
}
