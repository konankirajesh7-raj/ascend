'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import Popover from '@/components/ui/Popover';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import { groupNotifications, notificationHref } from '@/components/notifications/notificationHref';
import { toastError, toastSuccess } from '@/components/ui/toast';

export default function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { notifications, unreadCount, isLoading, markAsRead, markAllAsRead, clearAll } =
    useNotifications();
  const { permission, subscribed, isPending, subscribe, unsubscribe } = usePushNotifications();

  const groups = groupNotifications(notifications);

  return (
    // The panel lives in a portal (Popover): inside the header it was painted
    // under the dashboard cards, and on phones it ran off the left edge.
    <Popover
      open={open}
      onOpenChange={setOpen}
      aria-label="Notifications"
      className="w-80 p-3"
      trigger={(props) => (
        <button
          {...props}
          type="button"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
          className="relative flex h-11 w-11 items-center justify-center rounded-full text-fg-soft hover:bg-surface-3 hover:text-fg"
        >
          <Bell size={19} />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>
      )}
    >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">Notifications</h2>
            <div className="flex gap-1">
              <button
                aria-label="Mark all read"
                title="Mark all read"
                disabled={unreadCount === 0}
                onClick={() => void markAllAsRead()}
                className="rounded p-1 text-muted hover:bg-surface-3 disabled:opacity-30"
              >
                <CheckCheck size={15} />
              </button>
              <button
                aria-label="Clear notifications"
                title="Clear all"
                disabled={notifications.length === 0}
                onClick={() => void clearAll()}
                className="rounded p-1 text-muted hover:bg-surface-3 disabled:opacity-30"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>

          <button
            className="mb-2 min-h-11 w-full rounded-lg bg-surface-2 p-2 text-left text-xs text-muted hover:bg-surface-3 disabled:opacity-60"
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
            <p className="py-5 text-center text-sm text-muted">Loading…</p>
          ) : groups.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted">You&apos;re all caught up.</p>
          ) : (
            <div className="max-h-80 space-y-3 overflow-y-auto">
              {groups.map((group) => (
                <div key={group.key}>
                  <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-wider text-subtle">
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
                        className={`w-full rounded-lg p-2 text-left transition-colors hover:bg-surface-3 ${
                          notification.read ? 'opacity-60' : 'bg-primary/10'
                        }`}
                      >
                        <p className="text-sm font-medium">{notification.title}</p>
                        <p className="text-xs text-muted">{notification.body}</p>
                        <p className="mt-0.5 text-[10px] text-subtle">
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
    </Popover>
  );
}
