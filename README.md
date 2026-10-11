# ASCEND

College notices, turned into a plan you follow. A student uploads a circular —
a 4-page PDF, a photo of the notice board, a WhatsApp forward, or their
college's notices page — and ASCEND pulls out every deadline, document, fee
and eligibility rule, plans the work into free time around their timetable,
and keeps them on it with reminders, a checklist, a deadline calendar and an
honest AI coach. English and Telugu.

**Information → Action → Tracking.** Live at
[ascend-one-topaz.vercel.app](https://ascend-one-topaz.vercel.app).

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind 4 · Supabase
(Postgres, Auth, Storage, pg_cron) · Vercel AI SDK with Gemini and Groq · Web Push

---

## What it does

| | |
|---|---|
| **Read a notice** | PDF (text layer or scanned), photos (several notices in one photo become separate notices), pasted text, Android "Share → ASCEND", or a watched notice-board page. Every fact is cited to its page and quote. See [docs/CIRCULARS.md](docs/CIRCULARS.md). |
| **Plan it** | "You have 4 tasks": each step is scheduled in free time before its deadline, around the student's routine (imported from a photo of their timetable). Eligibility and "applies to you" are checked against their academic profile; documents already in their vault are ticked. |
| **Track it** | Checklist and progress ring per notice, deadline calendar with clash warnings and `.ics` export, a four-week deadline radar, a fee tracker, reminders 7/3/1 days before, a 7 am "today's plan", badges (Deadline Slayer, Early Filer, Paperwork Pro). |
| **Add anything** | Ctrl+K capture bar: type ("submit lab record by Friday 5pm"), speak (English or Telugu), or photograph a to-do list — each task placed in free time. |
| **Coach** | Streams answers grounded in the student's own tasks, routine and notices; proposes tasks as confirm cards (nothing is written until tapped); reads attached photos. |
| **Search** | "/" searches notices (including the words inside them), tasks, goals, documents and chats; `/search` adds free study resources (grounded Google search + GitHub) and "Check online" verifies a notice against official sites. |
| **Today** | One timeline for the day: classes from the timetable, timed tasks, free time and deadlines, with an attendance tick on each class and "can miss N more and stay above 75%". |
| **Plans itself** | A notice that arrives on its own (a watched board, Gmail, WhatsApp) is added to the plan when its dates are clear and the source is trusted — with Undo — and waits for review otherwise. Settings → Automation. |
| **Gmail** *(optional)* | Connect one or more mailboxes, read-only. College mail with a deadline becomes a notice. See [docs/GMAIL.md](docs/GMAIL.md). |
| **WhatsApp** *(optional)* | Meta's official Cloud API on your own number: your 1:1 chats in Messages, AI replies to the contacts you choose (availability, your FAQs, taking a message), drafts for anything sensitive. See [docs/WHATSAPP.md](docs/WHATSAPP.md). |
| **Light and dark** | Light by default, with a dark option. See [docs/THEME.md](docs/THEME.md). |

## Quick start

```bash
pnpm install
cp .env.example .env.local   # then fill it in, see below
pnpm dev                     # or: node scripts/dev-clean-env.mjs (see below)
```

`http://localhost:3000`. The app boots without AI keys, push keys or Turnstile —
those features degrade instead of crashing — but it needs Supabase.

`scripts/dev-clean-env.mjs` starts `next dev` without AI keys inherited from the
OS environment (Next.js never lets `.env.local` override an existing variable,
so a stale key in the Windows user environment silently wins). `--tz=GMT-11`
runs the server on another clock — useful for catching server/browser date
mismatches (the production server is UTC; students are UTC+5:30).

## Environment

Every variable is documented inline in [`.env.example`](.env.example). The
minimum to get running:

| Variable | Where it comes from |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | same page |
| `SUPABASE_SERVICE_ROLE_KEY` | same page — **server only, never `NEXT_PUBLIC_`** |
| `GEMINI_API_KEY` / `GROQ_API_KEY` | Google AI Studio / console.groq.com — either works, both give failover |

Anything prefixed `NEXT_PUBLIC_` is shipped to the browser. The service-role key
bypasses every row-level security policy; if it ever reaches the client, treat
it as compromised and rotate it.

## Database

The schema lives in `supabase/migrations/` (18 migrations) and is the source of
truth for the points formula, badge rules, notice tables and search.

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

Highlights:

- `0001–0005` — core schema, RLS, `complete_task()` (points, streaks, levels,
  badges in one transaction).
- `0006` storage buckets (`avatars` public; `circulars`, `documents` private,
  one folder per user) · `0007` pg_cron scheduler.
- `0012` academic profile, routine, documents vault · `0013` circulars, their
  items, `commit_circular()`, reminder log · `0014` notice badges.
- `0015` `search_everything()` (trigram + full text, SECURITY INVOKER) ·
  `0016` watched notice boards.
- `0017`, `0018` — SECURITY DEFINER functions locked down, column-level grants
  on notice boards, one-per-day notification indexes, search in the student's
  timezone.

After any migration, regenerate the types:

```bash
npx supabase gen types typescript --linked --schema public > src/types/database.ts
```

### Where the game rules live

Completing a task is one atomic `complete_task()` call in Postgres. It applies
the streak multiplier, the daily consistency bonus, the streak update, the level
recalculation and badge evaluation together, and returns what changed so the UI
can celebrate accurately.

| Rule | Value |
|---|---|
| Task completed | 10 points |
| Streak multiplier | `× min(1.0 + streak × 0.1, 3.0)` |
| Daily consistency | +5 once per day at ≥70% completion |
| Goal completed | +100, once per goal |
| Badge earned | the badge's own `points_value` |

Levels are cumulative: 0 / 100 / 300 / 600 / 1000 / 1500 / 2200 / 3000 / 4000 /
5500.

## Background jobs

All jobs run through one route, `/api/cron/dispatch`, authenticated with
`CRON_SECRET` (`Authorization: Bearer …`, timing-safe comparison):

- **pg_cron** calls it every 10 minutes with `?tier=frequent` (task reminders,
  quiet-hours queue) and every hour with `?tier=hourly` (missed tasks, streaks,
  nudges, check-ins, summaries, notice reminders, the 7 am plan, notice
  boards). Configure once with `select configure_cron_dispatch('<secret>', '<app url>')`.
- **Vercel** runs it once a day with no tier as a backup (Hobby allows one cron).

Every job works in each user's own timezone and quiet hours, and is idempotent
— a claim row or a unique index stops two overlapping runs from sending twice.

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "http://localhost:3000/api/cron/dispatch?tier=hourly"
```

## Push notifications

```bash
npx web-push generate-vapid-keys
```

Put the public key in `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, the private key in
`VAPID_PRIVATE_KEY`, and set `VAPID_SUBJECT` to a `mailto:` you actually own.
Until all three are set, every push silently no-ops.

## Generated video backgrounds

The PixVerse pipeline is in [`scripts/pixverse/`](scripts/pixverse/README.md).
Rendering spends your own PixVerse credits, so it is not run automatically. No
clip has been generated yet: every entry in
`src/components/visuals/videoAssets.ts` has `generated: false`, so the gradient
is shown and no video is requested. Flip it once the files are in
`public/videos/`.

## Verification

```bash
pnpm verify      # lint + typecheck + test + build
```

The tests (`test/*.test.mjs`, ~125) import the shipped modules through a
path-alias loader: the points and level spec, the AI failover and hedging,
notice extraction cleanup, the scheduler, capture date parsing (run them with
`TZ=UTC` too — production's clock), the SSRF guard and robots.txt matching,
search helpers, the day plan and the fee/radar views.

## Further reading

- [docs/CIRCULARS.md](docs/CIRCULARS.md) — how a notice becomes tasks, and the notice-board watcher
- [docs/AI.md](docs/AI.md) — providers, failover, budgets, and what each feature asks of the AI
- [docs/GMAIL.md](docs/GMAIL.md) — the read-only Gmail connection: setup, what is read, what is stored
- [docs/WHATSAPP.md](docs/WHATSAPP.md) — WhatsApp through Meta's Cloud API: setup, safety limits, what is stored
- [docs/THEME.md](docs/THEME.md) — colour tokens, light and dark, layering rules
- [docs/AUTH-SETUP.md](docs/AUTH-SETUP.md) — Google OAuth, email, Turnstile
- [docs/RATE-LIMITING.md](docs/RATE-LIMITING.md) — limits and the multi-instance caveat
- [docs/PRODUCTION-READINESS.md](docs/PRODUCTION-READINESS.md) — deployment checklist
