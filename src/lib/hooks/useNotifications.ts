'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type { AppNotification } from '@/types/notifications';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { channelNonce } from '@/lib/utils/channelNonce';

const ACHIEVEMENT_SOUND = '/sounds/achievement.mp3';

/**
 * Optional chime on an achievement. Silent — by design — when the asset has not
 * been added, when autoplay is blocked, or when the reader asked for reduced
 * motion, all of which reject or short-circuit without surfacing anything.
 */
function playAchievementSound() {
  if (typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    void new Audio(ACHIEVEMENT_SOUND).play().catch(() => {});
  } catch {
    // No Audio support.
  }
}

export function useNotifications() {
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const supabase = createClient();
  const { user, setUser } = useAuthStore();

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  const fetchNotifications = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) throw error;
      setNotifications(data as AppNotification[]);
    } catch (err) {
      console.error('Error fetching notifications:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getEffectiveUser, supabase]);

  useEffect(() => {
    const fetchTimer = setTimeout(() => {
      void fetchNotifications();
    }, 0);

    let channel: ReturnType<typeof supabase.channel> | null = null;
    let isCancelled = false;

    void (async () => {
      const currentUser = await getEffectiveUser();
      if (!currentUser || isCancelled) return;

      // A unique topic per effect run. supabase-js caches channels by topic, so
      // a fixed name meant React's double-invoked effect got back the channel
      // the first run had already subscribed — and .on() after subscribe()
      // throws, which took down the whole client tree.
      const pending = supabase
        .channel(`public:notifications:${currentUser.id}:${channelNonce()}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${currentUser.id}` },
          (payload: RealtimePostgresChangesPayload<AppNotification>) => {
            if (payload.eventType === 'INSERT') {
              const incoming = payload.new as AppNotification;
              setNotifications((prev) =>
                prev.some((item) => item.id === incoming.id)
                  ? prev
                  : [incoming, ...prev].slice(0, 20)
              );
              if (incoming.type === 'achievement') playAchievementSound();
            }
            if (payload.eventType === 'UPDATE') setNotifications((prev) => prev.map((item) => item.id === payload.new.id ? payload.new as AppNotification : item));
            if (payload.eventType === 'DELETE') setNotifications((prev) => prev.filter((item) => item.id !== payload.old.id));
          }
        )
        .subscribe();

      // Cleanup may have already run while the user lookup was in flight.
      if (isCancelled) {
        void supabase.removeChannel(pending);
        return;
      }
      channel = pending;
    })();

    return () => {
      isCancelled = true;
      clearTimeout(fetchTimer);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [getEffectiveUser, fetchNotifications, supabase]);

  const unreadCount = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  const markAsRead = useCallback(
    async (id: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) return;

      const previous = notifications;
      // Optimistic: the reader is usually navigating away on the same click.
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));

      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', id)
        .eq('user_id', currentUser.id);

      if (error) {
        console.error('Error marking as read:', error);
        setNotifications(previous);
      }
    },
    [getEffectiveUser, notifications, supabase]
  );

  const markAllAsRead = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) return;
    try {
      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', currentUser.id)
        .eq('read', false);

      if (error) throw error;
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      console.error('Error marking all as read:', err);
    }
  }, [getEffectiveUser, supabase]);

  const clearAll = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) return;
    const { error } = await supabase.from('notifications').delete().eq('user_id', currentUser.id);
    if (!error) setNotifications([]);
  }, [getEffectiveUser, supabase]);

  const dismiss = useCallback(
    async (id: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) return;
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', id)
        .eq('user_id', currentUser.id);
      if (!error) setNotifications((prev) => prev.filter((item) => item.id !== id));
    },
    [getEffectiveUser, supabase]
  );

  return {
    notifications,
    unreadCount,
    isLoading,
    refresh: fetchNotifications,
    markAsRead,
    markAllAsRead,
    clearAll,
    dismiss,
  };
}
