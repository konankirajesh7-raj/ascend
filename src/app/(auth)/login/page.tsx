'use client';

import { Suspense } from 'react';
import LoginForm from '@/components/auth/LoginForm';
import GlassCard from '@/components/ui/GlassCard';
import AuthBackground from '@/components/three/AuthBackground';

export default function LoginPage() {
  return (
    <div className="relative flex items-center justify-center min-h-screen px-4">
      {/* 3D R3F Auth Background with Electric Violet palette */}
      <AuthBackground colorShift="violet" />

      {/* Form. LoginForm reads ?redirect=, so it needs a Suspense boundary. */}
      <div className="relative z-10 my-8">
        <Suspense
          fallback={
            <GlassCard className="w-full max-w-md p-8" hoverLift={false}>
              <div className="animate-pulse space-y-4">
                <div className="h-8 bg-surface-3 rounded w-3/4 mx-auto" />
                <div className="h-4 bg-surface-2 rounded w-1/2 mx-auto" />
                <div className="h-12 bg-surface-2 rounded" />
                <div className="h-12 bg-surface-2 rounded" />
                <div className="h-12 bg-surface-3 rounded" />
              </div>
            </GlassCard>
          }
        >
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
