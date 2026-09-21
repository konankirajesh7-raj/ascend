'use client';

import { Suspense } from 'react';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { z } from 'zod';
import { toast } from 'sonner';
import { Mail, Lock, ArrowLeft, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import PasswordStrength from '@/components/auth/PasswordStrength';
import { checkRateLimit, RATE_LIMITS } from '@/lib/utils/rate-limit';

const emailSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
});

const passwordSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

function ResetPasswordContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const hasCode = searchParams.get('code');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const result = emailSchema.safeParse({ email });
    if (!result.success) {
      setErrors({ email: result.error.issues[0].message });
      return;
    }

    const rateLimit = checkRateLimit(
      `password-reset:${email.trim().toLowerCase()}`,
      RATE_LIMITS.passwordReset
    );
    if (!rateLimit.allowed) {
      const seconds = Math.ceil(rateLimit.resetIn / 1000);
      const message = `Too many attempts. Please try again in ${seconds} seconds.`;
      setErrors({ email: message });
      toast.error(message);
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });

      if (error) {
        toast.error(error.message);
        return;
      }

      setEmailSent(true);
      toast.success('Password reset link sent!');
    } catch {
      toast.error('Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const result = passwordSchema.safeParse({ password, confirmPassword });
    if (!result.success) {
      const fieldErrors: Record<string, string> = {};
      result.error.issues.forEach((issue) => {
        fieldErrors[issue.path[0] as string] = issue.message;
      });
      setErrors(fieldErrors);
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });

      if (error) {
        toast.error(error.message);
        return;
      }

      toast.success('Password updated successfully!');
      router.push('/dashboard');
    } catch {
      toast.error('Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassCard
      className="w-full max-w-md p-8"
      glow
      glowColor="rgba(108, 99, 255, 0.2)"
      hoverLift={false}
    >
      <Link
        href="/login"
        className="inline-flex items-center gap-1 text-sm text-[#94A3B8] hover:text-white transition-colors mb-6"
      >
        <ArrowLeft size={16} />
        Back to login
      </Link>

      {hasCode ? (
        <>
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold mb-2">
              Set New <GradientText>Password</GradientText>
            </h1>
            <p className="text-[#94A3B8] text-sm">Enter your new password below</p>
          </div>

          <form onSubmit={handleUpdatePassword} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-white/70 mb-1.5">New Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="New password"
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border ${errors.password ? 'border-[#F43F5E]' : 'border-white/10'} text-white placeholder-white/30 focus:outline-none focus:border-[#6C63FF] focus:ring-1 focus:ring-[#6C63FF]/50 transition-colors`}
                />
              </div>
              {errors.password && <p className="mt-1 text-xs text-[#F43F5E]">{errors.password}</p>}
              <PasswordStrength password={password} className="mt-2" />
            </div>

            <div>
              <label className="block text-sm font-medium text-white/70 mb-1.5">Confirm Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border ${errors.confirmPassword ? 'border-[#F43F5E]' : 'border-white/10'} text-white placeholder-white/30 focus:outline-none focus:border-[#6C63FF] focus:ring-1 focus:ring-[#6C63FF]/50 transition-colors`}
                />
              </div>
              {errors.confirmPassword && <p className="mt-1 text-xs text-[#F43F5E]">{errors.confirmPassword}</p>}
            </div>

            <GlowButton type="submit" loading={loading} className="w-full" size="lg">
              Update Password <ArrowRight size={18} />
            </GlowButton>
          </form>
        </>
      ) : emailSent ? (
        <div className="text-center">
          <div className="text-5xl mb-4">📧</div>
          <h2 className="text-2xl font-bold mb-2">Check Your Email</h2>
          <p className="text-[#94A3B8] mb-4">
            We&apos;ve sent a password reset link to{' '}
            <span className="text-white font-medium">{email}</span>
          </p>
          <button onClick={() => setEmailSent(false)} className="text-sm text-[#6C63FF] hover:underline">
            Try a different email
          </button>
        </div>
      ) : (
        <>
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold mb-2">
              Reset <GradientText>Password</GradientText>
            </h1>
            <p className="text-[#94A3B8] text-sm">
              Enter your email and we&apos;ll send you a reset link
            </p>
          </div>

          <form onSubmit={handleRequestReset} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-white/70 mb-1.5">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={`w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border ${errors.email ? 'border-[#F43F5E]' : 'border-white/10'} text-white placeholder-white/30 focus:outline-none focus:border-[#6C63FF] focus:ring-1 focus:ring-[#6C63FF]/50 transition-colors`}
                />
              </div>
              {errors.email && <p className="mt-1 text-xs text-[#F43F5E]">{errors.email}</p>}
            </div>

            <GlowButton type="submit" loading={loading} className="w-full" size="lg">
              Send Reset Link <ArrowRight size={18} />
            </GlowButton>
          </form>
        </>
      )}
    </GlassCard>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="relative flex items-center justify-center min-h-screen px-4">
      <div className="absolute inset-0 bg-gradient-to-br from-[#0A0A1A] via-[#1a1035] to-[#0A0A1A]" />
      <div className="absolute top-1/3 left-1/3 w-80 h-80 bg-[#6C63FF]/10 rounded-full blur-[120px] animate-pulse-glow" />

      <div className="relative z-10">
        <Suspense fallback={
          <GlassCard className="w-full max-w-md p-8" hoverLift={false}>
            <div className="animate-pulse space-y-4">
              <div className="h-8 bg-white/10 rounded w-3/4 mx-auto" />
              <div className="h-4 bg-white/5 rounded w-1/2 mx-auto" />
              <div className="h-12 bg-white/5 rounded" />
              <div className="h-12 bg-white/10 rounded" />
            </div>
          </GlassCard>
        }>
          <ResetPasswordContent />
        </Suspense>
      </div>
    </div>
  );
}