'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { z } from 'zod';
import { toast } from 'sonner';
import { Eye, EyeOff, Mail, Lock, User, ArrowRight } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GoogleButton from '@/components/auth/GoogleButton';
import GradientText from '@/components/ui/GradientText';
import PasswordStrength from '@/components/auth/PasswordStrength';
import TurnstileWidget from '@/components/auth/TurnstileWidget';

const signupSchema = z.object({
  fullName: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  acceptTerms: z.literal(true, {
    error: 'You must accept the terms of service',
  }),
});

type SignupErrors = {
  fullName?: string;
  email?: string;
  password?: string;
  acceptTerms?: string;
};

interface SignupResponse {
  ok?: boolean;
  sessionCreated?: boolean;
  redirectTo?: string | null;
  error?: string;
  field?: keyof SignupErrors;
}

const hasTurnstile = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export default function SignupForm() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [emailSent, setEmailSent] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  const invalidateCaptcha = useCallback(() => setCaptchaToken(null), []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});

    const result = signupSchema.safeParse({ fullName, email, password, acceptTerms });
    if (!result.success) {
      const fieldErrors: SignupErrors = {};
      result.error.issues.forEach((issue) => {
        const field = issue.path[0] as keyof SignupErrors;
        fieldErrors[field] = issue.message;
      });
      setErrors(fieldErrors);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          ...(captchaToken ? { captchaToken } : {}),
        }),
      });

      const data = (await response.json()) as SignupResponse;

      if (!response.ok) {
        setCaptchaToken(null);
        const message = data.error ?? 'We could not create that account. Please try again.';
        if (data.field === 'email') setErrors({ email: message });
        else if (data.field === 'password') setErrors({ password: message });
        else if (data.field === 'fullName') setErrors({ fullName: message });
        toast.error(message);
        return;
      }

      // With confirmations switched off Supabase signs the user in right away.
      // Pointing them at an inbox in that case is a dead end, so branch on what
      // actually happened.
      if (data.sessionCreated) {
        toast.success('Account created. Let’s set it up.');
        router.push(data.redirectTo ?? '/onboarding');
        router.refresh();
        return;
      }

      setEmailSent(true);
      toast.success('Check your email to confirm your account.');
    } catch {
      toast.error('Could not reach the server. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  if (emailSent) {
    return (
      <GlassCard
        className="w-full max-w-md p-8 text-center"
        glow
        hoverLift={false}
      >
        <div className="text-5xl mb-4">📬</div>
        <h2 className="text-2xl font-bold mb-2">Check Your Email</h2>
        <p className="text-muted mb-6">
          We&apos;ve sent a confirmation link to{' '}
          <span className="text-fg font-medium">{email}</span>.
          Click the link to activate your account.
        </p>
        <p className="text-xs text-muted">
          Didn&apos;t receive it? Check your spam folder or{' '}
          <button
            onClick={() => setEmailSent(false)}
            className="text-primary-ink hover:underline"
          >
            try again
          </button>
        </p>
      </GlassCard>
    );
  }

  return (
    <GlassCard
      className="w-full max-w-md p-8"
      glow
      hoverLift={false}
    >
      {/* Header */}
      <div className="text-center mb-8">
        <h1 className="text-3xl font-extrabold mb-2">
          Join{' '}
          <GradientText>ASCEND</GradientText>
        </h1>
        <p className="text-muted">Start your journey to consistent growth</p>
      </div>

      {/* Google OAuth */}
      <GoogleButton mode="signup" className="mb-6" />

      {/* Divider */}
      <div className="relative mb-6">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center text-xs">
          <span className="px-3 bg-bg text-muted">or sign up with email</span>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Full Name */}
        <div>
          <label htmlFor="fullName" className="block text-sm font-medium text-fg-soft mb-1.5">
            Full Name
          </label>
          <div className="relative">
            <User className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" size={18} />
            <input
              id="fullName"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your name"
              className={`w-full pl-10 pr-4 py-3 rounded-xl bg-surface border ${
                errors.fullName ? 'border-danger' : 'border-border'
              } text-fg placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/50 transition-colors`}
              autoComplete="name"
            />
          </div>
          {errors.fullName && (
            <p className="mt-1 text-xs text-danger-ink">{errors.fullName}</p>
          )}
        </div>

        {/* Email */}
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-fg-soft mb-1.5">
            Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" size={18} />
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className={`w-full pl-10 pr-4 py-3 rounded-xl bg-surface border ${
                errors.email ? 'border-danger' : 'border-border'
              } text-fg placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/50 transition-colors`}
              autoComplete="email"
            />
          </div>
          {errors.email && (
            <p className="mt-1 text-xs text-danger-ink">{errors.email}</p>
          )}
        </div>

        {/* Password */}
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-fg-soft mb-1.5">
            Password
          </label>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-subtle" size={18} />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              className={`w-full pl-10 pr-12 py-3 rounded-xl bg-surface border ${
                errors.password ? 'border-danger' : 'border-border'
              } text-fg placeholder:text-subtle focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/50 transition-colors`}
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-subtle hover:text-muted transition-colors"
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {errors.password && (
            <p className="mt-1 text-xs text-danger-ink">{errors.password}</p>
          )}
          <PasswordStrength password={password} className="mt-2" />
        </div>

        {/* Terms */}
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={acceptTerms}
            onChange={(e) => setAcceptTerms(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-border-strong bg-surface text-primary-ink focus:ring-primary/50"
          />
          <span className="text-sm text-muted">
            I agree to the{' '}
            <Link
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary-ink hover:underline"
            >
              Terms of Service
            </Link>
            {' '}and{' '}
            <Link
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary-ink hover:underline"
            >
              Privacy Policy
            </Link>
          </span>
        </label>
        {errors.acceptTerms && (
          <p className="text-xs text-danger-ink">{errors.acceptTerms}</p>
        )}

        {/* Bot check, only when the deployment has Turnstile keys */}
        {hasTurnstile && (
          <TurnstileWidget
            action="signup"
            className="flex justify-center"
            onVerify={setCaptchaToken}
            onInvalidate={invalidateCaptcha}
          />
        )}

        {/* Submit */}
        <GlowButton
          type="submit"
          loading={loading}
          className="w-full !bg-gradient-to-r !from-info !to-primary hover:!opacity-90"
          size="lg"
        >
          Create Account
          <ArrowRight size={18} />
        </GlowButton>
      </form>

      {/* Footer */}
      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{' '}
        <Link href="/login" className="text-primary-ink hover:text-primary-ink font-medium transition-colors">
          Sign in
        </Link>
      </p>
    </GlassCard>
  );
}
