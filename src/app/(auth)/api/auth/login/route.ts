import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  RATE_LIMITS,
  clientIp,
  consumeRateLimit,
  retryAfterSeconds,
} from '@/lib/utils/rate-limit';
import {
  authError,
  captchaRequiredAfter,
  clearLoginFailures,
  describeWait,
  loginFailureCount,
  recordLoginFailure,
  safeRedirectPath,
  supabaseCaptchaOptions,
  tooManyRequests,
  verifyTurnstile,
  type AuthErrorBody,
} from '../_lib';

export const dynamic = 'force-dynamic';

const loginSchema = z
  .object({
    email: z.string().trim().email().max(320),
    password: z.string().min(1).max(200),
    captchaToken: z.string().min(1).max(4096).optional(),
    redirectTo: z.string().max(512).optional(),
  })
  .strict();

/** Attempts left before the lockout, reported so the form can warn honestly. */
function remainingHeader(remaining: number): HeadersInit {
  return { 'X-RateLimit-Remaining': String(remaining) };
}

export async function GET(request: Request) {
  // Lets the login form ask whether it must show a CAPTCHA before the visitor
  // has typed anything — the failure count lives on the server, not in the tab.
  const ip = clientIp(request.headers);
  const failures = await loginFailureCount(ip);
  return NextResponse.json({
    captchaRequired: captchaRequiredAfter(failures),
    captchaAvailable: Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY),
  });
}

export async function POST(request: Request) {
  const ip = clientIp(request.headers);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return authError({ error: 'That request was malformed. Please try again.' }, 400);
  }

  const parsed = loginSchema.safeParse(payload);
  if (!parsed.success) {
    return authError(
      { error: 'Enter a valid email address and your password.', field: 'email' },
      400
    );
  }

  const email = parsed.data.email.toLowerCase();

  // 5 per minute per IP (plan P1-05). Counted before Supabase is touched, so a
  // password-spraying script is stopped here rather than at the auth provider.
  const limit = await consumeRateLimit(`login:ip:${ip}`, RATE_LIMITS.login);
  if (!limit.allowed) {
    return tooManyRequests(
      limit,
      `Too many sign-in attempts from this network. Try again in ${describeWait(retryAfterSeconds(limit))}.`
    );
  }

  const failures = await loginFailureCount(ip);

  if (captchaRequiredAfter(failures)) {
    const captcha = await verifyTurnstile(parsed.data.captchaToken, ip);
    if (!captcha.ok) {
      const message =
        captcha.reason === 'missing-token'
          ? 'Complete the verification check below, then try again.'
          : captcha.reason === 'unavailable'
            ? 'The verification check could not be reached. Wait a moment and try again.'
            : 'That verification check did not pass. Try it again.';
      return authError(
        { error: message, captchaRequired: true, remaining: limit.remaining },
        403,
        remainingHeader(limit.remaining)
      );
    }
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return authError({ error: 'Sign-in is unavailable right now. Try again shortly.' }, 503);
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
    ...supabaseCaptchaOptions(parsed.data.captchaToken),
  });

  if (error || !data.session || !data.user) {
    const nextFailures = await recordLoginFailure(ip);
    const failureBody: AuthErrorBody = {
      error: 'That email and password do not match an account.',
      field: 'password',
      remaining: limit.remaining,
      captchaRequired: captchaRequiredAfter(nextFailures),
    };

    if (error?.message.includes('Email not confirmed')) {
      failureBody.error = 'Confirm your email address first — the link is in your inbox.';
      failureBody.field = 'email';
    }

    return authError(failureBody, 401, remainingHeader(limit.remaining));
  }

  await clearLoginFailures(ip);

  // Send first-time users to the wizard instead of an empty dashboard (P1-10).
  let destination = safeRedirectPath(parsed.data.redirectTo);
  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed')
    .eq('id', data.user.id)
    .maybeSingle();

  if (!profile?.onboarding_completed) destination = '/onboarding';

  return NextResponse.json({ ok: true, redirectTo: destination });
}
