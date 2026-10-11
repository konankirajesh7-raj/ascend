'use client';

import React from 'react';
import Sidebar from '@/components/layout/Sidebar';
import Navbar from '@/components/layout/Navbar';
import MobileNav from '@/components/layout/MobileNav';
import KeyboardShortcuts from '@/components/layout/KeyboardShortcuts';
import CelebrationLayer from '@/components/layout/CelebrationLayer';
import CaptureBar from '@/components/capture/CaptureBar';
import SearchPalette from '@/components/search/SearchPalette';
import { useUser } from '@/lib/hooks/useUser';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Eagerly initialize user authentication state across all dashboard pages
  useUser();

  return (
    <div className="flex h-dvh overflow-hidden bg-bg text-fg">
      <Sidebar />
      <MobileNav />
      <KeyboardShortcuts />
      <CelebrationLayer />
      <CaptureBar />
      <SearchPalette />

      <main className="flex h-dvh min-w-0 flex-1 flex-col overflow-y-auto">
        <Navbar />
        <div className="mx-auto w-full max-w-7xl p-4 pb-24 lg:p-8 lg:pb-8">
          {children}
        </div>
      </main>
    </div>
  );
}
