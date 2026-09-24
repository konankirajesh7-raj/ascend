// Sliding-window rate limiter.
//
// Storage is pluggable. Two backends ship here:
//   * `memoryStore`  - an in-process Map. Correct inside one server instance.
//   * `upstashStore` - Upstash Redis over its REST API. Correct across every
//                      instance, and the only backend that actually holds on a
//                      multi-instance deploy such as Vercel.
//
// The honest caveat and the deployment steps live in docs/RATE-LIMITING.md.

export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the window has room again. */
  resetIn: number;
  limit: number;
}

export const RATE_LIMITS = {
  login: { maxRequests: 5, windowMs: 60 * 1000 },
  signup: { maxRequests: 3, windowMs: 60 * 1000 },
  passwordReset: { maxRequests: 2, windowMs: 10 * 60 * 1000 },
  aiChat: { maxRequests: 30, windowMs: 60 * 60 * 1000 },
  aiPlanGeneration: { maxRequests: 10, windowMs: 60 * 60 * 1000 },
  aiDailySummary: { maxRequests: 2, windowMs: 24 * 60 * 60 * 1000 },
  aiWeeklySummary: { maxRequests: 1, windowMs: 7 * 24 * 60 * 60 * 1000 },
  aiAdjustment: { maxRequests: 5, windowMs: 24 * 60 * 60 * 1000 },
  profileUpdate: { maxRequests: 30, windowMs: 60 * 60 * 1000 },
  accountExport: { maxRequests: 3, windowMs: 60 * 60 * 1000 },
  accountDelete: { maxRequests: 2, windowMs: 24 * 60 * 60 * 1000 },
  notifications: { maxRequests: 60, windowMs: 60 * 60 * 1000 },
  /**
   * Coarse burst ceiling across every /api/auth/* endpoint, applied in the
   * proxy so a flood is shed before it reaches a route handler. Deliberately
   * looser than the per-endpoint numbers above, which stay authoritative.
   */
  authBurst: { maxRequests: 20, windowMs: 60 * 1000 },
} as const;

/**
 * Failed logins from one IP that are tolerated before the CAPTCHA gate turns
 * on. This is a counter, not a limit: reaching it does not block the request,
 * it only demands a Turnstile token on the next attempt (plan item P1-07).
 */
export const CAPTCHA_AFTER_FAILURES = 3;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

/* -------------------------------------------------------------------------- */
/* In-process sliding window                                                   */
/* -------------------------------------------------------------------------- */

/** Hit timestamps per key, oldest first. */
const hits = new Map<string, number[]>();

/** Safety valve so a flood of unique keys cannot grow the Map without bound. */
const MAX_TRACKED_KEYS = 20_000;
const LONGEST_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function prune(now: number) {
  for (const [key, timestamps] of hits) {
    if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= now - LONGEST_WINDOW_MS) {
      hits.delete(key);
    }
  }
}

function recent(key: string, now: number, windowMs: number): number[] {
  const windowStart = now - windowMs;
  const stored = hits.get(key);
  if (!stored) return [];
  // Timestamps are appended in order, so the survivors are always a suffix.
  let first = 0;
  while (first < stored.length && stored[first] <= windowStart) first += 1;
  const live = first === 0 ? stored : stored.slice(first);
  if (live.length === 0) hits.delete(key);
  else hits.set(key, live);
  return live;
}

/**
 * Synchronous sliding-window check against the in-process store.
 * Kept for callers that already run inside a single request handler and do not
 * need cross-instance accuracy (the AI and account routes). Prefer
 * `consumeRateLimit` for anything unauthenticated.
 */
export function checkRateLimit(key: string, config: RateLimitConfig): RateLimitResult {
  const now = Date.now();
  const live = recent(key, now, config.windowMs);

  if (live.length >= config.maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetIn: Math.max(1, live[0] + config.windowMs - now),
      limit: config.maxRequests,
    };
  }

  live.push(now);
  hits.set(key, live);
  if (hits.size > MAX_TRACKED_KEYS) prune(now);

  return {
    allowed: true,
    remaining: config.maxRequests - live.length,
    resetIn: Math.max(1, live[0] + config.windowMs - now),
    limit: config.maxRequests,
  };
}

/**
 * Gives back the most recent hit on this key. For work that is charged up
 * front but should only count when it succeeds — an AI call that failed on our
 * side must not eat into the user's hourly allowance.
 */
export function refundRateLimit(key: string) {
  const stored = hits.get(key);
  if (!stored?.length) return;
  stored.pop();
  if (stored.length === 0) hits.delete(key);
}

/* -------------------------------------------------------------------------- */
/* Pluggable store                                                             */
/* -------------------------------------------------------------------------- */

export interface RateLimitStore {
  readonly name: string;
  /** Count this hit and report whether it is allowed. */
  consume(key: string, config: RateLimitConfig): Promise<RateLimitResult>;
  /** Append a hit unconditionally (counters, not limits). Returns the new count. */
  record(key: string, windowMs: number): Promise<number>;
  /** Hits currently inside the window, without recording one. */
  count(key: string, windowMs: number): Promise<number>;
  /** Forget every hit for this key. */
  clear(key: string): Promise<void>;
}

const memoryStore: RateLimitStore = {
  name: 'memory',
  async consume(key, config) {
    return checkRateLimit(key, config);
  },
  async record(key, windowMs) {
    const now = Date.now();
    const live = recent(key, now, windowMs);
    live.push(now);
    hits.set(key, live);
    if (hits.size > MAX_TRACKED_KEYS) prune(now);
    return live.length;
  },
  async count(key, windowMs) {
    return recent(key, Date.now(), windowMs).length;
  },
  async clear(key) {
    hits.delete(key);
  },
};

/* -------------------------------------------------------------------------- */
/* Upstash Redis REST backend                                                  */
/* -------------------------------------------------------------------------- */

// One round trip each, so the check stays atomic across instances. Written
// against the plain REST endpoint rather than a client library so the module
// also runs unchanged in the edge runtime.

const CONSUME_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local max = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local used = redis.call('ZCARD', key)
local reset = window
local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
if oldest[2] then
  reset = math.ceil(tonumber(oldest[2]) + window - now)
end
if reset < 1 then reset = 1 end
if used >= max then
  return {0, 0, reset}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
if used == 0 then reset = window end
return {1, max - used - 1, reset}
`;

const RECORD_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local member = ARGV[3]
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return redis.call('ZCARD', key)
`;

const COUNT_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
return redis.call('ZCARD', key)
`;

const UPSTASH_TIMEOUT_MS = 1500;

function upstashCredentials() {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

async function upstashCommand(command: unknown[]): Promise<unknown> {
  const credentials = upstashCredentials();
  if (!credentials) throw new Error('Upstash credentials are not configured');

  const response = await fetch(credentials.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${credentials.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
    cache: 'no-store',
    signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
  });

  const payload = (await response.json()) as { result?: unknown; error?: string };
  if (!response.ok || payload.error) {
    throw new Error(payload.error ?? `Upstash responded ${response.status}`);
  }
  return payload.result;
}

function redisKey(key: string) {
  return `ascend:ratelimit:${key}`;
}

function uniqueMember(now: number) {
  return `${now}-${Math.random().toString(36).slice(2, 10)}`;
}

const upstashStore: RateLimitStore = {
  name: 'upstash',
  async consume(key, config) {
    const now = Date.now();
    const result = await upstashCommand([
      'EVAL',
      CONSUME_SCRIPT,
      '1',
      redisKey(key),
      String(now),
      String(config.windowMs),
      String(config.maxRequests),
      uniqueMember(now),
    ]);
    if (!Array.isArray(result) || result.length < 3) {
      throw new Error('Unexpected Upstash reply for the sliding-window script');
    }
    const [allowed, remaining, resetIn] = result.map(Number);
    return {
      allowed: allowed === 1,
      remaining: Math.max(0, remaining),
      resetIn: Math.max(1, resetIn),
      limit: config.maxRequests,
    };
  },
  async record(key, windowMs) {
    const now = Date.now();
    const result = await upstashCommand([
      'EVAL',
      RECORD_SCRIPT,
      '1',
      redisKey(key),
      String(now),
      String(windowMs),
      uniqueMember(now),
    ]);
    return Number(result) || 0;
  },
  async count(key, windowMs) {
    const result = await upstashCommand([
      'EVAL',
      COUNT_SCRIPT,
      '1',
      redisKey(key),
      String(Date.now()),
      String(windowMs),
    ]);
    return Number(result) || 0;
  },
  async clear(key) {
    await upstashCommand(['DEL', redisKey(key)]);
  },
};

/* -------------------------------------------------------------------------- */
/* Store selection                                                             */
/* -------------------------------------------------------------------------- */

let overrideStore: RateLimitStore | null = null;

/** Swap the backend (tests, or a different provider). Pass null to reset. */
export function setRateLimitStore(store: RateLimitStore | null) {
  overrideStore = store;
}

export function activeRateLimitStore(): RateLimitStore {
  if (overrideStore) return overrideStore;
  return upstashCredentials() ? upstashStore : memoryStore;
}

/** True when limits are shared by every server instance. */
export function isDistributedRateLimiting(): boolean {
  return activeRateLimitStore().name !== 'memory';
}

let degradedWarningShown = false;

function warnDegraded(error: unknown) {
  if (degradedWarningShown) return;
  degradedWarningShown = true;
  console.warn(
    '[rate-limit] The shared store is unreachable; falling back to this instance’s memory. ' +
      'Limits are no longer enforced across instances. Cause:',
    error instanceof Error ? error.message : error
  );
}

async function withFallback<T>(
  run: (store: RateLimitStore) => Promise<T>,
  fallback: () => Promise<T>
): Promise<T> {
  const store = activeRateLimitStore();
  if (store.name === 'memory') return fallback();
  try {
    return await run(store);
  } catch (error) {
    warnDegraded(error);
    return fallback();
  }
}

/** Count this hit against `key` and report whether it is allowed. */
export function consumeRateLimit(key: string, config: RateLimitConfig): Promise<RateLimitResult> {
  return withFallback(
    (store) => store.consume(key, config),
    () => memoryStore.consume(key, config)
  );
}

/** Append a hit to a counter (no limit applied). Returns the new count. */
export function recordRateLimitHit(key: string, windowMs: number): Promise<number> {
  return withFallback(
    (store) => store.record(key, windowMs),
    () => memoryStore.record(key, windowMs)
  );
}

/** Read a counter without recording a hit. */
export function countRateLimitHits(key: string, windowMs: number): Promise<number> {
  return withFallback(
    (store) => store.count(key, windowMs),
    () => memoryStore.count(key, windowMs)
  );
}

/** Forget every hit for a key, e.g. after a successful login. */
export function clearRateLimit(key: string): Promise<void> {
  return withFallback(
    (store) => store.clear(key),
    () => memoryStore.clear(key)
  );
}

/* -------------------------------------------------------------------------- */
/* Request helpers                                                             */
/* -------------------------------------------------------------------------- */

/**
 * Best-effort client IP. On Vercel `x-forwarded-for` is set by the platform and
 * the left-most entry is the real client; behind any other proxy this header is
 * only as trustworthy as that proxy.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return headers.get('x-real-ip')?.trim() || '127.0.0.1';
}

/** Seconds to put in a `Retry-After` header. */
export function retryAfterSeconds(result: RateLimitResult): number {
  return Math.max(1, Math.ceil(result.resetIn / 1000));
}
