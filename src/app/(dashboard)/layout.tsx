'use client';

import React, { Suspense } from 'react';
import Sidebar from '@/components/layout/Sidebar';
import Navbar from '@/components/layout/Navbar';
import MobileNav from '@/components/layout/MobileNav';
import DashboardAmbient from '@/components/three/DashboardAmbient';
import { useUser } from '@/lib/hooks/useUser';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Eagerly initialize user authentication state across all dashboard pages
  useUser();

  return (
    <div className="flex h-screen overflow-hidden bg-[#0D1117] text-white">
      {/* 3D Background */}
      <div className="fixed inset-0 z-0 pointer-events-none opacity-40">
        <Suspense fallback={null}>
          <DashboardAmbient />
        </Suspense>
      </div>

      <Sidebar />
      <MobileNav />

      <main 
        className="flex-1 flex flex-col min-w-0 h-screen overflow-y-auto relative z-10"
      >
        <Navbar />
        <div className="p-4 pb-24 lg:p-8 lg:pb-8 w-full max-w-7xl mx-auto">
          {children}
        </div>
      </main>
    </div>
  );
}