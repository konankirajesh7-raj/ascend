'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Target,
  Bot,
  TrendingUp,
  Award,
  Settings,
  LogOut,
} from 'lucide-react';
import { useUser } from '@/lib/hooks/useUser';

const navLinks = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/goals', label: 'Goals', icon: Target },
  { href: '/coach', label: 'AI Coach', icon: Bot },
  { href: '/progress', label: 'Progress', icon: TrendingUp },
  { href: '/badges', label: 'Badges', icon: Award },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { signOut, user } = useUser();

  return (
    <aside className="hidden md:flex w-64 shrink-0 flex-col border-r border-white/10 bg-black/30 p-5 justify-between">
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
                className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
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
          <div className="px-3 py-1 text-xs text-white/50 truncate">
            {user.email}
          </div>
        )}
        <button
          type="button"
          onClick={() => void signOut()}
          className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium text-white/60 hover:bg-red-500/10 hover:text-red-300 transition-colors"
        >
          <LogOut size={18} />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
}
