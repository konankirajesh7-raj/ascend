# PixVerse asset pipeline (P2-01 … P2-06)

Four short background clips carry the "wow" layer of Ascend: the landing hero, the
dashboard ambient wash, the celebration burst and the coach ambient. This folder
generates them and turns them into the exact files the app loads.

The app works without any of them — every consumer falls back to its gradient or
its 3D scene — so this is an enhancement step, not a build step.

## The two halves

| Step | Command | Cost |
|---|---|---|
| 1. Generate | `node scripts/pixverse/generate.mjs` | **Spends your PixVerse credits** |
| 2. Post-process | `node scripts/pixverse/postprocess.mjs` | Free, local, offline |

Only step 1 costs anything. Step 2 is plain ffmpeg and is safe to re-run.

## Step 0 — one-time setup

```bash
npm i -g pixverse      # the CLI
pixverse auth login    # OAuth device flow, opens a browser
pixverse account       # confirm you have credits
```

`PIXVERSE_API_KEY` is read from the environment if you prefer a key over the
browser login; `generate.mjs` passes the ambient environment straight through to
the CLI, so either path works. ffmpeg must also be on `PATH` — check with
`node scripts/pixverse/postprocess.mjs --check`.

## Step 1 — generate (spends credits)

Everything the model is asked for lives in `prompts.json`. The four prompts are
verbatim from the build plan; edit them there, never in the scripts.

```bash
node scripts/pixverse/generate.mjs --dry-run     # print the exact commands, spend nothing
node scripts/pixverse/generate.mjs               # generate whatever is still missing
node scripts/pixverse/generate.mjs --only hero   # just one entry
```

Flags: `--only <names>`, `--force` (regenerate something already downloaded),
`--fresh` (new idempotency key, i.e. a genuinely new take), `--off-peak`
(cheaper, slower queue), `--timeout <seconds>` (default 900).

Start with `--dry-run`. It prints the four `pixverse create video` invocations
without submitting anything, so you can read exactly what you are about to buy.

Re-running without `--fresh` reuses a stable idempotency key, so an interrupted
run resumes onto the same task instead of paying for a second generation.

Downloads land in `scripts/pixverse/raw/` as `hero.mp4`, `dashboard-ambient.mp4`,
`celebration.mp4`, `coach-ambient.mp4`. These are large originals — keep them out
of git; only the processed files in `public/videos/` are meant to ship.

## Step 2 — post-process (free)

```bash
node scripts/pixverse/postprocess.mjs
```

For every clip in `raw/` it writes four files into `public/videos/`:

| Output | What it is |
|---|---|
| `<name>.webm` | VP9, the primary source |
| `<name>.mp4` | H.264 fallback for browsers without VP9 |
| `<name>-mobile.webm` | 640px-wide variant, served to phones |
| `<name>-poster.jpg` | poster frame, shown before playback and on failure |

Every output must come in under 5 MB. If a pass lands over budget the script
re-encodes at a higher CRF (in steps of 6) and only gives up — non-zero exit —
once the worst quality setting still will not fit. That escalation is real: a
high-entropy 1080p/10s source needed CRF 40 rather than 34 to reach 4.03 MB.

`--in <dir>` and `--out <dir>` redirect both ends, which is how you test the
ffmpeg half on a throwaway clip without touching `public/videos/`.

## Step 3 — nothing

`src/components/visuals/videoAssets.ts` already names all four assets and their
variants, and `PixVerseBackground` already picks the mobile variant, honours
`prefers-reduced-motion`, and lazy-loads the non-hero clips. Drop the files in
and they light up; leave them out and the gradients stay.
