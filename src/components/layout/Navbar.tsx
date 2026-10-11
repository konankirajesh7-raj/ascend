'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useState } from 'react';
import { User, Plus, LogOut, Settings as SettingsIcon, ChevronDown, GraduationCap, Sparkles, Search } from 'lucide-react';
import { useCaptureStore } from '@/stores/captureStore';
import { useSearchStore } from '@/stores/searchStore';
import NotificationBell from '@/components/notifications/NotificationBell';
import Popover from '@/components/ui/Popover';
import ThemeToggle from '@/components/theme/ThemeToggle';
import { useUser } from '@/lib/hooks/useUser';

const menuItem =
  'flex min-h-11 w-full items-center gap-2 px-3 text-sm text-fg-soft transition-colors hover:bg-surface-2 hover:text-fg';

export default function Navbar() {
  const { user, profile, signOut } = useUser();
  const showCapture = useCaptureStore((state) => state.show);
  const showSearch = useSearchStore((state) => state.show);
  const [menuOpen, setMenuOpen] = useState(false);

  const displayName =
    profile?.full_name || user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Account';
  const avatarUrl =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null;

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-surface px-4 lg:px-8">
      <div className="flex items-center gap-4">
        <span className="hidden text-sm font-medium text-muted sm:inline-block">
          Personal growth, elevated.
        </span>
      </div>

      <div className="flex items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={showSearch}
          aria-keyshortcuts="/"
          aria-label="Search your notices, tasks and documents"
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs text-fg-soft transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <Search size={15} />
          <kbd className="hidden rounded border border-border px-1 font-sans text-[10px] text-muted lg:inline">/</kbd>
        </button>

        <button
          type="button"
          onClick={() => showCapture('type')}
          aria-keyshortcuts="Control+K"
          aria-label="Add tasks by typing, voice or photo"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-white shadow-card transition-colors hover:bg-primary-hover"
        >
          <Sparkles size={14} />
          <span className="hidden sm:inline">Add tasks</span>
          <kbd className="hidden rounded border border-white/30 px-1 font-sans text-[10px] text-white/80 lg:inline">Ctrl K</kbd>
        </button>

        <Link
          href="/goals/new"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg-soft transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <Plus size={14} />
          <span className="hidden sm:inline">New Goal</span>
        </Link>

        <NotificationBell />

        {/* Account menu — the only sign-out reachable below 768px, since the
            sidebar that holds the other one is hidden there. */}
        <Popover
          open={menuOpen}
          onOpenChange={setMenuOpen}
          role="menu"
          aria-label="Account"
          className="w-60"
          trigger={(props) => (
            <button
              {...props}
              type="button"
              aria-label="Account menu"
              className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-2.5 text-xs font-medium text-fg-soft transition-colors hover:bg-surface-2 hover:text-fg"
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
                <User size={14} className="text-primary-ink" />
              )}
              <span className="hidden max-w-[120px] truncate sm:inline">{displayName}</span>
              <ChevronDown size={13} className={menuOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </button>
          )}
        >
          <div className="border-b border-border px-3 py-2.5">
            <p className="truncate text-sm font-medium text-fg">{displayName}</p>
            {user?.email && <p className="truncate text-[11px] text-muted">{user.email}</p>}
          </div>

          <Link href="/profile" role="menuitem" onClick={() => setMenuOpen(false)} className={menuItem}>
            <GraduationCap size={15} />
            My profile
          </Link>

          <Link href="/settings" role="menuitem" onClick={() => setMenuOpen(false)} className={menuItem}>
            <SettingsIcon size={15} />
            Settings
          </Link>

          <div className="border-t border-border px-3 py-2.5">
            <p className="mb-1.5 text-[11px] font-medium text-muted">Appearance</p>
            <ThemeToggle className="w-full" />
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void signOut();
            }}
            className={`${menuItem} border-t border-border hover:bg-danger/10 hover:text-danger-ink`}
          >
            <LogOut size={15} />
            Sign out
          </button>
        </Popover>
      </div>
    </header>
  );
}
