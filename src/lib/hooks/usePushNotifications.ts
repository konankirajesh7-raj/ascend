'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore, type UserProfile } from '@/stores/authStore';

function base64ToBytes(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  return Uint8Array.from(
    atob((value + padding).replace(/-/g, '+').replace(/_/g, '/')),
    (char) => char.charCodeAt(0)
  );
}

/** Never throws: every failure comes back as a sentence the UI can show. */
export type PushResult = { ok: true } | { ok: false; reason: string };

function isIosBrowserTab() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const installed = window.matchMedia('(display-mode: standalone)').matches;
  return ios && !installed;
}

const IOS_HINT =
  'On iPhone, notifications only work from the installed app: tap Share → Add to Home Screen, open ASCEND from there, then turn them on.';

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  const [isPending, setIsPending] = useState(false);
  const supabase = createClient();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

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
      try {
        // getRegistration() resolves immediately; `ready` would wait forever
        // on a device where the worker was never registered.
        const registration = await navigator.serviceWorker.getRegistration();
        const value = registration ? await registration.pushManager.getSubscription() : null;
        if (!isCancelled) setSubscribed(Boolean(value));
      } catch {
        if (!isCancelled) setSubscribed(false);
      }
    })();

    return () => {
      isCancelled = true;
    };
  }, []);

  /** Account-wide "I want push" flag, read by the notification dispatcher. */
  const setAccountPushFlag = useCallback(
    async (userId: string, enabled: boolean) => {
      const { profile, setProfile } = useAuthStore.getState();
      const current = (profile?.notification_preferences ?? {}) as Record<string, unknown>;
      if (current.push === enabled) return;
      const next = { ...current, push: enabled };
      const { data, error } = await supabase
        .from('profiles')
        .update({ notification_preferences: next })
        .eq('id', userId)
        .select()
        .single();
      if (!error && data) setProfile(data as UserProfile);
    },
    [supabase],
  );

  const subscribe = useCallback(async (): Promise<PushResult> => {
    if (permission === 'unsupported' || !('Notification' in window)) {
      return {
        ok: false,
        reason: isIosBrowserTab() ? IOS_HINT : "This browser can't receive push notifications.",
      };
    }

    // Must be the first await. Safari and Firefox only show the prompt while
    // the tap's user activation is still live; awaiting anything before this
    // (the old code looked up the user first) silently consumed it.
    const permissionRequest = Notification.requestPermission();

    setIsPending(true);
    try {
      const nextPermission = await permissionRequest;
      setPermission(nextPermission);
      if (nextPermission !== 'granted') {
        return {
          ok: false,
          reason:
            nextPermission === 'denied'
              ? 'Notifications are blocked for this site. Allow them in your browser settings, then try again.'
              : 'Notification permission was not granted.',
        };
      }

      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) return { ok: false, reason: "Push isn't configured on the server yet." };

      const currentUser = await getEffectiveUser();
      if (!currentUser) return { ok: false, reason: 'Sign in again to turn on notifications.' };

      // register() resolves while the worker may still be installing;
      // subscribing then fails with "no active Service Worker". `ready`
      // waits for an active one.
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
        return { ok: false, reason: "Couldn't save this device. Try again in a moment." };
      }

      // Turning push on anywhere means the user wants it; the dispatcher
      // suppresses everything while this flag is false.
      await setAccountPushFlag(currentUser.id, true);
      setSubscribed(true);
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      return {
        ok: false,
        reason: /service worker/i.test(message)
          ? "Couldn't start the notification service. Reload the page and try again."
          : "Couldn't turn on notifications. Try again in a moment.",
      };
    } finally {
      setIsPending(false);
    }
  }, [getEffectiveUser, permission, setAccountPushFlag]);

  /**
   * Removes only this device's subscription. The account-wide flag is left
   * on: the user may still want notifications on their other devices.
   */
  const unsubscribe = useCallback(async (): Promise<PushResult> => {
    setIsPending(true);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const value = registration ? await registration.pushManager.getSubscription() : null;
      if (!value) {
        setSubscribed(false);
        return { ok: true };
      }

      await fetch('/api/notifications/subscribe', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ endpoint: value.endpoint }),
      }).catch(() => undefined);

      await value.unsubscribe();
      setSubscribed(false);
      return { ok: true };
    } catch {
      return { ok: false, reason: "Couldn't turn off notifications on this device." };
    } finally {
      setIsPending(false);
    }
  }, []);

  return { permission, subscribed, isPending, subscribe, unsubscribe };
}
