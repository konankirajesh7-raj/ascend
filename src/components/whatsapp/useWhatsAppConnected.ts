'use client';

import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

const REFRESH_INTERVAL_MS = 30_000;

/**
 * Checks the signed-in owner's WhatsApp connection through the browser client.
 * RLS remains the access boundary; an error or stale result hides the link.
 */
export function useWhatsAppConnected(userId: string | null) {
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState({ userId: null as string | null, connected: false });

  useEffect(() => {
    if (!userId) {
      return;
    }

    let active = true;
    let loading = false;

    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const { count, error } = await supabase
          .from('wa_numbers')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('status', 'connected');

        if (active) setState({ userId, connected: !error && (count ?? 0) > 0 });
      } catch {
        if (active) setState({ userId, connected: false });
      } finally {
        loading = false;
      }
    };

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };

    void refresh();
    const interval = window.setInterval(() => void refresh(), REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshWhenVisible);

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [supabase, userId]);

  return state.userId === userId && state.connected;
}
