'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Flag, MessageCircle, TrendingUp, Settings } from 'lucide-react';

export default function MobileNav() {
  const pathname = usePathname();
  const links = [{ href: '/dashboard', label: 'Home', Icon: Home }, { href: '/goals', label: 'Goals', Icon: Flag }, { href: '/coach', label: 'Coach', Icon: MessageCircle }, { href: '/progress', label: 'Progress', Icon: TrendingUp }, { href: '/settings', label: 'Settings', Icon: Settings }];
  return (
    <nav aria-label="Mobile navigation" className="fixed bottom-0 left-0 right-0 z-20 flex justify-around border-t border-white/10 bg-[#0D1117]/95 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden">
      {links.map(({ href, label, Icon }) => <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined} className={`flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] ${pathname === href ? 'text-cyan-300' : 'text-white/60'}`}><Icon size={19} aria-hidden="true" /><span>{label}</span></Link>)}
    </nav>
  );
}
