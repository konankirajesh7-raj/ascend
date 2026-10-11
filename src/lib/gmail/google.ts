import { createHash } from 'node:crypto';
import 'server-only';
import { readBoundedText } from './http';
import { safeAppOrigin } from './origin';

const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1';
const GMAIL_READONLY = 'https://www.googleapis.com/auth/gmail.readonly';

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type: string;
  id_token?: string;
}

export interface GoogleAccountIdentity {
  sub: string;
  email: string;
  email_verified: boolean;
}

export class GoogleApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

function configured(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed && !/^your[-_]/i.test(trimmed) ? trimmed : null;
}

/** OAuth client settings are server-only; never forward these to the browser. */
export function googleOAuthConfig(requestUrl?: string): GoogleOAuthConfig | null {
  const clientId = configured(process.env.GOOGLE_CLIENT_ID);
  const clientSecret = configured(process.env.GOOGLE_CLIENT_SECRET);
  if (!clientId || !clientSecret) return null;

  const origin = safeAppOrigin(requestUrl);
  if (!origin) return null;
  return {
    clientId,
    clientSecret,
    redirectUri: new URL('/api/integrations/google/callback', origin).toString(),
  };
}

async function readJson<T>(response: Response): Promise<T> {
  const raw = await readBoundedText(response, 5_000_000);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Google returned an invalid response.');
  }
  if (!response.ok) {
    const body = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    const error = typeof body.error === 'string' ? body.error : 'google_request_failed';
    const description = body.error_description;
    throw new GoogleApiError(
      error === 'invalid_grant' ? 'Google access needs to be reconnected.' : 'Google could not complete the request.',
      response.status,
      error === 'invalid_grant' ? error : typeof description === 'string' ? description.slice(0, 120) : error,
    );
  }
  return parsed as T;
}

export function createGoogleAuthorizationUrl(config: GoogleOAuthConfig, state: string, verifier: string) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', `openid email ${GMAIL_READONLY}`);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent select_account');
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', createCodeChallenge(verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  return url;
}

export function createCodeChallenge(verifier: string) {
  return createHash('sha256').update(verifier).digest('base64url');
}

export async function exchangeGoogleCode(
  config: GoogleOAuthConfig,
  code: string,
  verifier: string,
): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: verifier,
  });
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  });
  return readJson<GoogleTokenResponse>(response);
}

export async function refreshGoogleAccessToken(
  config: GoogleOAuthConfig,
  refreshToken: string,
): Promise<GoogleTokenResponse> {
  const body = new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });
  const response = await fetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(12_000),
    cache: 'no-store',
  });
  return readJson<GoogleTokenResponse>(response);
}

export async function fetchGoogleIdentity(accessToken: string): Promise<GoogleAccountIdentity> {
  const response = await fetch(USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(8_000),
    cache: 'no-store',
  });
  const identity = await readJson<GoogleAccountIdentity>(response);
  if (!identity.sub || !identity.email || identity.email_verified !== true) {
    throw new Error('Google did not confirm a verified email address.');
  }
  return { ...identity, email: identity.email.trim().toLowerCase() };
}

export async function revokeGoogleToken(token: string): Promise<boolean> {
  try {
    const response = await fetch(OAUTH_REVOKE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function gmailRequest<T>(
  accessToken: string,
  path: string,
  query?: Record<string, string | readonly string[]>,
  timeoutMs = 20_000,
) {
  const url = new URL(`${GMAIL_API}${path}`);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (Array.isArray(value)) value.forEach((entry) => url.searchParams.append(key, entry));
    else url.searchParams.set(key, value as string);
  }
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  return readJson<T>(response);
}

export async function gmailMessageBodyRequest(accessToken: string, path: string, maxBytes = 5_000_000) {
  const url = new URL(`${GMAIL_API}${path}`);
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(20_000),
    cache: 'no-store',
  });
  // Bound streamed bytes before parsing; a missing Content-Length header must
  // not let a large message or attachment consume unbounded memory.
  const raw = await readBoundedText(response, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Google returned an invalid email response.');
  }
  if (!response.ok) {
    const reason = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>).error : null;
    throw new GoogleApiError('Google could not read this email.', response.status, typeof reason === 'string' ? reason : undefined);
  }
  return parsed;
}

export { GMAIL_READONLY };
