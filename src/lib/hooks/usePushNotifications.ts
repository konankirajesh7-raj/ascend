'use client';

import { useCallback, useEffect, useState } from 'react';

function base64ToBytes(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob((value + padding).replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
}

export function usePushNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [subscribed, setSubscribed] = useState(false);
  useEffect(() => {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
      queueMicrotask(() => setPermission('unsupported')); return;
    }
    queueMicrotask(() => setPermission(Notification.permission));
    void navigator.serviceWorker.ready.then((registration) => registration.pushManager.getSubscription().then((value) => setSubscribed(Boolean(value))));
  }, []);

  const subscribe = useCallback(async () => {
    const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!key || permission === 'unsupported') return false;
    const nextPermission = await Notification.requestPermission();
    setPermission(nextPermission);
    if (nextPermission !== 'granted') return false;
    const registration = await navigator.serviceWorker.register('/sw.js');
    const value = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(key) });
    const response = await fetch('/api/notifications/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value.toJSON()) });
    if (!response.ok) throw new Error('Unable to save push subscription');
    setSubscribed(true); return true;
  }, [permission]);

  const unsubscribe = useCallback(async () => {
    const registration = await navigator.serviceWorker.ready;
    const value = await registration.pushManager.getSubscription();
    if (!value) return;
    await fetch('/api/notifications/subscribe', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: value.endpoint }) });
    await value.unsubscribe(); setSubscribed(false);
  }, []);

  return { permission, subscribed, subscribe, unsubscribe };
}
