import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createGoogleAuthorizationUrl, googleOAuthConfig } from '@/lib/gmail/google';
import { encryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { safeAppOrigin } from '@/lib/gmail/origin';

export const dynamic = 'force-dynamic';

const COOKIE = 'ascend_google_oauth';
const MAX_AGE = 10 * 60;

function cookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/api/integrations/google',
    maxAge: MAX_AGE,
  };
}

export async function GET(request: Request) {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  const appOrigin = safeAppOrigin(request.url);
  if (!appOrigin) return NextResponse.json({ error: 'Gmail app origin is not configured.' }, { status: 500 });
  const config = googleOAuthConfig(request.url);
  if (!config) {
    return NextResponse.redirect(new URL('/connections?gmail=configure_oauth', appOrigin));
  }

  // Fail before consent if token-at-rest encryption is not configured.
  try {
    encryptIntegrationSecret('configuration-check');
  } catch {
    return NextResponse.redirect(new URL('/connections?gmail=configure_encryption', appOrigin));
  }

  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ state, verifier, userId: auth.user.id, issuedAt: Date.now() })).toString('base64url');
  const response = NextResponse.redirect(createGoogleAuthorizationUrl(config, state, verifier));
  response.cookies.set(COOKIE, payload, cookieOptions());
  return response;
}
