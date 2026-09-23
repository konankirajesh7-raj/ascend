'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { z } from 'zod';
import { toast } from 'sonner';
import { Eye, EyeOff, Mail, Lock, ArrowRight } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GoogleButton from '@/components/auth/GoogleButton';
import GradientText from '@/components/ui/GradientText';
import TurnstileWidget from '@/components/auth/TurnstileWidget';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

interface LoginResponse {
  ok?: boolean;
  redirectTo?: string;
  error?: string;
  remaining?: number;
  retryAfter?: number;
  captchaRequired?: boolean;
  field?: 'email' | 'password';
}

/** Only same-site paths survive; `?redirect=//evil.com` must not be followed. */
function safeRedirect(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return '/dashboard';
  }
  return value;
}

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirect(searchParams.get('redirect'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [remaining, setRemaining] = useState<number | null>(null);
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  // The failure count lives on the server, so a reload cannot clear the gate.
  useEffect(() => {
    let cancelled = false;
    void fetch('/api/auth/login', { method: 'GET' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { captchaRequired?: boolean } | null) => {
        if (!cancelled && data?.captchaRequired) setCaptchaRequired(true);
      })
      .catch(() => {
        // Not knowing yet is fine: the server re-checks on submit.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const invalidateCaptcha = useCallback(() => setCaptchaToken(null), []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const result = loginSchema.safeParse({ email, password });
    if (!result.success) {
      const fieldErrors: { email?: string; password?: string } = {};
      result.error.issues.forEach((issue) => {
        const field = issue.path[0] as 'email' | 'password';
        fieldErrors[field] = issue.message;
      });
      setErrors(fieldErrors);
      return;
    }

    if (captchaRequired && !captchaToken) {
      const message = 'Complete the verification check below, then try again.';
      setErrors({ email: message });
      toast.error(message);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          redirectTo,
          ...(captchaToken ? { captchaToken } : {}),
        }),
      });

      const data = (await response.json()) as LoginResponse;

      if (!response.ok) {
        if (typeof data.remaining === 'number') setRemaining(data.remaining);
        if (data.captchaRequired) setCaptchaRequired(true);
        setCaptchaToken(null);

        const message = data.error ?? 'Sign-in failed. Please try again.';
        if (data.field === 'email') setErrors({ email: message });
        else if (data.field === 'password') setErrors({ password: message });
        toast.error(message);
        return;
      }

      setRemaining(null);
      setCaptchaRequired(false);
      toast.success('Welcome back.');
      router.push(data.redirectTo ?? redirectTo);
      router.refresh();
    } catch {
      toast.error('Could not reach the server. Check your connection and try again.');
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
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-3xl font-extrabold mb-2">
          Welcome back to{' '}
          <GradientText>ASCEND</GradientText>
        </h1>
        <p className="text-[#94A3B8]">Sign in to continue your journey</p>
      </div>

      {/* Google OAuth */}
      <GoogleButton mode="login" className="mb-6" redirectTo={redirectTo} />

      {/* Divider */}
      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-white/10" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="px-3 bg-[#0A0A1A] text-[#94A3B8]">or continue with email</span>
        </div>
      </div>

      {/* Email/Password Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Email */}
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-white/70 mb-1.5">
            Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={`w-full pl-10 pr-4 py-3 rounded-xl bg-white/5 border ${
                errors.email ? 'border-[#F43F5E]' : 'border-white/10'
              } text-white placeholder-white/30 focus:outline-none focus:border-[#6C63FF] focus:ring-1 focus:ring-[#6C63FF]/50 transition-colors`}
              autoComplete="email"
            />
          </div>
          {errors.email && (
            <p className="mt-1 text-xs text-[#F43F5E]">{errors.email}</p>
          )}
        </div>

        {/* Password */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="password" className="block text-sm font-medium text-white/70">
              Password
            </label>
            <Link
              href="/reset-password"
              className="text-xs text-[#6C63FF] hover:text-[#5B54E6] transition-colors"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" size={18} />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className={`w-full pl-10 pr-12 py-3 rounded-xl bg-white/5 border ${
                errors.password ? 'border-[#F43F5E]' : 'border-white/10'
              } text-white placeholder-white/30 focus:outline-none focus:border-[#6C63FF] focus:ring-1 focus:ring-[#6C63FF]/50 transition-colors`}
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/60 transition-colors"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1 text-xs text-[#F43F5E]">{errors.password}</p>
          )}
        </div>

        {/* Remaining attempts, straight from the server's counter */}
        {remaining !== null && remaining <= 2 && (
          <div className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20">
            <p className="text-xs text-[#F59E0B]">
              {remaining > 0
                ? `${remaining} attempt${remaining === 1 ? '' : 's'} left before this network is paused for a minute.`
                : 'This network is paused for a minute. Wait it out, then try again.'}
            </p>
          </div>
        )}

        {/* CAPTCHA, shown once the server has seen three failures from this IP */}
        {captchaRequired && (
          <TurnstileWidget
            action="login"
            className="flex justify-center"
            onVerify={setCaptchaToken}
            onInvalidate={invalidateCaptcha}
          />
        )}

        {/* Submit */}
        <GlowButton
          type="submit"
          loading={loading}
          disabled={captchaRequired && !captchaToken}
          className="w-full"
          size="lg"
        >
          Sign In
          <ArrowRight size={18} />
        </GlowButton>
      </form>

      {/* Footer */}
      <p className="mt-6 text-center text-sm text-[#94A3B8]">
        Don&apos;t have an account?{' '}
        <Link href="/signup" className="text-[#6C63FF] hover:text-[#5B54E6] font-medium transition-colors">
          Sign up
        </Link>
      </p>
    </GlassCard>
  );
}
