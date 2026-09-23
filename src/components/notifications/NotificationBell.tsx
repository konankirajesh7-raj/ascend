'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import { groupNotifications, notificationHref } from '@/components/notifications/notificationHref';
import { toastError, toastSuccess } from '@/components/ui/toast';

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { notifications, unreadCount, isLoading, markAsRead, markAllAsRead, clearAll } =
    useNotifications();
  const { permission, subscribed, isPending, subscribe, unsubscribe } = usePushNotifications();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    // pointerdown, not mousedown: iOS only synthesises mouse events for
    // elements it considers clickable, so taps on plain page areas never
    // closed the panel.
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const groups = groupNotifications(notifications);

  return (
    <div className="relative" ref={containerRef}>
      <button
        aria-label="Notifications"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white"
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        // A fixed 320px panel anchored to the bell ran off the left edge of
        // phones (the account menu sits to its right). On small screens it
        // spans the viewport with margins instead.
        <div className="fixed inset-x-3 top-16 z-30 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-xl border border-white/10 bg-[#151b27] p-3 shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-80">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Notifications</h2>
            <div className="flex gap-1">
              <button
                aria-label="Mark all read"
                title="Mark all read"
                disabled={unreadCount === 0}
                onClick={() => void markAllAsRead()}
                className="rounded p-1 text-white/50 hover:bg-white/10 disabled:opacity-30"
              >
                <CheckCheck size={15} />
              </button>
              <button
                aria-label="Clear notifications"
                title="Clear all"
                disabled={notifications.length === 0}
                onClick={() => void clearAll()}
                className="rounded p-1 text-white/50 hover:bg-white/10 disabled:opacity-30"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>

          <button
            className="mb-2 min-h-11 w-full rounded-lg bg-white/5 p-2 text-left text-xs text-white/60 hover:bg-white/10 disabled:opacity-60"
            disabled={isPending}
            onClick={async () => {
              const result = subscribed ? await unsubscribe() : await subscribe();
              if (result.ok) {
                toastSuccess(subscribed ? 'Notifications turned off on this device.' : 'Notifications are on.');
              } else {
                toastError(result.reason);
              }
            }}
          >
            {isPending
              ? 'Working…'
              : subscribed
                ? 'Turn off notifications on this device'
                : permission === 'unsupported'
                  ? 'How to get notifications here'
                  : 'Turn on push notifications'}
          </button>

          {isLoading ? (
            <p className="py-5 text-center text-sm text-white/50">Loading…</p>
          ) : groups.length === 0 ? (
            <p className="py-5 text-center text-sm text-white/50">You&apos;re all caught up.</p>
          ) : (
            <div className="max-h-80 space-y-3 overflow-y-auto">
              {groups.map((group) => (
                <div key={group.key}>
                  <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-white/35">
                    {group.label}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((notification) => (
                      <button
                        key={notification.id}
                        onClick={() => {
                          void markAsRead(notification.id);
                          setOpen(false);
                          router.push(notificationHref(notification));
                        }}
                        className={`w-full rounded-lg p-2 text-left transition-colors hover:bg-white/10 ${
                          notification.read ? 'opacity-60' : 'bg-[#6C63FF]/10'
                        }`}
                      >
                        <p className="text-sm font-medium">{notification.title}</p>
                        <p className="text-xs text-white/60">{notification.body}</p>
                        <p className="mt-0.5 text-[10px] text-white/35">
                          {formatDistanceToNow(new Date(notification.created_at), {
                            addSuffix: true,
                          })}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
