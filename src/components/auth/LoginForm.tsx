'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { z } from 'zod';
import { toast } from 'sonner';
import { Eye, EyeOff, Mail, Lock, ArrowRight } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GoogleButton from '@/components/auth/GoogleButton';
import GradientText from '@/components/ui/GradientText';
import { checkRateLimit, RATE_LIMITS } from '@/lib/utils/rate-limit';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failedAttempts, setFailedAttempts] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    // Validate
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

    const rateLimit = checkRateLimit(`login:${email.trim().toLowerCase()}`, RATE_LIMITS.login);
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
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setFailedAttempts((prev) => prev + 1);
        if (error.message.includes('Invalid login credentials')) {
          toast.error('Invalid email or password');
          setErrors({ password: 'Invalid email or password' });
        } else if (error.message.includes('Email not confirmed')) {
          toast.error('Please check your email and confirm your account');
        } else {
          toast.error(error.message);
        }
        return;
      }

      toast.success('Welcome back!');
      router.push('/dashboard');
      router.refresh();
    } catch {
      toast.error('Something went wrong. Please try again.');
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
      <GoogleButton mode="login" className="mb-6" />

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

        {/* Rate limit warning */}
        {failedAttempts >= 3 && (
          <div className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20">
            <p className="text-xs text-[#F59E0B]">
              Too many failed attempts. Please wait a moment before trying again.
            </p>
          </div>
        )}

        {/* Submit */}
        <GlowButton
          type="submit"
          loading={loading}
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
