'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Target,
  Bot,
  TrendingUp,
  Award,
  Settings,
  GraduationCap,
  Inbox,
  CalendarDays,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { useUser } from '@/lib/hooks/useUser';

const navLinks = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/inbox', label: 'Notices', icon: Inbox },
  { href: '/calendar', label: 'Calendar', icon: CalendarDays },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/coach', label: 'AI Coach', icon: Bot },
  { href: '/progress', label: 'Progress', icon: TrendingUp },
  { href: '/badges', label: 'Badges', icon: Award },
  { href: '/profile', label: 'My profile', icon: GraduationCap },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { signOut, user, profile } = useUser();

  const displayName = profile?.full_name ?? (user?.user_metadata?.full_name as string | undefined) ?? null;
  const avatarUrl =
    profile?.avatar_url ?? (user?.user_metadata?.avatar_url as string | undefined) ?? null;

  return (
    <aside className="relative z-20 hidden md:flex w-64 shrink-0 flex-col border-r border-white/10 bg-black/30 p-5 justify-between">
      <div>
        <Link
          href="/dashboard"
          className="mb-8 flex items-center gap-2 text-xl font-extrabold tracking-wider text-white"
        >
          <span className="bg-gradient-to-r from-[#6C63FF] to-[#00D4FF] bg-clip-text text-transparent">
            ASCEND
          </span>
        </Link>

        <nav className="space-y-1.5" aria-label="Main Navigation">
          {navLinks.map(({ href, label, icon: Icon }) => {
            const isActive =
              pathname === href || (href !== '/dashboard' && pathname.startsWith(href));

            return (
              <Link
                key={href}
                href={href}
                className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-[#6C63FF]/20 text-white font-semibold border border-[#6C63FF]/30 shadow-[0_0_15px_rgba(108,99,255,0.2)]'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon size={18} className={isActive ? 'text-[#6C63FF]' : 'text-white/60'} />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="pt-4 border-t border-white/10 space-y-2">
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
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/60">
                <UserIcon size={14} />
              </span>
            )}
            <div className="min-w-0">
              {displayName && (
                <p className="truncate text-xs font-medium text-white/80">{displayName}</p>
              )}
              <p className="truncate text-[11px] text-white/45">{user.email}</p>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-white/60 hover:bg-red-500/10 hover:text-red-300 transition-colors"
        >
          <LogOut size={18} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
