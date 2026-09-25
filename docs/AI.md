# AI in ASCEND

Every model call goes through `src/lib/ai/run.ts`. Features ask for
**capabilities** (`text`, `json`, `tools`, `vision`, `pdf`, `audio`, `search`),
never for model names, and get a chain of models to fail over through.

## Providers and models

`src/lib/ai/registry.ts`, in default order:

| Line | Models (first is preferred) | Capabilities |
|---|---|---|
| Groq, vision only | `GROQ_VISION_MODEL`, qwen/qwen3.8-27b, llama-4-scout | text, json, vision |
| Groq, text | `GROQ_MODEL`, openai/gpt-oss-120b, gpt-oss-20b, qwen/qwen3.8-27b | text, json, tools |
| Gemini | `GEMINI_MODEL`, gemini-3.6-flash, 2.5-flash, 3.5-flash, flash-latest | everything, incl. pdf, audio, Google Search |

Groq answers first for text because it is fast and its free tier is generous;
Gemini is kept for what only it can do (PDFs, audio, grounded search) and as
the fallback. `resolveChain` interleaves providers and goes 4 models deep for
vision/pdf/audio, 2 otherwise.

- **Discovery** (`discovery.ts`): each provider's model list is fetched and
  cached for 30 min, so a retired model is skipped instead of failing every
  request.
- **Circuit breaker** (`breaker.ts`): 3 consecutive provider faults move that
  provider to the back for 60 s. Only provider faults count (timeouts,
  5xx, rate limits) — a request rejected for its own content does not.

## One call

- `aiText`, `aiObject` (schema-validated; a reply that does not match the
  schema is a failure and the next model is tried), `openStream` (coach chat,
  with tools) and `aiSearch` (Gemini with Google Search; returns the answer
  plus the pages it used, taken from the grounding metadata — never from the
  answer text).
- `timeoutMs` per model, `deadlineMs` for the whole chain — the chain stops
  early rather than running past the route's `maxDuration`.
- `hedgeAfterMs`: if the current model has not answered in time, the next one
  starts alongside it and the first good answer wins (used for slow vision
  reads on the free tier, where one overloaded model can sit on a request).
- `requireComplete`: an answer cut off by the output limit is a failure, not a
  shorter answer (transcripts, grounded search).
- `thinking: 'minimal' | 'low'` maps to each family's own setting (Gemini 3
  levels, Gemini 2.5 budgets, gpt-oss effort, Qwen on/off).
- Output caps per model (`OUTPUT_CAPS`): Groq counts `max_tokens` against the
  per-minute budget, so Qwen is capped below its 1000-tokens-a-minute limit.
- The SDK's own retries are off: failover is the retry.

Failures become `AIUnavailableError` with a friendly message; the raw provider
error is only logged. `ai_events` records feature, model, latency, tokens and a
coarse error class for every attempt.

## What each feature asks for

| Feature | Needs | Budget |
|---|---|---|
| Notice from text / text-layer PDF | json | 45 s per model, 60 s total |
| Notice from photos | vision transcript (6000 tokens, complete) → json | 60/75 s, then 45/60 s |
| Scanned PDF | pdf + json | 80 s per model, 100 s total |
| Several notices in one photo | the transcript marks each notice; each is structured separately | — |
| "Ask this notice" | text (or vision for scans) | 25–45 s |
| Timetable photo | vision transcript → json | 70 s total |
| Coach chat | tools (streamed) | 50 s total |
| Capture: text / photo | json; vision transcript first for photos | 45 s; 50 + 45 s |
| Coach photo | vision | 50 s |
| Voice (no browser speech) | Groq Whisper, then Gemini audio | 20 s; 35 s |
| Study resources, "Check online" | search | 45 s total |

Two-step reading (transcribe, then structure) is deliberate: transcription is
an easy job that survives the free tier's overloads far better than one vision
call asked for the whole structured answer, and a text model can do the rest.

## Safety

- **Notices, photos and pages are data.** Extraction calls have no tools, are
  schema-bound, and nothing is written until the student confirms the review.
  Prompts say so, and the code does not rely on the prompt: an instruction
  inside a notice can at most change the extracted text.
- **The coach proposes, the student disposes.** Write tools have no `execute`;
  the chat shows a confirm card, and only the tap runs the action — signed
  with an HMAC (`ACTION_SIGNING_SECRET`), claimed atomically, re-validated.
- **Dates are never computed by a model.** Prompts list the calendar ("Friday
  2026-09-25") for the model to copy, and capture re-reads the model's date
  words with chrono-node on the student's own clock.
- Search prompts get only course, branch and year — no marks, college or ids.

## Free-tier realities

Gemini's free tier allows ~20 requests per model per day and often answers 503
"high demand"; Groq's gpt-oss-120b allows 8000 tokens a minute and Qwen 1000
output tokens a minute. The chain order, hedging and caps above exist because
of these limits — a feature that works on paid keys can fail daily on free
ones without them.
