'use client';

import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNotifications } from '@/lib/hooks/useNotifications';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { notifications, unreadCount, isLoading, markAsRead, markAllAsRead, clearAll } = useNotifications();
  const { permission, subscribed, subscribe, unsubscribe } = usePushNotifications();
  return <div className="relative">
    <button aria-label="Notifications" onClick={() => setOpen((value) => !value)} className="relative rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white">
      <Bell size={19} />{unreadCount > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] text-white">{unreadCount > 9 ? '9+' : unreadCount}</span>}
    </button>
    {open && <div className="absolute right-0 top-11 z-30 w-80 rounded-xl border border-white/10 bg-[#151b27] p-3 shadow-2xl">
      <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Notifications</h2><div className="flex gap-1"><button aria-label="Mark all read" onClick={() => void markAllAsRead()} className="rounded p-1 text-white/50 hover:bg-white/10"><CheckCheck size={15} /></button><button aria-label="Clear notifications" onClick={() => void clearAll()} className="rounded p-1 text-white/50 hover:bg-white/10"><Trash2 size={15} /></button></div></div>
      {permission !== 'unsupported' && <button className="mb-2 w-full rounded-lg bg-white/5 p-2 text-left text-xs text-white/60 hover:bg-white/10" onClick={() => void (subscribed ? unsubscribe() : subscribe())}>{subscribed ? 'Disable push notifications' : 'Enable push notifications'}</button>}
      {isLoading ? <p className="py-5 text-center text-sm text-white/50">Loading…</p> : notifications.length === 0 ? <p className="py-5 text-center text-sm text-white/50">You&apos;re all caught up.</p> : <div className="max-h-80 space-y-1 overflow-y-auto">{notifications.map((notification) => <button key={notification.id} onClick={() => void markAsRead(notification.id)} className={`w-full rounded-lg p-2 text-left ${notification.read ? 'opacity-60' : 'bg-primary/10'}`}><p className="text-sm font-medium">{notification.title}</p><p className="text-xs text-white/60">{notification.body}</p></button>)}</div>}
    </div>}
  </div>;
}
