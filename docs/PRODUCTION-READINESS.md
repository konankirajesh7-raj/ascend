# ASCEND production readiness

## Local verification

```bash
pnpm verify      # lint + typecheck + test + build
```

All four must be clean before a deploy. `pnpm test` runs against the real `src`
modules, so a drift in the points or level rules fails it.

## Environment

Set every variable in `.env.example` locally **and** in the Vercel project.
`NEXT_PUBLIC_*` values are browser-visible; everything else is server-only.
Never commit `.env.local`, the service-role key, AI keys, or the VAPID private
key.

`createAdminClient()` throws when `SUPABASE_SERVICE_ROLE_KEY` is absent rather
than falling back to the anon key. That is deliberate: the fallback used to make
cron jobs fail confusingly against RLS instead of failing loudly at startup.

## Deployment

- Vercel preset **Next.js**, build command `pnpm build`, Node.js 22.x.
- Set `CRON_SECRET`; Vercel sends it as `Authorization: Bearer …` and the routes
  compare it with `timingSafeEqual`.
- Jobs run through `/api/cron/dispatch`: pg_cron calls it every 10 minutes
  (`?tier=frequent`) and hourly (`?tier=hourly`); `vercel.json`'s one daily cron
  is only a backup (Hobby allows one). Configure pg_cron once with
  `select configure_cron_dispatch('<CRON_SECRET>', '<app url>')`. Hourly runs
  *by design* select only the users whose local hour has arrived — that is how
  per-timezone delivery works. Do not "optimise" them to a single daily UTC run.
- Apply migrations before the first deploy: `npx supabase db push`.
- The server clock is UTC and students are UTC+5:30: never render a date
  computed on the server into a client page (use `useClientToday`), and test
  date logic with `TZ=UTC`.
- Supabase Auth → enable **leaked-password protection** (HaveIBeenPwned) — the
  security advisor flags it as off.

## Security

Implemented in the repo:

- Security headers and CSP in `next.config.ts`; same-origin API CORS in
  `src/proxy.ts` (Next 16 renamed `middleware.ts` to `proxy.ts`).
- API routes authenticate with Supabase and validate bodies with Zod.
- Server-side sliding-window rate limiting — see
  [RATE-LIMITING.md](./RATE-LIMITING.md).
- RLS on every user-owned table; `complete_task()` and `check_badges()` are
  `SECURITY DEFINER` with a pinned `search_path`.

> [!IMPORTANT]
> Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` before taking real
> traffic. Without them the limiter falls back to per-instance memory, which on
> Vercel means the effective limit is multiplied by the instance count.

## Monitoring

- `GET /api/health` — unauthenticated probe returning 200/503 plus boolean
  dependency checks. Point UptimeRobot (or similar) at it.
- Vercel logs and Supabase metrics cover the rest of the initial dashboard.
- Add error tracking (e.g. Sentry) once you have a data-retention policy.

## Steps that cannot be done from this repository

These need a browser and an account. Each is listed with the local artifact that
makes it turnkey.

| Step | Local artifact |
|---|---|
| Google OAuth app + consent screen | [AUTH-SETUP.md](./AUTH-SETUP.md) §2 |
| Supabase email provider + redirect URLs | [AUTH-SETUP.md](./AUTH-SETUP.md) §1 |
| Supabase auth rate limits | [AUTH-SETUP.md](./AUTH-SETUP.md) §4 |
| Cloudflare Turnstile keys | [AUTH-SETUP.md](./AUTH-SETUP.md) §3 |
| Upstash Redis instance | [RATE-LIMITING.md](./RATE-LIMITING.md) |
| Gmail: enable the Gmail API, add the callback URL, set `GOOGLE_CLIENT_ID/SECRET` and `INTEGRATIONS_KEY` | [GMAIL.md](./GMAIL.md) |
| WhatsApp: Meta app, Embedded Signup configuration, webhook, `WHATSAPP_*` variables | [WHATSAPP.md](./WHATSAPP.md) |
| Vercel project, domain, env vars, Analytics | this file |
| Supabase daily backups / PITR (paid plan) | — |
| Custom SMTP for branded auth email | — |
| PixVerse video rendering (spends credits) | [`scripts/pixverse/`](../scripts/pixverse/README.md) |

## Before launch

- [ ] `pnpm verify` clean
- [ ] Migrations applied to the production project
- [ ] Cross-user access attempt fails (RLS spot-check with two accounts)
- [ ] A real push notification arrives on a real device
- [ ] A cron route returns 401 without the secret and 200 with it
- [ ] Account deletion removes every row the export contains
- [ ] Backups enabled and a restore actually tested
