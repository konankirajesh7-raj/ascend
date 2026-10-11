import { timingSafeEqual } from 'node:crypto';
import { hasValidIntegrationKeyring } from '@/lib/crypto/secretbox';

export const WHATSAPP_STATE_COOKIE = 'ascend_whatsapp_oauth';
export const WHATSAPP_STATE_COOKIE_PATH = '/api/integrations/whatsapp';
export const WHATSAPP_STATE_MAX_AGE_SECONDS = 10 * 60;
export const WHATSAPP_STATE_MAX_AGE_MS = WHATSAPP_STATE_MAX_AGE_SECONDS * 1000;

const PLACEHOLDER = /^(?:your[-_]|change[-_]?me|replace[-_]?me|example)/i;
const META_ID = /^\d{1,32}$/;
const GRAPH_VERSION = /^v\d{2}\.\d$/;

export interface WhatsAppServerConfig {
  appId: string;
  appSecret: string;
  configId: string;
  verifyToken: string;
  graphApiVersion: string;
}

export interface WhatsAppOAuthState {
  state: string;
  userId: string;
  issuedAt: number;
}

function usableValue(value: string | undefined): value is string {
  return Boolean(value?.trim() && !PLACEHOLDER.test(value.trim()));
}

export function isGraphApiVersion(value: string | undefined): value is string {
  return Boolean(value && GRAPH_VERSION.test(value));
}

export function isMetaId(value: unknown): value is string {
  return typeof value === 'string' && META_ID.test(value);
}

export function whatsappSetupStatus() {
  const appId = process.env.WHATSAPP_APP_ID?.trim() ?? '';
  const appSecret = process.env.WHATSAPP_APP_SECRET?.trim() ?? '';
  const configId = process.env.WHATSAPP_CONFIG_ID?.trim() ?? '';
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN?.trim() ?? '';
  const graphApiVersion = process.env.WHATSAPP_GRAPH_API_VERSION?.trim() ?? '';
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';

  const missingConfiguration: string[] = [];
  if (!isMetaId(appId)) missingConfiguration.push('WHATSAPP_APP_ID');
  if (!usableValue(appSecret)) missingConfiguration.push('WHATSAPP_APP_SECRET');
  if (!isMetaId(configId)) missingConfiguration.push('WHATSAPP_CONFIG_ID');
  if (!usableValue(verifyToken) || verifyToken.length < 16) missingConfiguration.push('WHATSAPP_VERIFY_TOKEN');
  if (!isGraphApiVersion(graphApiVersion)) missingConfiguration.push('WHATSAPP_GRAPH_API_VERSION');
  if (!hasValidIntegrationKeyring()) missingConfiguration.push('INTEGRATIONS_KEY');
  if (!usableValue(supabaseUrl)) missingConfiguration.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!usableValue(serviceRoleKey)) missingConfiguration.push('SUPABASE_SERVICE_ROLE_KEY');

  const configured = missingConfiguration.length === 0;
  return {
    configured,
    missingConfiguration,
    publicConfig: configured ? { appId, configId, graphApiVersion } : null,
  };
}

export function whatsappServerConfig(): WhatsAppServerConfig | null {
  const status = whatsappSetupStatus();
  if (!status.configured) return null;
  return {
    appId: process.env.WHATSAPP_APP_ID!.trim(),
    appSecret: process.env.WHATSAPP_APP_SECRET!.trim(),
    configId: process.env.WHATSAPP_CONFIG_ID!.trim(),
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN!.trim(),
    graphApiVersion: process.env.WHATSAPP_GRAPH_API_VERSION!.trim(),
  };
}

/** Strict same-origin gate for state-changing browser requests. */
export function isStrictSameOriginRequest(request: Request): boolean {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

function sameSecret(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

export function createOAuthStateCookie(state: string, userId: string, issuedAt = Date.now()): string {
  const value: WhatsAppOAuthState = { state, userId, issuedAt };
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function validateOAuthStateCookie(
  cookieValue: string | undefined,
  submittedState: unknown,
  userId: string,
  now = Date.now(),
): boolean {
  if (!cookieValue || cookieValue.length > 2048 || typeof submittedState !== 'string') return false;
  try {
    const decoded = Buffer.from(cookieValue, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<WhatsAppOAuthState>;
    if (
      typeof parsed.state !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(parsed.state) ||
      typeof parsed.userId !== 'string' || parsed.userId.length > 100 ||
      typeof parsed.issuedAt !== 'number' || !Number.isFinite(parsed.issuedAt)
    ) return false;

    const age = now - parsed.issuedAt;
    return age >= -60_000 && age <= WHATSAPP_STATE_MAX_AGE_MS &&
      parsed.userId === userId && sameSecret(parsed.state, submittedState);
  } catch {
    return false;
  }
}
