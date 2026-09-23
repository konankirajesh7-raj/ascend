# ASCEND

Ascend turns goals into daily and weekly action, rewards consistency with
points, levels and badges, and pairs it with an AI coach that compares what you
*said* you wanted against what you *actually did* — and says it straight.

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · React Three Fiber
· Supabase (Postgres + Auth + Realtime) · Gemini with a Groq fallback · Web Push

---

## Quick start

```bash
pnpm install
cp .env.example .env.local   # then fill it in, see below
pnpm dev
```

`http://localhost:3000`. The app boots without AI keys, push keys or Turnstile —
those features degrade instead of crashing — but it needs Supabase.

## Environment

Every variable is documented inline in [`.env.example`](.env.example). The
minimum to get running:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page |
| `SUPABASE_SERVICE_ROLE_KEY` | same page — **server only, never `NEXT_PUBLIC_`** |

Anything prefixed `NEXT_PUBLIC_` is shipped to the browser. The service-role key
bypasses every row-level security policy; if it ever reaches the client, treat
it as compromised and rotate it.

## Database

The schema lives in `supabase/migrations/` and is the source of truth for the
points formula, level thresholds and badge rules — not the TypeScript.

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

Three migrations, applied in order:

1. `202603060001_initial_schema` — tables, RLS, indexes, the 15 badge seeds.
2. `202603060002_additional_schema` — milestones, chat sessions, analytics, audits.
3. `202603060003_contract_fixes` — reconciles the SQL layer with the plan and
   with the app: canonical badge shape, the real points formula, level
   recalculation, all-15 badge evaluation, and `complete_task()`.

After any migration, regenerate the types:

```bash
npx supabase gen types typescript --linked --schema public > src/types/database.ts
```

### Where the game rules live

Completing a task is one atomic `complete_task()` call in Postgres. It applies
the streak multiplier, the daily consistency bonus, the streak update, the level
recalculation and badge evaluation together, and returns what changed so the UI
can celebrate accurately. Doing this in the client let points drift from the
spec and fail silently against RLS.

| Rule | Value |
|---|---|
| Task completed | 10 points |
| Streak multiplier | `× min(1.0 + streak × 0.1, 3.0)` |
| Daily consistency | +5 once per day at ≥70% completion |
| Goal completed | +100, once per goal |
| Badge earned | the badge's own `points_value` |

Levels are cumulative: 0 / 100 / 300 / 600 / 1000 / 1500 / 2200 / 3000 / 4000 /
5500.

## Push notifications

```bash
npx web-push generate-vapid-keys
```

Put the public key in `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the private key in
`VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT` to a `mailto:` you actually own.
Until all three are set, every push silently no-ops — the subscribe button still
works, so this failure is easy to miss.

## Background jobs

`vercel.json` schedules eight cron routes. They authenticate with `CRON_SECRET`,
which Vercel sends as `Authorization: Bearer …`, compared with a timing-safe
equality check. Generate a strong value and set it in both the environment and
the Vercel project.

Run one by hand:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/task-reminder
```

The jobs are timezone-aware per user and respect each user's quiet hours; a
notification that lands inside quiet hours is queued and flushed by
`/api/cron/flush-queue` when the window opens.

## Generated video backgrounds

The PixVerse pipeline is in [`scripts/pixverse/`](scripts/pixverse/README.md) —
prompt manifest, generation script and an ffmpeg post-process step. Rendering
spends your own PixVerse credits, so it is not run automatically. The app looks
finished without the videos: `PixVerseBackground` paints its gradient underneath
and keeps it when no clip is present.

## Verification

```bash
pnpm verify      # lint + typecheck + test + build
```

or individually:

```bash
pnpm lint
pnpm typecheck
pnpm test        # unit tests against the real src modules
pnpm build
```

`test/verify-system.test.mjs` imports the shipped modules through a path-alias
loader rather than re-declaring the formulas, so a change that breaks the points
or level spec fails the suite.

## Further reading

- [docs/AUTH-SETUP.md](docs/AUTH-SETUP.md) — Google OAuth, email, Turnstile
- [docs/RATE-LIMITING.md](docs/RATE-LIMITING.md) — limits and the multi-instance caveat
- [docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md) — deployment checklist
