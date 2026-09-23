# Rate limiting

Implementation: [`src/lib/utils/rate-limit.ts`](../src/lib/utils/rate-limit.ts).

## How it works

A **sliding window**: every allowed request appends a timestamp to a per-key
list, and each check first discards timestamps older than the window. A fixed
window would let a caller spend the whole budget at `:59` and the whole budget
again at `:00`; the sliding window does not.

Enforcement is **server-side** — in route handlers and in `src/proxy.ts`. It is
never the browser's job. An earlier version called the limiter from `'use
client'` components, which meant the counter lived in the visitor's own tab and
a page reload reset it.

## Storage backends

| Backend | Correct when | Selected when |
|---|---|---|
| `memoryStore` | single instance only | no Upstash env vars set |
| `upstashStore` | across all instances | `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` set |

`isDistributedRateLimiting()` reports which one is live.

> [!IMPORTANT]
> **On Vercel, the in-memory backend does not really limit anything.** Each
> serverless instance keeps its own Map, so the effective limit is
> `maxRequests × instances`, and instances are created and discarded per
> traffic. Treat memory mode as development-only. Set the two Upstash variables
> before you take real signups.

Upstash is reached over its REST API with a 1.5s timeout. If Upstash is
unreachable the limiter fails **open** (requests are allowed) rather than
locking every user out of the product — that is the right trade for this app,
but it does mean an Upstash outage removes the protection.

## The limits

From plan sections 1B and 8.3. Auth limits are per IP; AI and account limits are
per user.

| Key | Limit | Window |
|---|---|---|
| `login` | 5 | 1 min |
| `signup` | 3 | 1 min |
| `passwordReset` | 2 | 10 min |
| `authBurst` (all `/api/auth/*`, in the proxy) | 20 | 1 min |
| `aiChat` | 30 | 1 hour |
| `aiPlanGeneration` | 10 | 1 hour |
| `aiDailySummary` | 2 | 24 hours |
| `aiWeeklySummary` | 1 | 7 days |
| `aiAdjustment` | 5 | 24 hours |
| `profileUpdate` | 30 | 1 hour |
| `accountExport` | 3 | 1 hour |
| `accountDelete` | 2 | 24 hours |
| `notifications` | 60 | 1 hour |

`authBurst` is a coarse ceiling applied before a request reaches a handler; the
per-endpoint numbers above stay authoritative.

## CAPTCHA escalation

After `CAPTCHA_AFTER_FAILURES` (3) failed logins from one IP within
`LOGIN_FAILURE_WINDOW_MS` (15 minutes), the next attempt must carry a valid
Cloudflare Turnstile token. This is a *gate*, not a block: the request is not
rejected for being over a limit, it just has to prove it is human.

With `NEXT_PUBLIC_TURNSTILE_SITE_KEY` unset the widget never renders and the
gate never engages — the rate limit above still applies. See
[AUTH-SETUP.md](./AUTH-SETUP.md).

## Client identification

`clientIp(headers)` reads the proxy chain (`x-forwarded-for`, then
`x-real-ip`). Behind Vercel this is the real client address. If you deploy
behind a different proxy, confirm it sets one of those headers — otherwise every
visitor shares one bucket.
