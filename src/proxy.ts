import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';
import {
  RATE_LIMITS,
  clientIp,
  consumeRateLimit,
  retryAfterSeconds,
} from '@/lib/utils/rate-limit';

const AUTH_API_PREFIX = '/api/auth/';

export async function proxy(request: NextRequest) {
  const origin = request.headers.get('origin');
  let allowedOrigin = request.nextUrl.origin;
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try { allowedOrigin = new URL(process.env.NEXT_PUBLIC_APP_URL).origin; } catch { /* keep request origin */ }
  }
  const isApi = request.nextUrl.pathname.startsWith('/api/');

  if (isApi && origin && origin !== allowedOrigin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Origin not allowed' }, { status: 403 });
  }

  if (isApi && request.method === 'OPTIONS') {
    const response = new NextResponse(null, { status: 204 });
    if (origin) response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.headers.set('Access-Control-Max-Age', '86400');
    return response;
  }

  // Burst ceiling on the unauthenticated auth endpoints, shed here so a flood
  // never reaches a route handler or Supabase. The per-endpoint limits the plan
  // specifies (5 logins/min, 3 signups/min, 2 resets/10min) are enforced inside
  // the handlers, which is also where the remaining count is reported back.
  // Key and window differ from those, so nothing is counted twice.
  if (request.nextUrl.pathname.startsWith(AUTH_API_PREFIX) && request.method === 'POST') {
    const burst = await consumeRateLimit(
      `auth-burst:ip:${clientIp(request.headers)}`,
      RATE_LIMITS.authBurst
    );
    if (!burst.allowed) {
      const retryAfter = retryAfterSeconds(burst);
      return NextResponse.json(
        { error: 'Too many requests from this network. Slow down and try again.', retryAfter },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }
  }

  const response = await updateSession(request);
  if (isApi && origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm)$).*)',
  ],
};
