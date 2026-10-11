import { timingSafeEqual } from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { encryptIntegrationSecret, decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import {
  exchangeGoogleCode,
  fetchGoogleIdentity,
  GMAIL_READONLY,
  googleOAuthConfig,
  revokeGoogleToken,
} from '@/lib/gmail/google';
import { syncGmailAccount } from '@/lib/gmail/sync';
import { createAdminClient } from '@/lib/supabase/admin';
import { safeAppOrigin } from '@/lib/gmail/origin';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const COOKIE = 'ascend_google_oauth';
const COOKIE_PATH = '/api/integrations/google';
const MAX_AGE_MS = 10 * 60_000;

interface OAuthCookie {
  state: string;
  verifier: string;
  userId: string;
  issuedAt: number;
}

function clearCookie(response: NextResponse) {
  response.cookies.set(COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: COOKIE_PATH,
    maxAge: 0,
  });
  return response;
}

function sameValue(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function connectionResult(request: Request, result: string) {
  const origin = safeAppOrigin(request.url);
  if (!origin) {
    return clearCookie(NextResponse.json({ error: 'Gmail app origin is not configured.' }, { status: 500 }));
  }
  return clearCookie(NextResponse.redirect(new URL(`/connections?gmail=${encodeURIComponent(result)}`, origin)));
}

function readOAuthCookie(value: string | undefined): OAuthCookie | null {
  if (!value || value.length > 2048) return null;
  try {
    const decoded = Buffer.from(value, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<OAuthCookie>;
    if (
      typeof parsed.state !== 'string' || parsed.state.length < 40 ||
      typeof parsed.verifier !== 'string' || parsed.verifier.length < 40 ||
      typeof parsed.userId !== 'string' || parsed.userId.length > 100 ||
      typeof parsed.issuedAt !== 'number' || !Number.isFinite(parsed.issuedAt)
    ) return null;
    return parsed as OAuthCookie;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const stored = readOAuthCookie(jar.get(COOKIE)?.value);
  const receivedState = url.searchParams.get('state') ?? '';
  const code = url.searchParams.get('code') ?? '';
  const validAge = stored && Date.now() - stored.issuedAt >= -60_000 && Date.now() - stored.issuedAt <= MAX_AGE_MS;
  if (!stored || !validAge || !receivedState || !sameValue(stored.state, receivedState)) {
    return connectionResult(request, 'oauth_state_invalid');
  }
  if (url.searchParams.has('error') || !code || code.length > 4096) {
    return connectionResult(request, 'oauth_cancelled');
  }

  const auth = await authenticatedRequest();
  if ('response' in auth || auth.user.id !== stored.userId) return connectionResult(request, 'sign_in_again');

  const config = googleOAuthConfig(request.url);
  if (!config) return connectionResult(request, 'configure_oauth');

  let newlyIssuedRefreshToken: string | null = null;
  try {
    const tokens = await exchangeGoogleCode(config, code, stored.verifier);
    if (!tokens.access_token) return connectionResult(request, 'connection_failed');
    newlyIssuedRefreshToken = tokens.refresh_token ?? null;
    if (!tokens.scope?.split(/\s+/).includes(GMAIL_READONLY)) {
      throw new Error('The Gmail read-only permission was not granted.');
    }
    const identity = await fetchGoogleIdentity(tokens.access_token);
    const admin = createAdminClient();

    const { data: existing, error: lookupError } = await admin
      .from('email_accounts')
      .select('id,encrypted_refresh_token,filter,history_id')
      .eq('user_id', auth.user.id)
      .eq('email', identity.email)
      .maybeSingle();
    if (lookupError) throw new Error('Account storage is unavailable.');

    const refreshToken = tokens.refresh_token ?? (existing?.encrypted_refresh_token
      ? decryptIntegrationSecret(existing.encrypted_refresh_token as string)
      : null);
    if (!refreshToken) throw new Error('Google did not issue a refresh token.');

    const encrypted = encryptIntegrationSecret(refreshToken);
    const { data: account, error: saveError } = await admin
      .from('email_accounts')
      .upsert({
        user_id: auth.user.id,
        email: identity.email,
        encrypted_refresh_token: encrypted,
        refresh_token_key_id: encrypted.split('.')[1],
        history_id: existing?.history_id ?? null,
        filter: existing?.filter ?? {},
        status: 'active',
        last_error: null,
      }, { onConflict: 'user_id,email' })
      .select('id')
      .single();
    if (saveError || !account) throw new Error('Could not save the Gmail connection.');

    const accountId = account.id as string;
    after(async () => {
      try {
        await syncGmailAccount(admin, auth.user.id, accountId, { reason: 'initial' });
      } catch (error) {
        console.error('[gmail] initial sync failed:', error instanceof Error ? error.message : 'unknown error');
      }
    });
    return connectionResult(request, 'connected');
  } catch (error) {
    if (newlyIssuedRefreshToken) await revokeGoogleToken(newlyIssuedRefreshToken);
    console.error('[gmail] OAuth callback failed:', error instanceof Error ? error.message : 'unknown error');
    return connectionResult(request, 'connection_failed');
  }
}
