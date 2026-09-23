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
  appOrigin,
  authError,
  describeWait,
  isTurnstileConfigured,
  tooManyRequests,
  verifyTurnstile,
} from '../_lib';

export const dynamic = 'force-dynamic';

const signupSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(320),
    password: z.string().min(8).max(200),
    captchaToken: z.string().min(1).max(4096).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const ip = clientIp(request.headers);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return authError({ error: 'That request was malformed. Please try again.' }, 400);
  }

  const parsed = signupSchema.safeParse(payload);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path[0];
    return authError(
      {
        error: 'Check the form — a name, a valid email and an 8-character password are required.',
        field: field === 'fullName' || field === 'email' || field === 'password' ? field : undefined,
      },
      400
    );
  }

  // 3 per minute per IP (plan P1-05).
  const limit = await consumeRateLimit(`signup:ip:${ip}`, RATE_LIMITS.signup);
  if (!limit.allowed) {
    return tooManyRequests(
      limit,
      `Too many sign-up attempts from this network. Try again in ${describeWait(retryAfterSeconds(limit))}.`
    );
  }

  // Signup has no failure history to gate on, so the check runs whenever the
  // site has Turnstile keys and the widget handed us a token.
  if (isTurnstileConfigured() && parsed.data.captchaToken) {
    const captcha = await verifyTurnstile(parsed.data.captchaToken, ip);
    if (!captcha.ok && captcha.reason === 'rejected') {
      return authError({ error: 'That verification check did not pass. Try it again.' }, 403);
    }
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return authError({ error: 'Sign-up is unavailable right now. Try again shortly.' }, 503);
  }

  const captchaEnabledForSupabase =
    process.env.SUPABASE_AUTH_CAPTCHA_ENABLED?.trim().toLowerCase() === 'true';

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email.toLowerCase(),
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName },
      emailRedirectTo: `${appOrigin(request)}/auth/callback`,
      ...(captchaEnabledForSupabase && parsed.data.captchaToken
        ? { captchaToken: parsed.data.captchaToken }
        : {}),
    },
  });

  if (error) {
    if (error.message.includes('already registered') || error.message.includes('already been registered')) {
      return authError(
        { error: 'That email already has an account. Sign in instead.', field: 'email' },
        409
      );
    }
    return authError({ error: error.message }, 400);
  }

  // With email confirmations off Supabase returns a live session immediately;
  // with them on it returns none and the user has to click the link first.
  // The form needs to know which happened so it does not point people at an
  // inbox that will never receive anything (P1-02 / P1-09).
  const sessionCreated = Boolean(data.session);

  return NextResponse.json({
    ok: true,
    sessionCreated,
    redirectTo: sessionCreated ? '/onboarding' : null,
  });
}
