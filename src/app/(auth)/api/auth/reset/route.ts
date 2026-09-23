import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  RATE_LIMITS,
  clientIp,
  consumeRateLimit,
  retryAfterSeconds,
} from '@/lib/utils/rate-limit';
import { appOrigin, authError, describeWait, tooManyRequests } from '../_lib';

export const dynamic = 'force-dynamic';

const resetSchema = z
  .object({
    email: z.string().trim().email().max(320),
  })
  .strict();

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return authError({ error: 'That request was malformed. Please try again.' }, 400);
  }

  const parsed = resetSchema.safeParse(payload);
  if (!parsed.success) {
    return authError({ error: 'Enter a valid email address.', field: 'email' }, 400);
  }

  const email = parsed.data.email.toLowerCase();

  // 2 per 10 minutes per email (plan P1-05) — the one limit the plan keys by
  // address rather than IP, because the cost being controlled is the email.
  const emailLimit = await consumeRateLimit(`password-reset:${email}`, RATE_LIMITS.passwordReset);
  if (!emailLimit.allowed) {
    return tooManyRequests(
      emailLimit,
      `A reset link was already sent for that address. Try again in ${describeWait(retryAfterSeconds(emailLimit))}.`
    );
  }

  // A second limit by IP, otherwise one script can walk a list of addresses and
  // never trip the per-email counter.
  const ipLimit = await consumeRateLimit(
    `password-reset:ip:${clientIp(request.headers)}`,
    RATE_LIMITS.signup
  );
  if (!ipLimit.allowed) {
    return tooManyRequests(
      ipLimit,
      `Too many reset requests from this network. Try again in ${describeWait(retryAfterSeconds(ipLimit))}.`
    );
  }

  let supabase;
  try {
    supabase = await createClient();
  } catch {
    return authError({ error: 'Password reset is unavailable right now. Try again shortly.' }, 503);
  }

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appOrigin(request)}/reset-password`,
  });

  if (error) {
    return authError({ error: 'We could not send that link. Try again in a minute.' }, 502);
  }

  // Always the same answer, whether or not the address has an account — the
  // response must not become a way to test who is registered here.
  return NextResponse.json({ ok: true });
}
