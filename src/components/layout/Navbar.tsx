'use client';

import Link from 'next/link';
import NotificationBell from '@/components/notifications/NotificationBell';

export default function Navbar() {
  return (
    <header className="flex h-16 items-center justify-between border-b border-white/10 px-4 lg:px-8">
      <span className="text-sm text-white/60">Personal growth, elevated.</span>
      <div className="flex items-center gap-3"><NotificationBell /><Link href="/profile" className="text-sm text-white/70 hover:text-white">Profile</Link></div>
    </header>
  );
}
