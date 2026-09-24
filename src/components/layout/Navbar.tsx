'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { User, Plus, LogOut, Settings as SettingsIcon, ChevronDown, GraduationCap, Sparkles, Search } from 'lucide-react';
import { useCaptureStore } from '@/stores/captureStore';
import { useSearchStore } from '@/stores/searchStore';
import NotificationBell from '@/components/notifications/NotificationBell';
import { useUser } from '@/lib/hooks/useUser';

export default function Navbar() {
  const { user, profile, signOut } = useUser();
  const showCapture = useCaptureStore((state) => state.show);
  const showSearch = useSearchStore((state) => state.show);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const displayName =
    profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Account';
  const avatarUrl =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null;

  useEffect(() => {
    if (!menuOpen) return;

    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };

    // pointerdown: iOS never fires mousedown for taps on plain page areas.
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="flex h-16 items-center justify-between border-b border-white/10 px-4 lg:px-8 bg-black/10 backdrop-blur-md">
      <div className="flex items-center gap-4">
        <span className="text-sm font-medium text-white/70 hidden sm:inline-block">
          Personal growth, elevated.
        </span>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={showSearch}
          aria-keyshortcuts="/"
          aria-label="Search your notices, tasks and documents"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs text-white/70 transition-all hover:bg-white/10 hover:text-white"
        >
          <Search size={15} />
          <kbd className="hidden rounded border border-white/15 px-1 font-sans text-[10px] text-white/50 lg:inline">/</kbd>
        </button>

        <button
          type="button"
          onClick={() => showCapture('type')}
          aria-keyshortcuts="Control+K"
          aria-label="Add tasks by typing, voice or photo"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#64FFDA]/40 bg-[#64FFDA]/10 px-3 text-xs font-semibold text-[#64FFDA] transition-all hover:bg-[#64FFDA]/20"
        >
          <Sparkles size={14} />
          <span className="hidden sm:inline">Add tasks</span>
          <kbd className="hidden rounded border border-[#64FFDA]/30 px-1 font-sans text-[10px] text-[#64FFDA]/70 lg:inline">Ctrl K</kbd>
        </button>

        <Link
          href="/goals/new"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary/20 border border-primary/40 px-3 text-xs font-semibold text-primary hover:bg-primary/30 transition-all"
        >
          <Plus size={14} />
          <span className="hidden sm:inline">New Goal</span>
        </Link>

        <NotificationBell />

        {/* Account menu — the only sign-out reachable below 768px, since the
            sidebar that holds the other one is hidden there. */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            className="flex min-h-11 items-center gap-2 rounded-xl bg-white/5 border border-white/10 px-2.5 text-xs font-medium text-white/80 hover:bg-white/10 hover:text-white transition-all"
          >
            {avatarUrl ? (
              <Image
                // next.config has no images.remotePatterns yet, and Google
                // avatars are already sized for this slot, so the optimizer is
                // skipped rather than made a deploy blocker.
                unoptimized
                src={avatarUrl}
                alt=""
                width={24}
                height={24}
                className="h-6 w-6 rounded-full object-cover"
              />
            ) : (
              <User size={14} className="text-purple-400" />
            )}
            <span className="max-w-[120px] truncate">{displayName}</span>
            <ChevronDown size={13} className={menuOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
          </button>

          {menuOpen && (
            <div
              role="menu"
              aria-label="Account"
              className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#151b27] shadow-2xl"
            >
              <div className="border-b border-white/10 px-3 py-2.5">
                <p className="truncate text-sm font-medium text-white">{displayName}</p>
                {user?.email && (
                  <p className="truncate text-[11px] text-white/45">{user.email}</p>
                )}
              </div>

              <Link
                href="/profile"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center gap-2 px-3 text-sm text-white/75 hover:bg-white/10 hover:text-white transition-colors"
              >
                <GraduationCap size={15} />
                My profile
              </Link>

              <Link
                href="/settings"
                role="menuitem"
                onClick={() => setMenuOpen(false)}
                className="flex min-h-11 items-center gap-2 px-3 text-sm text-white/75 hover:bg-white/10 hover:text-white transition-colors"
              >
                <SettingsIcon size={15} />
                Settings
              </Link>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  void signOut();
                }}
                className="flex w-full min-h-11 items-center gap-2 px-3 text-sm text-white/75 hover:bg-red-500/10 hover:text-red-300 transition-colors"
              >
                <LogOut size={15} />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
