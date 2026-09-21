'use client';

import Link from 'next/link';
import { User, Plus } from 'lucide-react';
import NotificationBell from '@/components/notifications/NotificationBell';
import { useUser } from '@/lib/hooks/useUser';

export default function Navbar() {
  const { user, profile } = useUser();
  const displayName = profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Account';

  return (
    <header className="flex h-16 items-center justify-between border-b border-white/10 px-4 lg:px-8 bg-black/10 backdrop-blur-md">
      <div className="flex items-center gap-4">
        <span className="text-sm font-medium text-white/70 hidden sm:inline-block">
          Personal growth, elevated.
        </span>
      </div>

      <div className="flex items-center gap-3">
        <Link
          href="/goals/new"
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary/20 border border-primary/40 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/30 transition-all"
        >
          <Plus size={14} />
          <span className="hidden sm:inline">New Goal</span>
        </Link>

        <NotificationBell />

        <Link
          href="/settings"
          className="flex items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-all"
        >
          <User size={14} className="text-purple-400" />
          <span className="max-w-[120px] truncate">{displayName}</span>
        </Link>
      </div>
    </header>
  );
}
