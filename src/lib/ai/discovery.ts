import type { AIProvider } from './registry';
import { providerKey } from './keys';

/**
 * Which models each provider serves right now, so the registry can skip a
 * retired one instead of sending every request into a 404 (the
 * gemini-2.0-flash outage). Cached per server instance.
 *
 * A failed lookup returns null — "unknown" — and the registry then trusts its
 * candidate list as before. Discovery can only ever narrow the choice; it must
 * never be the reason the coach is down.
 */

const TTL_MS = 30 * 60 * 1000;
const FAILURE_TTL_MS = 2 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 2_500;

interface CacheEntry {
  models: Set<string> | null;
  expires: number;
}

const cache = new Map<AIProvider, CacheEntry>();
const inflight = new Map<AIProvider, Promise<Set<string> | null>>();

async function fetchJson(url: string, headers: Record<string, string>) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`model list returned ${response.status}`);
  return (await response.json()) as unknown;
}

async function listGemini(key: string): Promise<Set<string>> {
  const body = (await fetchJson(
    'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
    { 'x-goog-api-key': key },
  )) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };

  const ids = (body.models ?? [])
    .filter((model) => model.supportedGenerationMethods?.includes('generateContent') ?? true)
    .map((model) => model.name?.replace(/^models\//, ''))
    .filter((id): id is string => Boolean(id));
  return new Set(ids);
}

async function listGroq(key: string): Promise<Set<string>> {
  const body = (await fetchJson('https://api.groq.com/openai/v1/models', {
    Authorization: `Bearer ${key}`,
  })) as { data?: { id?: string; active?: boolean }[] };

  const ids = (body.data ?? [])
    .filter((model) => model.active !== false)
    .map((model) => model.id)
    .filter((id): id is string => Boolean(id));
  return new Set(ids);
}

async function lookup(provider: AIProvider, key: string): Promise<Set<string> | null> {
  try {
    const models = provider === 'gemini' ? await listGemini(key) : await listGroq(key);
    // An empty list is more likely a changed response shape than a provider
    // that serves nothing — treat it as unknown rather than filtering all out.
    const result = models.size ? models : null;
    cache.set(provider, { models: result, expires: Date.now() + (result ? TTL_MS : FAILURE_TTL_MS) });
    return result;
  } catch (error) {
    console.warn(`[ai] ${provider} model discovery failed:`, error instanceof Error ? error.message : error);
    cache.set(provider, { models: null, expires: Date.now() + FAILURE_TTL_MS });
    return null;
  }
}

export async function availableModels(provider: AIProvider): Promise<Set<string> | null> {
  const key = providerKey(provider);
  if (!key) return null;

  const cached = cache.get(provider);
  if (cached && cached.expires > Date.now()) return cached.models;

  const pending = inflight.get(provider);
  if (pending) return pending;

  const request = lookup(provider, key).finally(() => inflight.delete(provider));
  inflight.set(provider, request);
  return request;
}

/** A model the provider rejected as unknown: forget the list so the next call re-checks. */
export function invalidateModels(provider: AIProvider) {
  cache.delete(provider);
}
