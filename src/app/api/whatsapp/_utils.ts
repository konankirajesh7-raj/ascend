import { NextResponse } from 'next/server';
import { consumeRateLimit, retryAfterSeconds, type RateLimitConfig } from '@/lib/utils/rate-limit';
import { createClient } from '@/lib/supabase/server';

export const WHATSAPP_READ_LIMIT: RateLimitConfig = { maxRequests: 120, windowMs: 60_000 };
export const WHATSAPP_WRITE_LIMIT: RateLimitConfig = { maxRequests: 30, windowMs: 60_000 };
export const WHATSAPP_SEND_LIMIT: RateLimitConfig = { maxRequests: 10, windowMs: 60_000 };
export const WHATSAPP_PAIR_LIMIT: RateLimitConfig = { maxRequests: 1, windowMs: 6_000 };

export async function authenticatedWhatsAppRequest(action: string, config = WHATSAPP_READ_LIMIT) {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { response: NextResponse.json({ error: 'Authentication required.' }, { status: 401 }) } as const;
  }

  const limit = await consumeRateLimit(`whatsapp:${action}:${data.user.id}`, config);
  if (!limit.allowed) {
    const retryAfter = retryAfterSeconds(limit);
    return {
      response: NextResponse.json(
        { error: 'Too many requests. Please try again shortly.' },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      ),
    } as const;
  }

  return { supabase, user: data.user } as const;
}

export function validContactWaId(value: unknown): value is string {
  return typeof value === 'string' && /^\+?[1-9]\d{6,14}$/.test(value);
}

export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function serverError() {
  return NextResponse.json({ error: 'WhatsApp data is temporarily unavailable.' }, { status: 500 });
}

export function isSameOriginMutation(request: Request) {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).origin === new URL(request.url).origin;
    } catch {
      return false;
    }
  }
  return request.headers.get('sec-fetch-site') !== 'cross-site';
}
