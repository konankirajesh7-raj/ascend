# College notices: Information → Action → Tracking

How a circular becomes a plan. Code: `src/lib/circulars/`, `src/lib/ai/circular.ts`,
`src/app/api/circulars/`, `src/components/circulars/`, migrations `0013`–`0016`.

## 1. Information — getting the notice in

| Way in | Path |
|---|---|
| Upload (PDF or photos, up to 8 files / 20 MB) | The browser shrinks photos and uploads straight to the private `circulars` bucket (Vercel's request limit is ~4.5 MB), then calls `POST /api/circulars`. |
| Paste text (a WhatsApp message) | `POST /api/circulars` with `text`. |
| Android "Share → ASCEND" | The PWA's share target posts to `/share`, which uploads, creates the notice and reads it in the background (`after()`), then opens it. |
| Sample | "Try a sample 4-page scholarship circular" — `public/samples/scholarship-circular.pdf`. |
| Watched notice board | See §4. |

`createCircular` (`src/lib/circulars/server.ts`):

1. Loads the files under the student's own RLS and checks each by its **magic
   bytes**, not its name (PDF, JPG, PNG, WebP; HEIC gets a clear message).
2. Reads a PDF's text layer locally (`unpdf`), so a text-only model can read it
   when vision models are busy; a caption shared with a PDF is added, never
   substituted.
3. De-duplicates by content hash — the same notice twice opens the first copy.
4. Inserts the row as `processing` and runs the AI read (§ docs/AI.md).

The extraction (`src/lib/circulars/schema.ts`) returns the title, issuer,
reference, English and Telugu summaries, audience (programme, branch, year,
section), eligibility, deadlines, actions, documents, fees (with late fines),
events and — for a corrigendum — which notice it revises. **Every fact carries
its page, a short quote and a confidence**; low-confidence fields are flagged
in the review. `cleanExtraction` normalises dates and times, recovers a time
from the quote when the model dropped it, and drops fines and conditional
steps that are not tasks.

A photo with several notices is transcribed once, split on the transcriber's
`=== NOTICE ===` markers, and each part is structured as its own notice;
fragments with nothing to act on are dropped.

A corrigendum is linked to the notice it revises (by reference or title); the
older one is shown as replaced.

## 2. Action — the review screen

`buildReviewItems` + `scheduleItems` (`src/lib/circulars/logic.ts`):

- **Applies to you?** Audience against the academic profile (branch aliases
  such as ECE/"Electronics and Communication" are normalised).
- **Eligibility verdict** with reasons (CGPA, income, hostel/day scholar).
- **Documents** already in the student's vault are ticked.
- **"You have N tasks"** — one task per real step (a payment and its deadline
  line are one task; an event keeps its own date, time and venue). Each is
  placed in free time before its deadline around the routine: evenings first,
  a buffer day for urgent items when there is room, the deadline day itself
  (before the stated time) when there is not, and a "no time left" warning
  otherwise. Priority escalates as a deadline gets close.
- Everything is editable; nothing is saved until **Add to my plan**, which
  calls `commit_circular()` — goal, tasks and checklist in one transaction.

## 3. Tracking

- **Checklist** per notice with a progress ring; ticking an item completes its
  task through `set_circular_item_done` (points, streak, badges).
- **Reminders** 7, 3 and 1 day before, on the day and the day after, once each
  (`reminder_log` claims a step before sending), in the student's timezone and
  quiet hours (`/api/cron/circular-reminders`).
- **Deadline calendar** (`/calendar`) with clash warnings (three separate
  notices due in a week), `.ics` export, and the **deadline radar** — four weeks
  rated free / light / busy / heavy.
- **Fees** — total owed, due dates, fines if late, one tap to mark paid.
- **Today's plan** on the dashboard and at 7 am: notice deadlines within three
  days, slipped tasks with a free slot today, free time left.
- **Ask this notice** — answers from the notice only, citing pages, "not
  stated" instead of guessing.
- **Check online** — looks the key facts up on the web and reports matches,
  differences or nothing found, marking official (.gov.in / .ac.in …) sources.
  A verdict with no source behind it is reported as "not found". It never
  edits the notice.
- **Class-rep digest** — a WhatsApp-ready summary (English or Telugu) to forward.
- The coach sees one line per live notice (steps done, next due, papers
  missing, fees unpaid) and brings it up when it matters.
- Badges: Deadline Slayer, Early Filer, Paperwork Pro.

## 4. Watching a college notice board

`src/lib/noticeboard/`, `/api/notice-sources`, `/api/cron/notice-boards`.

A student adds their college's public notices page (up to three). The first
visit only records the notices already there. Afterwards the page is visited
every six hours (or on **Check now**); new PDFs and notice pages are read, then
handed to the planner (§5): a clear one goes into the plan with an "added —
undo" notification, the rest into the review inbox with a "New notice"
notification that says why.

Fetching a URL a student typed, from our server, is guarded:

- https only, default port, no credentials in the URL;
- every DNS answer and every redirect hop must be a public address — private,
  loopback, link-local/cloud-metadata, CGNAT, multicast, IPv4-mapped/compatible
  IPv6 (in any spelling), 6to4 and Teredo are refused;
- bodies are capped (2 MB pages, 10 MB PDFs) and every fetch is time-limited;
- robots.txt is honoured, matched without regular expressions so a hostile
  rule cannot stall the server;
- each visit is bounded (imports per visit, a time budget that aborts the AI
  read), a board is stamped as checked when a run picks it up, dead links are
  settled, and students can only add, rename, pause or remove a board — the
  scheduling columns are written by the server.

A sample board for demos: `/samples/notice-board.html`.

## 5. Automatic planning, with undo

`src/lib/autoplan/`, migration `…_autoplan.sql`, `test/autoplan.test.mjs`.

A notice the student uploads is always reviewed by them. A notice that
**arrives on its own** — a watched board today; Gmail and WhatsApp next — goes
through `autoPlan(db, userId, circularId, { trusted, via })`, which runs the
same review a student would (`buildReviewItems`, `scheduleItems`, the audience
and eligibility verdicts) and then `decideAutoPlan` (pure):

| It waits for review when… | Shown as |
|---|---|
| automatic adding is off | "Automatic adding is turned off." |
| it revises an earlier notice | "This changes an earlier notice…" |
| the source is not one the student chose | "…a sender you have not marked as trusted." |
| it is for someone else, or that cannot be checked | "It does not look like it is for you." / "It may not apply to you…" |
| the student is not eligible (strict: or eligibility needs checking) | "You may not be eligible." |
| there is nothing to schedule, or no date at all | "Nothing to schedule…" / "No clear date…" |
| a step was read with confidence under 0.8 (strict: 0.9) | "A step was hard to read: …" |
| a deadline has already passed | "A deadline in it has already passed." |
| no free slot fits before the deadline | "There is no free time before the deadline…" |
| it has more than 8 steps | "It has N steps. Check the list…" |
| 10 notices (the student's own limit) were added in the last 24 h | "Today's limit…" |

Otherwise its steps are committed exactly as the review screen would
(`buildCommitPayload`), and the student gets an `auto_added` notification. The
reason a notice waits is stored in `circulars.auto_reason` and shown in the
Inbox ("Waiting for you: …") and on the notice.

**In the database.** `commit_circular_as(p_user, …)` is the one place a notice
becomes a goal, tasks and checklist; only the service role may call it.
`commit_circular()` is the signed-in wrapper the review screen uses. Every
commit stamps what it creates with an `import_batch_id`, and
`undo_import(batch)` takes exactly that batch out again — tasks, checklist and
goal — returning the notice to review. Undo is all or nothing: once a task
from the batch has been completed or skipped it is refused, and a goal the
student has added their own tasks to is kept. `autoPlan` claims a notice
(`auto_checked_at`) before planning it, so a cron overlapping a retry never
plans it twice.

**In the app.** Inbox tabs *To review · Added automatically · All*; an
"Added automatically — Undo" banner on the notice; Settings → Automation
(on/off, balanced or strict, the daily limit, trusted mail senders and
WhatsApp contacts — stored in `profiles.automation`, read through
`parseAutomation`).

**Not using up the free AI tier.** Reads nobody asked for stop for the day
once a student's AI use passes `AUTO_AI_CEILING` attempts
(`src/lib/ai/budget.ts`, counted from `ai_events`); the board is tried again
later. Uploads, the coach and capture are never held back by it.
