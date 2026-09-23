// Shared pieces for the server-side auth endpoints.
//
// These routes exist so that rate limiting and the CAPTCHA gate run somewhere
// the visitor cannot reach: a browser-side counter is reset by a page reload,
// which is no limit at all. The browser forms POST here instead of calling
// Supabase directly.

import { NextResponse } from 'next/server';
import {
  CAPTCHA_AFTER_FAILURES,
  LOGIN_FAILURE_WINDOW_MS,
  clearRateLimit,
  countRateLimitHits,
  recordRateLimitHit,
  retryAfterSeconds,
  type RateLimitResult,
} from '@/lib/utils/rate-limit';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_TIMEOUT_MS = 5000;

/**
 * Turnstile only runs when both halves of the key pair are present. Checking
 * the secret alone locked users out: after three failed logins the server
 * demanded a token that a page without the site key could never produce.
 */
export function isTurnstileConfigured(): boolean {
  return Boolean(
    process.env.TURNSTILE_SECRET_KEY?.trim() && process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim(),
  );
}

export type TurnstileOutcome =
  | { ok: true; skipped: boolean }
  | { ok: false; reason: 'missing-token' | 'rejected' | 'unavailable' };

/**
 * Verify a Turnstile token with Cloudflare. With no secret configured this
 * resolves to `{ ok: true, skipped: true }` so a deployment without CAPTCHA
 * keys still works — the rate limit is the control in that case.
 */
export async function verifyTurnstile(
  token: string | undefined,
  remoteIp: string | null
): Promise<TurnstileOutcome> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return { ok: true, skipped: true };
  if (!token) return { ok: false, reason: 'missing-token' };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== '127.0.0.1') body.set('remoteip', remoteIp);

  try {
    const response = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
    const result = (await response.json()) as { success?: boolean };
    return result.success ? { ok: true, skipped: false } : { ok: false, reason: 'rejected' };
  } catch {
    // Cloudflare is down or slow. Refusing every login would be worse than
    // leaning on the rate limit, so say so plainly and let the caller decide.
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Supabase only accepts a `captchaToken` when captcha enforcement is switched
 * on for the project ([auth.captcha] in supabase/config.toml, or the dashboard
 * setting). Forwarding a token to a project that has it switched off is a
 * needless failure mode, so it is opt-in through one env flag. This app already
 * verified the token itself before reaching here either way.
 */
export function supabaseCaptchaOptions(
  captchaToken: string | undefined
): { options?: { captchaToken: string } } {
  if (!captchaToken) return {};
  if (process.env.SUPABASE_AUTH_CAPTCHA_ENABLED?.trim().toLowerCase() !== 'true') return {};
  return { options: { captchaToken } };
}

/* -------------------------------------------------------------------------- */
/* Failed-login counter (drives the CAPTCHA gate)                              */
/* -------------------------------------------------------------------------- */

export function loginFailureKey(ip: string): string {
  return `login-failure:ip:${ip}`;
}

export async function loginFailureCount(ip: string): Promise<number> {
  return countRateLimitHits(loginFailureKey(ip), LOGIN_FAILURE_WINDOW_MS);
}

export async function recordLoginFailure(ip: string): Promise<number> {
  return recordRateLimitHit(loginFailureKey(ip), LOGIN_FAILURE_WINDOW_MS);
}

export async function clearLoginFailures(ip: string): Promise<void> {
  await clearRateLimit(loginFailureKey(ip));
}

export function captchaRequiredAfter(failures: number): boolean {
  return isTurnstileConfigured() && failures >= CAPTCHA_AFTER_FAILURES;
}

/* -------------------------------------------------------------------------- */
/* Responses                                                                   */
/* -------------------------------------------------------------------------- */

export interface AuthErrorBody {
  error: string;
  /** Attempts left in the current window, so the form can warn before locking. */
  remaining?: number;
  retryAfter?: number;
  captchaRequired?: boolean;
  field?: 'email' | 'password' | 'fullName';
}

export function authError(body: AuthErrorBody, status: number, headers?: HeadersInit) {
  return NextResponse.json(body, { status, headers });
}

export function tooManyRequests(result: RateLimitResult, message: string) {
  const retryAfter = retryAfterSeconds(result);
  return authError(
    { error: message, remaining: 0, retryAfter },
    429,
    { 'Retry-After': String(retryAfter), 'X-RateLimit-Remaining': '0' }
  );
}

/** Human phrasing for a wait, used in the coach's plain voice. */
export function describeWait(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

/**
 * Origin to build email links from. `NEXT_PUBLIC_APP_URL` wins because behind a
 * platform proxy `request.url` can be the internal address rather than the one
 * the user will click.
 */
export function appOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fall through to the request's own origin.
    }
  }
  const forwardedHost = request.headers.get('x-forwarded-host');
  const forwardedProto = request.headers.get('x-forwarded-proto') ?? 'https';
  if (forwardedHost) return `${forwardedProto}://${forwardedHost}`;
  return new URL(request.url).origin;
}

/**
 * Only same-site paths are safe to hand back to the browser as a redirect.
 * Rejects protocol-relative (`//evil.com`) and backslash variants.
 */
export function safeRedirectPath(value: string | null | undefined, fallback = '/dashboard'): string {
  if (!value) return fallback;
  if (!value.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.includes('\\')) return fallback;
  return value;
}
