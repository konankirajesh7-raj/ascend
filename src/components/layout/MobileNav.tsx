'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import { Home, Flag, MessageCircle, TrendingUp, Inbox } from 'lucide-react';
import { useNotifications } from '@/lib/hooks/useNotifications';

const links = [
  { href: '/dashboard', label: 'Home', Icon: Home },
  // College notices are the core flow; Settings lives in the avatar menu.
  { href: '/inbox', label: 'Notices', Icon: Inbox },
  { href: '/goals', label: 'Goals', Icon: Flag },
  { href: '/coach', label: 'Coach', Icon: MessageCircle },
  { href: '/progress', label: 'Progress', Icon: TrendingUp },
];

export default function MobileNav() {
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const { notifications } = useNotifications();

  // The coach badge counts unread check-ins, which is what the user would go
  // to /coach to read.
  const coachUnread = notifications.filter(
    (notification) => !notification.read && notification.type === 'coach_check_in'
  ).length;

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-20 flex justify-around border-t border-white/10 bg-[#0D1117]/95 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden"
    >
      {links.map(({ href, label, Icon }) => {
        const isActive = pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
        const showBadge = href === '/coach' && coachUnread > 0;

        return (
          <Link
            key={href}
            href={href}
            aria-current={isActive ? 'page' : undefined}
            className={`relative flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] transition-colors ${
              isActive ? 'text-cyan-300' : 'text-white/60'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId="mobilenav-active"
                aria-hidden="true"
                className="absolute inset-0 rounded-xl border border-cyan-300/25 bg-cyan-300/10"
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
                fill={isActive ? 'currentColor' : 'none'}
                fillOpacity={isActive ? 0.25 : 0}
                strokeWidth={isActive ? 2.25 : 1.75}
              />
              {showBadge && (
                <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-red-500 px-1 text-center text-[10px] font-semibold leading-4 text-white">
                  {coachUnread > 9 ? '9+' : coachUnread}
                </span>
              )}
            </span>

            <span className="relative">{label}</span>

            {showBadge && (
              <span className="sr-only">
                {coachUnread} unread coach {coachUnread === 1 ? 'message' : 'messages'}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
