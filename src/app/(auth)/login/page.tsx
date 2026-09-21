'use client';

import LoginForm from '@/components/auth/LoginForm';
import AuthBackground from '@/components/three/AuthBackground';

export default function LoginPage() {
  return (
    <div className="relative flex items-center justify-center min-h-screen px-4">
      {/* 3D R3F Auth Background with Electric Violet palette */}
      <AuthBackground colorShift="violet" />

      {/* Form */}
      <div className="relative z-10 my-8">
        <LoginForm />
      </div>
    </div>
  );
}