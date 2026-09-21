# ASCEND production readiness

## Local verification

```bash
pnpm lint
pnpm exec tsc --noEmit
pnpm build
```

Set every variable in `.env.example` in the local environment and in the Vercel
project settings. `NEXT_PUBLIC_*` values are browser-visible; all other values
are server-only. Never commit `.env.local`, service-role keys, AI keys, or VAPID
private keys.

## Deployment

- Vercel preset: **Next.js**, build command `pnpm build`, Node.js 22.x.
- Set `CRON_SECRET`; Vercel Cron sends it as `Authorization: Bearer ...`.
- `vercel.json` schedules reminders every 15 minutes, daily summaries once per
  day, weekly summaries on Sunday, and streak checks once per day (UTC).
- Configure the production Supabase URL, auth redirect URLs, OAuth provider,
  SMTP, Auth rate limits, RLS policies, daily backups/PITR, and VAPID settings
  in their provider dashboards.

## Security and operations

Security headers and same-origin API CORS are configured in `next.config.ts` and
`src/middleware.ts`. API routes authenticate with Supabase, validate JSON with
Zod, and apply per-user rate limits. The limiter is intentionally in-memory;
for multi-instance enforcement, add a provider-backed limiter before launch.

Use Vercel logs/Analytics and Supabase metrics for the initial dashboard.
Add uptime alerts (for example UptimeRobot) and error tracking only after
credentials and a data-retention policy are approved. Back up and restore-test
Supabase data before launch.

## External blockers

Local builds cannot verify Supabase CLI authentication, a Vercel deployment,
provider OAuth/SMTP/rate-limit settings, real monitoring alerts, push delivery,
or production backups. Complete those checks with authenticated accounts and
real production values; no external service is mocked by this project.
