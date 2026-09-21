'use client';

import SignupForm from '@/components/auth/SignupForm';
import AuthBackground from '@/components/three/AuthBackground';

export default function SignupPage() {
  return (
    <div className="relative flex items-center justify-center min-h-screen px-4 py-8">
      {/* 3D R3F Auth Background with Cyan Pulse accent */}
      <AuthBackground colorShift="cyan" />

      {/* Form */}
      <div className="relative z-10 my-8">
        <SignupForm />
      </div>
    </div>
  );
}