'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';

function base64ToBytes(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  return Uint8Array.from(
    atob((value + padding).replace(/-/g, '+').replace(/_/g, '/')),
    (char) => char.charCodeAt(0)
  );
}

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  const supabase = createClient();
  const { user, setUser } = useAuthStore();

  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  useEffect(() => {
    let isCancelled = false;

    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      queueMicrotask(() => setPermission('unsupported'));
      return;
    }

    queueMicrotask(() => setPermission(Notification.permission));

    void (async () => {
      const currentUser = await getEffectiveUser();
      if (!currentUser || isCancelled) {
        if (!currentUser && !isCancelled) setSubscribed(false);
        return;
      }

      try {
        const registration = await navigator.serviceWorker.ready;
        const value = await registration.pushManager.getSubscription();
        if (!isCancelled) {
          setSubscribed(Boolean(value));
        }
      } catch {
        if (!isCancelled) setSubscribed(false);
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, [getEffectiveUser]);

  const subscribe = useCallback(async () => {
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key || permission === 'unsupported') return false;

    const currentUser = await getEffectiveUser();
    if (!currentUser) return false;

    const nextPermission = await Notification.requestPermission();
    setPermission(nextPermission);
    if (nextPermission !== 'granted') return false;

    // register() resolves as soon as the registration exists — the worker may
    // still be installing, with registration.active === null. Subscribing then
    // throws "AbortError: no active Service Worker". navigator.serviceWorker
    // .ready is the one that waits for an *active* worker.
    await navigator.serviceWorker.register('/sw.js');
    const registration = await navigator.serviceWorker.ready;

    const existing = await registration.pushManager.getSubscription();
    const value =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64ToBytes(key),
      }));

    const response = await fetch('/api/notifications/subscribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value.toJSON()),
    });

    if (!response.ok) {
      throw new Error('Unable to save push subscription');
    }

    setSubscribed(true);
    return true;
  }, [getEffectiveUser, permission]);

  const unsubscribe = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) return;

    const registration = await navigator.serviceWorker.ready;
    const value = await registration.pushManager.getSubscription();
    if (!value) {
      setSubscribed(false);
      return;
    }

    try {
      await fetch('/api/notifications/subscribe', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: value.endpoint }),
      });
    } finally {
      await value.unsubscribe();
      setSubscribed(false);
    }
  }, [getEffectiveUser]);

  return { permission, subscribed, subscribe, unsubscribe };
}
