'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  Bot,
  CalendarDays,
  Flag,
  GraduationCap,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Settings,
  TrendingUp,
  X,
} from 'lucide-react';
import { useUser } from '@/lib/hooks/useUser';
import { useInboxReviewCount } from '@/components/layout/Sidebar';
import { useWhatsAppConnected } from '@/components/whatsapp/useWhatsAppConnected';

const links = [
  { href: '/dashboard', label: 'Today', Icon: LayoutDashboard },
  { href: '/inbox', label: 'Inbox', Icon: Inbox },
  { href: '/calendar', label: 'Calendar', Icon: CalendarDays },
  { href: '/coach', label: 'Coach', Icon: Bot },
];

const moreLinks = [
  { href: '/goals', label: 'Goals', Icon: Flag },
  { href: '/progress', label: 'Progress', Icon: TrendingUp },
  { href: '/badges', label: 'Badges', Icon: Award },
  { href: '/profile', label: 'Profile & timetable', Icon: GraduationCap },
  { href: '/connections', label: 'Connections', Icon: Link2 },
  { href: '/help', label: 'Help', Icon: HelpCircle },
  { href: '/settings', label: 'Settings', Icon: Settings },
];

function isCurrentPath(pathname: string, href: string) {
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
}

export default function MobileNav() {
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const { user } = useUser();
  const reviewCount = useInboxReviewCount(user?.id ?? null, pathname);
  const whatsappConnected = useWhatsAppConnected(user?.id ?? null);
  const visibleMoreLinks = whatsappConnected
    ? [
        ...moreLinks.slice(0, 2),
        { href: '/whatsapp', label: 'Messages', Icon: MessageCircle },
        ...moreLinks.slice(2),
      ]
    : moreLinks;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;

    const dialog = dialogRef.current;
    const returnFocusTo = moreButtonRef.current;
    const frame = window.requestAnimationFrame(() => {
      dialog?.querySelector<HTMLElement>('a[href], button:not([disabled])')?.focus();
    });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMoreOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !dialog) return;

      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      );
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      returnFocusTo?.focus();
    };
  }, [moreOpen]);

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-20 flex justify-around border-t border-border bg-bg/95 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
      >
        {links.map(({ href, label, Icon }) => {
          const active = isCurrentPath(pathname, href);
          const showBadge = href === '/inbox' && reviewCount > 0;

          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              aria-label={
                showBadge
                  ? `Inbox, ${reviewCount} ${reviewCount === 1 ? 'item needs' : 'items need'} review`
                  : label
              }
              className={`relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors ${
                active ? 'text-info-ink' : 'text-muted'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="mobilenav-active"
                  aria-hidden="true"
                  className="absolute inset-0 rounded-xl border border-info/25 bg-info/10"
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 380, damping: 32 }
                  }
                />
              )}

              <span className="relative">
                <Icon
                  size={19}
                  aria-hidden="true"
                  fill={active ? 'currentColor' : 'none'}
                  fillOpacity={active ? 0.2 : 0}
                  strokeWidth={active ? 2.25 : 1.75}
                />
                {showBadge && (
                  <span
                    aria-hidden="true"
                    className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] font-semibold leading-4 text-white"
                  >
                    {reviewCount > 99 ? '99+' : reviewCount}
                  </span>
                )}
              </span>
              <span className="relative">{label}</span>
            </Link>
          );
        })}

        <button
          ref={moreButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? 'mobile-more-sheet' : undefined}
          onClick={() => setMoreOpen(true)}
          className={`relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors ${
            moreOpen || visibleMoreLinks.some(({ href }) => isCurrentPath(pathname, href))
              ? 'text-info-ink'
              : 'text-muted'
          }`}
        >
          <MoreHorizontal size={19} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>

      {moreOpen && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-label="Close More menu"
            onClick={() => setMoreOpen(false)}
            className="fixed inset-0 z-40 bg-overlay md:hidden"
          />
          <motion.div
            ref={dialogRef}
            id="mobile-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="mobile-more-title"
            initial={reducedMotion ? false : { y: 18, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 340, damping: 32 }}
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border border-border bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl md:hidden"
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 id="mobile-more-title" className="text-base font-semibold text-fg">More</h2>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close More menu"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted hover:bg-surface-3 hover:text-fg"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="More pages" className="grid grid-cols-2 gap-2">
              {visibleMoreLinks.map(({ href, label, Icon }) => {
                const active = isCurrentPath(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMoreOpen(false)}
                    className={`flex min-h-12 items-center gap-2.5 rounded-xl border px-3 text-sm transition-colors ${
                      active
                        ? 'border-primary/30 bg-primary/10 font-medium text-primary-ink'
                        : 'border-border text-fg-soft hover:bg-surface-2 hover:text-fg'
                    }`}
                  >
                    <Icon size={17} aria-hidden="true" />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </motion.div>
        </>
      )}
    </>
  );
}
