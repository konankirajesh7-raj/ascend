'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bot,
  CalendarDays,
  ChevronDown,
  GraduationCap,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Link2,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  Settings,
  Target,
  TrendingUp,
  User as UserIcon,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/lib/hooks/useUser';
import { useWhatsAppConnected } from '@/components/whatsapp/useWhatsAppConnected';

const primaryLinks = [
  { href: '/dashboard', label: 'Today', icon: LayoutDashboard },
  { href: '/inbox', label: 'Inbox', icon: Inbox },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/coach', label: 'Coach', icon: Bot },
  { href: '/progress', label: 'Progress', icon: TrendingUp },
];

const moreLinks = [
  { href: '/badges', label: 'Badges', icon: Award },
  { href: '/profile', label: 'Profile & timetable', icon: GraduationCap },
  { href: '/connections', label: 'Connections', icon: Link2 },
  { href: '/help', label: 'Help', icon: HelpCircle },
  { href: '/settings', label: 'Settings', icon: Settings },
];

/** Keep the navigation badge aligned with the Inbox's "To review" statuses. */
export function useInboxReviewCount(userId: string | null, pathname: string) {
  const supabase = useMemo(() => createClient(), []);
  const [countForUser, setCountForUser] = useState<{ userId: string | null; count: number }>({
    userId: null,
    count: 0,
  });
  const count = countForUser.userId === userId ? countForUser.count : 0;

  useEffect(() => {
    let active = true;
    if (!userId) return;

    const loadCount = async () => {
      const { count: reviewCount, error } = await supabase
        .from('circulars')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .in('status', ['ready', 'processing', 'failed']);

      if (active && !error) setCountForUser({ userId, count: reviewCount ?? 0 });
    };

    void loadCount();
    const interval = window.setInterval(() => void loadCount(), 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [pathname, supabase, userId]);

  return count;
}

function isCurrentPath(pathname: string, href: string) {
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
}

export default function Sidebar() {
  const pathname = usePathname();
  const { signOut, user, profile } = useUser();
  const reviewCount = useInboxReviewCount(user?.id ?? null, pathname);
  const whatsappConnected = useWhatsAppConnected(user?.id ?? null);
  const visiblePrimaryLinks = whatsappConnected
    ? [
        ...primaryLinks.slice(0, 5),
        { href: '/whatsapp', label: 'Messages', icon: MessageCircle },
        ...primaryLinks.slice(5),
      ]
    : primaryLinks;
  const moreIsActive = moreLinks.some(({ href }) => isCurrentPath(pathname, href));
  const [moreOverride, setMoreOverride] = useState<{ pathname: string; open: boolean } | null>(null);
  const moreOpen = moreOverride?.pathname === pathname ? moreOverride.open : moreIsActive;

  const displayName = profile?.full_name ?? (user?.user_metadata?.full_name as string | undefined) ?? null;
  const avatarUrl =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null;

  return (
    <aside className="relative z-20 hidden w-64 shrink-0 flex-col justify-between border-r border-border bg-surface-2 p-5 md:flex">
      <div>
        <Link
          href="/dashboard"
          className="mb-8 flex items-center gap-2 text-xl font-extrabold tracking-wider text-fg"
        >
          <span className="bg-gradient-to-r from-primary to-info bg-clip-text text-transparent">
            ASCEND
          </span>
        </Link>

        <nav className="space-y-1.5" aria-label="Main navigation">
          {visiblePrimaryLinks.map(({ href, label, icon: Icon }) => {
            const active = isCurrentPath(pathname, href);
            const inboxLabel =
              label === 'Inbox' && reviewCount > 0
                ? `Inbox, ${reviewCount} ${reviewCount === 1 ? 'item needs' : 'items need'} review`
                : label;

            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                aria-label={inboxLabel}
                className={`flex min-h-11 items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm font-medium transition-all ${
                  active
                    ? 'border-primary/30 bg-primary/20 font-semibold text-fg'
                    : 'border-transparent text-muted hover:bg-surface-3 hover:text-fg'
                }`}
              >
                <Icon size={18} aria-hidden="true" className={active ? 'text-primary-ink' : 'text-muted'} />
                <span>{label}</span>
                {label === 'Inbox' && reviewCount > 0 && (
                  <span
                    aria-hidden="true"
                    className="ml-auto inline-flex min-h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white"
                  >
                    {reviewCount > 99 ? '99+' : reviewCount}
                  </span>
                )}
              </Link>
            );
          })}

          <div>
            <button
              type="button"
              aria-expanded={moreOpen}
              aria-controls={moreOpen ? 'sidebar-more-links' : undefined}
              onClick={() => setMoreOverride({ pathname, open: !moreOpen })}
              className={`flex min-h-11 w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-all ${
                moreIsActive
                  ? 'border-primary/30 bg-primary/20 font-semibold text-fg'
                  : 'border-transparent text-muted hover:bg-surface-3 hover:text-fg'
              }`}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
              <span>More</span>
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={`ml-auto transition-transform ${moreOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {moreOpen && (
              <div id="sidebar-more-links" className="ml-5 mt-1 space-y-1 border-l border-border pl-2">
                {moreLinks.map(({ href, label, icon: Icon }) => {
                  const active = isCurrentPath(pathname, href);
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm transition-colors ${
                        active
                          ? 'bg-primary/10 font-medium text-primary-ink'
                          : 'text-muted hover:bg-surface-3 hover:text-fg'
                      }`}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>{label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </nav>
      </div>

      <div className="space-y-2 border-t border-border pt-4">
        {user && (
          <div className="flex items-center gap-2 px-2 py-1">
            {avatarUrl ? (
              <Image
                // Google avatars come from lh3.googleusercontent.com, which is
                // not in images.remotePatterns yet — serve it as-is.
                unoptimized
                src={avatarUrl}
                alt=""
                width={28}
                height={28}
                className="h-7 w-7 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-muted">
                <UserIcon size={14} aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              {displayName && <p className="truncate text-xs font-medium text-fg-soft">{displayName}</p>}
              <p className="truncate text-[11px] text-muted">{user.email}</p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-muted transition-colors hover:bg-danger/10 hover:text-danger-ink"
        >
          <LogOut size={18} aria-hidden="true" />
          <span>Sign out</span>
        </button>
      </div>
    </aside>
  );
}
