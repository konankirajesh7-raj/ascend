'use client';

import React, { Suspense } from 'react';
import dynamic from 'next/dynamic';
import Sidebar from '@/components/layout/Sidebar';
import Navbar from '@/components/layout/Navbar';
import MobileNav from '@/components/layout/MobileNav';
import KeyboardShortcuts from '@/components/layout/KeyboardShortcuts';
import CelebrationLayer from '@/components/layout/CelebrationLayer';
import CaptureBar from '@/components/capture/CaptureBar';
import SearchPalette from '@/components/search/SearchPalette';
import { useUser } from '@/lib/hooks/useUser';

// Keeps Three.js out of the shared dashboard chunk (plan P7-15/P7-18).
const DashboardAmbient = dynamic(() => import('@/components/three/DashboardAmbient'), {
  ssr: false,
});

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Eagerly initialize user authentication state across all dashboard pages
  useUser();

  return (
    <div className="flex h-dvh overflow-hidden bg-[#0D1117] text-white">
      {/* 3D Background */}
      <div className="fixed inset-0 z-0 pointer-events-none opacity-40">
        <Suspense fallback={null}>
          <DashboardAmbient />
        </Suspense>
      </div>

      <Sidebar />
      <MobileNav />
      <KeyboardShortcuts />
      <CelebrationLayer />
      <CaptureBar />
      <SearchPalette />

      <main 
        className="flex-1 flex flex-col min-w-0 h-dvh overflow-y-auto relative z-10"
      >
        <Navbar />
        <div className="p-4 pb-24 lg:p-8 lg:pb-8 w-full max-w-7xl mx-auto">
          {children}
        </div>
      </main>
    </div>
  );
}