import {
  generateText,
  streamText,
  Output,
  type LanguageModelUsage,
  type ModelMessage,
  type StopCondition,
  type TextStreamPart,
  type ToolSet,
} from 'ai';
import { google } from '@ai-sdk/google';
import type { z } from 'zod';
import { resolveChain, type AIProvider, type ChainOptions, type ResolvedModel } from './registry';
import { recordFailure, recordSuccess } from './breaker';
import { invalidateModels } from './discovery';
import { classifyError, recordAIEvent } from './telemetry';

/**
 * The one place that talks to a model. Every feature goes through aiText,
 * aiObject or openStream, which walk the registry's chain: if a provider
 * errors, times out or returns nothing, the next one is tried, and the caller
 * never sees which. Adding a provider or model is a registry change only.
 */

export interface AIUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface AICompletion {
  text: string;
  provider: AIProvider;
  model: string;
  usage?: AIUsage;
}

export interface AIObjectResult<T> {
  object: T;
  provider: AIProvider;
  model: string;
  usage?: AIUsage;
}

interface Failure {
  provider: AIProvider;
  model: string;
  errorClass: string;
}

/**
 * Every provider failed (or none is configured). The message is written for
 * the person using the app; the per-provider detail is in `failures` and in
 * the server log, never in the response.
 */
export class AIUnavailableError extends Error {
  readonly failures: Failure[];
  readonly configured: boolean;

  constructor(failures: Failure[], configured = true) {
    super(
      configured
        ? "The AI can't be reached right now. This is on our side, not yours — try again in a moment."
        : 'AI is not configured on this server.',
    );
    this.name = 'AIUnavailableError';
    this.failures = failures;
    this.configured = configured;
  }
}

interface BaseCall extends ChainOptions {
  /** Telemetry label, e.g. 'coach.chat' or 'plan.generate'. */
  feature: string;
  userId?: string | null;
  system?: string;
  temperature?: number;
  maxOutputTokens?: number;
  /** Budget for one model's attempt; the next model gets its own. */
  timeoutMs?: number;
  abortSignal?: AbortSignal;
  /** An explicit chain instead of the registry's — for tests, or to pin a model. */
  chain?: ResolvedModel[];
  /**
   * Total budget across the whole chain. Each attempt gets what is left, and
   * the chain stops early rather than running past the route's maxDuration
   * (where the platform would kill it mid-write).
   */
  deadlineMs?: number;
  /**
   * False for inline calls whose budget is far below a provider's normal
   * latency: their timeouts say nothing about provider health and must not
   * trip the shared circuit breaker.
   */
  countFailures?: boolean;
  /**
   * How much the model may think before answering. 'minimal' suits
   * transcription-style work (reading a timetable or a notice) where speed
   * matters and there is little to reason about; models that do not support
   * it reject the call and the chain moves on.
   */
  thinking?: 'minimal' | 'low';
  /**
   * Hedging: if the current model has not answered after this long, start
   * the next one alongside it and take whichever succeeds first. For slow,
   * user-facing work (reading a document) where one overloaded model can sit
   * on a request for half a minute before it even says "busy".
   */
  hedgeAfterMs?: number;
  /**
   * For transcripts: an answer cut off by the output limit is a failure (the
   * next model is tried), not a shorter answer. Without this a model with a
   * small output cap would silently drop the second half of a notice.
   */
  requireComplete?: boolean;
}

type Input = { prompt: string; messages?: never } | { messages: ModelMessage[]; prompt?: never };

export type CallOptions = BaseCall & Input;

/**
 * Thinking models spend their output budget reasoning before they answer; at
 * the default level a short coach reply can come back empty. Low is plenty for
 * everything this app asks.
 */
/**
 * Thinking settings differ by model family, and a wrong one is a 400:
 * Gemini 3 takes a level, Gemini 2.5 a token budget, the "-latest" aliases
 * reject 'minimal', gpt-oss has no 'none', and Qwen can switch reasoning off.
 */
/**
 * Free-tier output ceilings per minute. Groq refuses any request whose
 * allowance alone exceeds one ("Requested 1500, limit 1000"), so the
 * allowance is capped for these models rather than losing them entirely.
 */
const OUTPUT_CAPS: Record<string, number> = {
  'qwen/qwen3.8-27b': 950,
};

function outputAllowance(requested: number, modelId: string) {
  const cap = OUTPUT_CAPS[modelId];
  return cap ? Math.min(requested, cap) : requested;
}

export function providerOptions(call: Pick<BaseCall, 'thinking'>, modelId = '') {
  const minimal = call.thinking === 'minimal';
  const google = modelId.startsWith('gemini-2.')
    ? { thinkingConfig: { thinkingBudget: minimal ? 0 : 1024 } }
    : modelId.includes('latest')
      ? { thinkingConfig: { thinkingLevel: 'low' } }
      : { thinkingConfig: { thinkingLevel: call.thinking ?? 'low' } };
  const groq = modelId.startsWith('qwen/') ? { reasoningEffort: minimal ? 'none' : 'default' } : { reasoningEffort: 'low' };
  return { google, groq };
}

function toUsage(usage: LanguageModelUsage | undefined): AIUsage | undefined {
  if (!usage) return undefined;
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
  };
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function input(call: Input) {
  return call.messages ? { messages: call.messages } : { prompt: call.prompt! };
}

/**
 * Failure classes that say something about the provider's health. Bad output
 * and requests rejected for their own content (too long, malformed) are the
 * request's problem — counting them would let one user's oversized prompt
 * push every user off a healthy provider.
 */
const PROVIDER_FAULTS = new Set(['timeout', 'network', 'provider_down', 'rate_limited', 'auth', 'model_gone']);

function noteFailure(call: BaseCall, entry: ResolvedModel, error: unknown, started: number): Failure {
  const errorClass = classifyError(error);
  // A retired model: drop the cached list so the registry picks another now.
  if (errorClass === 'model_gone') invalidateModels(entry.provider);
  if (call.countFailures !== false && PROVIDER_FAULTS.has(errorClass)) recordFailure(entry.provider);

  console.warn(`[ai] ${call.feature}: ${entry.provider}/${entry.modelId} failed (${errorClass}): ${describe(error)}`);
  recordAIEvent({
    userId: call.userId,
    feature: call.feature,
    provider: entry.provider,
    model: entry.modelId,
    ok: false,
    errorClass,
    latencyMs: performance.now() - started,
  });
  return { provider: entry.provider, model: entry.modelId, errorClass };
}

function noteSuccess(call: BaseCall, entry: ResolvedModel, started: number, usage?: LanguageModelUsage) {
  recordSuccess(entry.provider);
  recordAIEvent({
    userId: call.userId,
    feature: call.feature,
    provider: entry.provider,
    model: entry.modelId,
    ok: true,
    latencyMs: performance.now() - started,
    inputTokens: usage?.inputTokens,
    outputTokens: usage?.outputTokens,
  });
}

async function chainFor(call: BaseCall) {
  const chain = call.chain ?? (await resolveChain(call));
  if (!chain.length) throw new AIUnavailableError([], false);
  return chain;
}

/** With less than this left overall, starting another model is pointless. */
const MIN_ATTEMPT_MS = 2_000;

function deadlineOf(call: BaseCall) {
  return call.deadlineMs ? performance.now() + call.deadlineMs : Number.POSITIVE_INFINITY;
}

/** This attempt's timeout: its own budget, cut short by what is left overall. */
function attemptBudget(own: number, deadline: number) {
  // Whole milliseconds: Node's timers reject fractional delays.
  return Math.max(0, Math.floor(Math.min(own, deadline - performance.now())));
}

type Attempt<T> = (
  entry: ResolvedModel,
  timeoutMs: number,
  signal: AbortSignal | undefined,
) => Promise<{ value: T; usage?: LanguageModelUsage }>;

interface Settled<T> {
  value: T;
  provider: AIProvider;
  model: string;
  usage?: AIUsage;
}

async function withFailover<T>(call: BaseCall, defaultTimeoutMs: number, run: Attempt<T>): Promise<Settled<T>> {
  const chain = await chainFor(call);
  if (call.hedgeAfterMs) return hedged(call, chain, defaultTimeoutMs, run);

  const failures: Failure[] = [];
  const deadline = deadlineOf(call);
  for (const entry of chain) {
    if (call.abortSignal?.aborted) break;
    if (deadline - performance.now() < MIN_ATTEMPT_MS) break;
    const timeoutMs = attemptBudget(call.timeoutMs ?? defaultTimeoutMs, deadline);
    const started = performance.now();
    try {
      const { value, usage } = await run(entry, timeoutMs, call.abortSignal);
      noteSuccess(call, entry, started, usage);
      return { value, provider: entry.provider, model: entry.modelId, usage: toUsage(usage) };
    } catch (error) {
      // The caller gave up (user pressed Stop, left the page) — not a provider fault.
      if (call.abortSignal?.aborted) throw error;
      failures.push(noteFailure(call, entry, error, started));
    }
  }
  throw new AIUnavailableError(failures);
}

/**
 * Walks the chain like withFailover, but a model that is merely slow does
 * not hold up the next one: after hedgeAfterMs the next model starts too,
 * the first success wins and the rest are cancelled. A failure starts the
 * next model at once.
 */
function hedged<T>(call: BaseCall, chain: ResolvedModel[], defaultTimeoutMs: number, run: Attempt<T>): Promise<Settled<T>> {
  const deadline = deadlineOf(call);
  const failures: Failure[] = [];
  const running = new Set<AbortController>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let next = 0;
  let settled = false;

  return new Promise((resolve, reject) => {
    const finish = () => {
      settled = true;
      timers.forEach(clearTimeout);
      running.forEach((controller) => controller.abort());
      running.clear();
    };

    const launch = () => {
      if (settled) return;
      const outOfTime = deadline - performance.now() < MIN_ATTEMPT_MS;
      if (next >= chain.length || outOfTime || call.abortSignal?.aborted) {
        if (running.size === 0) {
          finish();
          reject(new AIUnavailableError(failures));
        }
        return;
      }

      const entry = chain[next++];
      const controller = new AbortController();
      running.add(controller);
      const signal = call.abortSignal ? AbortSignal.any([call.abortSignal, controller.signal]) : controller.signal;
      const started = performance.now();
      const timer = setTimeout(launch, call.hedgeAfterMs);
      timers.add(timer);

      run(entry, attemptBudget(call.timeoutMs ?? defaultTimeoutMs, deadline), signal).then(
        ({ value, usage }) => {
          if (settled) return;
          finish();
          noteSuccess(call, entry, started, usage);
          resolve({ value, provider: entry.provider, model: entry.modelId, usage: toUsage(usage) });
        },
        (error) => {
          running.delete(controller);
          clearTimeout(timer);
          timers.delete(timer);
          if (settled) return; // cancelled because another model won
          if (call.abortSignal?.aborted) {
            finish();
            reject(error);
            return;
          }
          failures.push(noteFailure(call, entry, error, started));
          launch();
        },
      );
    };

    launch();
  });
}

class EmptyResponseError extends Error {
  constructor() {
    super('bad_output: the model returned an empty response');
    this.name = 'EmptyResponseError';
  }
}

export async function aiText(call: CallOptions): Promise<AICompletion> {
  const { value, ...meta } = await withFailover(call, 25_000, async ({ model, modelId }, timeoutMs, signal) => {
    const result = await generateText({
      model,
      ...input(call),
      system: call.system,
      temperature: call.temperature ?? 0.4,
      maxOutputTokens: outputAllowance(call.maxOutputTokens ?? 1200, modelId),
      // Failover is the retry. An SDK retry would honour a 429's Retry-After
      // and sleep for up to a minute before the next model got a turn.
      maxRetries: 0,
      timeout: timeoutMs,
      abortSignal: signal,
      providerOptions: providerOptions(call, modelId),
    });
    const text = result.text.trim();
    if (!text) throw new EmptyResponseError();
    if (call.requireComplete && result.finishReason === 'length') {
      throw new Error('bad_output: the answer was cut off by the output limit');
    }
    return { value: text, usage: result.totalUsage };
  });
  return { text: value, ...meta };
}

export interface AISource {
  url: string;
  title: string | null;
}

/**
 * Grounded Google Search (Gemini's built-in tool): the answer plus the pages
 * it was built from. The links come from the grounding metadata, never from
 * the answer text, so they are pages Google actually returned.
 */
export async function aiSearch(call: CallOptions): Promise<AICompletion & { sources: AISource[] }> {
  const needs = [...new Set([...(call.needs ?? []), 'search' as const])];
  const { value, ...meta } = await withFailover({ ...call, needs }, 30_000, async ({ model, modelId }, timeoutMs, signal) => {
    const result = await generateText({
      model,
      ...input(call),
      system: call.system,
      temperature: call.temperature ?? 0.3,
      maxOutputTokens: outputAllowance(call.maxOutputTokens ?? 1200, modelId),
      maxRetries: 0,
      timeout: timeoutMs,
      abortSignal: signal,
      providerOptions: providerOptions(call, modelId),
      tools: { google_search: google.tools.googleSearch({}) },
    });
    const text = result.text.trim();
    if (!text) throw new EmptyResponseError();
    // Thinking and the search itself share the output budget; half an
    // answer is a failure, not a shorter answer.
    if (result.finishReason === 'length') throw new Error('bad_output: the answer was cut off by the output limit');
    const seen = new Set<string>();
    const sources: AISource[] = [];
    for (const source of result.sources) {
      if (source.sourceType !== 'url' || seen.has(source.url)) continue;
      seen.add(source.url);
      sources.push({ url: source.url, title: source.title ?? null });
    }
    return { value: { text, sources }, usage: result.totalUsage };
  });
  return { text: value.text, sources: value.sources, ...meta };
}

/**
 * Schema-validated output. A reply that does not match the schema counts as a
 * failure and the next model is tried — the caller gets a valid object or an
 * error, never half-parsed JSON.
 */
export async function aiObject<T>(
  call: CallOptions & { schema: z.ZodType<T>; schemaName?: string; schemaDescription?: string },
): Promise<AIObjectResult<T>> {
  const { value, ...meta } = await withFailover(call, 45_000, async ({ model, modelId }, timeoutMs, signal) => {
    const result = await generateText({
      model,
      ...input(call),
      system: call.system,
      temperature: call.temperature ?? 0.2,
      maxOutputTokens: outputAllowance(call.maxOutputTokens ?? 4000, modelId),
      maxRetries: 0,
      timeout: timeoutMs,
      abortSignal: signal,
      providerOptions: providerOptions(call, modelId),
      output: Output.object({
        schema: call.schema,
        name: call.schemaName,
        description: call.schemaDescription,
      }),
    });
    return { value: result.output as T, usage: result.totalUsage };
  });
  return { object: value, ...meta };
}

/* -------------------------------------------------------------------------- */
/* Streaming                                                                   */
/* -------------------------------------------------------------------------- */

export interface StreamCall<TOOLS extends ToolSet> extends BaseCall {
  messages: ModelMessage[];
  tools?: TOOLS;
  stopWhen?: StopCondition<TOOLS> | StopCondition<TOOLS>[];
  /** No visible content by then → abandon this model and try the next. */
  firstChunkMs?: number;
  /**
   * Tools that run on the server without the user seeing anything (lookups).
   * A call to one does not commit the reply to this model — only text or a
   * visible proposal does — so a model that looks something up and then
   * produces nothing can still be swapped out.
   */
  silentTools?: string[];
  /** Called once when the stream ends, successfully or not. */
  onSettled?: (info: StreamSettled) => void;
}

export interface StreamSettled {
  provider: AIProvider;
  model: string;
  ok: boolean;
  usage?: AIUsage;
}

export interface OpenedStream<TOOLS extends ToolSet> {
  stream: ReadableStream<TextStreamPart<TOOLS>>;
  provider: AIProvider;
  model: string;
}

/**
 * Parts the user will see. Reasoning is deliberately not one: a model can
 * think at length and then produce nothing, and committing to it on its
 * thoughts would leave the user with an empty reply and no Retry.
 */
function isVisible<TOOLS extends ToolSet>(part: TextStreamPart<TOOLS>, silentTools: string[]) {
  if (part.type === 'text-delta') return part.text.trim().length > 0;
  if (part.type === 'tool-input-start' || part.type === 'tool-call') return !silentTools.includes(part.toolName);
  return false;
}

const TIMED_OUT = Symbol('timed out');

async function readWithin<T>(reader: ReadableStreamDefaultReader<T>, ms: number) {
  if (ms <= 0) return TIMED_OUT;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<typeof TIMED_OUT>((resolve) => {
        timer = setTimeout(() => resolve(TIMED_OUT), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Starts a streamed reply. Nothing is returned to the caller until a model has
 * produced its first real content, so a provider that errors, hangs or answers
 * with nothing is swapped for the next one before the user sees anything.
 * Once content has flowed the model is committed — a half-written answer
 * cannot be continued by a different model.
 */
export async function openStream<TOOLS extends ToolSet>(call: StreamCall<TOOLS>): Promise<OpenedStream<TOOLS>> {
  const failures: Failure[] = [];
  const deadline = deadlineOf(call);
  const silentTools = call.silentTools ?? [];

  for (const entry of await chainFor(call)) {
    if (call.abortSignal?.aborted) break;
    const started = performance.now();
    if (deadline - performance.now() < MIN_ATTEMPT_MS) break;
    const firstChunkMs = attemptBudget(call.firstChunkMs ?? 12_000, deadline);

    // Our own controller, so a model that is abandoned here is also cancelled
    // upstream, while the caller's signal (Stop, navigation) still applies.
    const controller = new AbortController();
    const onCallerAbort = () => controller.abort(call.abortSignal?.reason);
    call.abortSignal?.addEventListener('abort', onCallerAbort, { once: true });

    const result = streamText({
      model: entry.model,
      messages: call.messages,
      system: call.system,
      tools: call.tools,
      stopWhen: call.stopWhen,
      temperature: call.temperature ?? 0.5,
      maxOutputTokens: outputAllowance(call.maxOutputTokens ?? 1500, entry.modelId),
      maxRetries: 0,
      // The SDK's own guards back ours up once content is flowing.
      timeout: { firstChunkMs: firstChunkMs + 2_000, chunkMs: 20_000, totalMs: 90_000 },
      abortSignal: controller.signal,
      providerOptions: providerOptions(call, entry.modelId),
      // Failures are handled (and logged once) below; the default handler
      // would print every provider error a second time.
      onError: () => undefined,
    });

    const reader = result.stream.getReader();
    const buffered: TextStreamPart<TOOLS>[] = [];

    try {
      for (;;) {
        // Our deadline, not only the SDK's: it relies on the provider
        // honouring the abort, and one that does not would hang the chat.
        const next = await readWithin(reader, started + firstChunkMs - performance.now());
        if (next === TIMED_OUT) throw new Error(`timeout: no content within ${firstChunkMs}ms`);
        const { done, value } = next;
        if (done) throw new EmptyResponseError();
        if (value.type === 'error') throw value.error;
        if (value.type === 'abort') throw new Error(`timeout: aborted before first content ${value.reason ?? ''}`.trim());
        if (value.type === 'finish') throw new EmptyResponseError();
        buffered.push(value);
        if (isVisible(value, silentTools)) break;
      }
    } catch (error) {
      call.abortSignal?.removeEventListener('abort', onCallerAbort);
      controller.abort();
      void reader.cancel().catch(() => undefined);
      if (call.abortSignal?.aborted) throw error;
      failures.push(noteFailure(call, entry, error, started));
      continue;
    }

    recordSuccess(entry.provider);
    return {
      provider: entry.provider,
      model: entry.modelId,
      stream: replay(call, entry, started, buffered, reader),
    };
  }

  throw new AIUnavailableError(failures);
}

/** Emits the parts read while probing, then the rest of the live stream. */
function replay<TOOLS extends ToolSet>(
  call: StreamCall<TOOLS>,
  entry: ResolvedModel,
  started: number,
  buffered: TextStreamPart<TOOLS>[],
  reader: ReadableStreamDefaultReader<TextStreamPart<TOOLS>>,
): ReadableStream<TextStreamPart<TOOLS>> {
  let usage: LanguageModelUsage | undefined;
  let failed: unknown = null;
  let settled = false;

  const settle = () => {
    if (settled) return;
    settled = true;
    const ok = failed === null;
    recordAIEvent({
      userId: call.userId,
      feature: call.feature,
      provider: entry.provider,
      model: entry.modelId,
      ok,
      errorClass: ok ? null : classifyError(failed),
      latencyMs: performance.now() - started,
      inputTokens: usage?.inputTokens,
      outputTokens: usage?.outputTokens,
    });
    call.onSettled?.({ provider: entry.provider, model: entry.modelId, ok, usage: toUsage(usage) });
  };

  const track = (part: TextStreamPart<TOOLS>) => {
    if (part.type === 'finish') usage = part.totalUsage;
    else if (part.type === 'error') failed = part.error;
    else if (part.type === 'abort') failed ??= new Error('timeout: stream aborted');
  };

  /**
   * An abort the caller did not ask for is the SDK's stall/total timeout
   * firing. Passed through as 'abort', the reply would simply end and look
   * complete; as an error the client shows "cut off" with a Retry button.
   */
  const surface = (part: TextStreamPart<TOOLS>): TextStreamPart<TOOLS> =>
    part.type === 'abort' && !call.abortSignal?.aborted
      ? { type: 'error', error: new Error('timeout: the reply stalled and was cut off') }
      : part;

  return new ReadableStream<TextStreamPart<TOOLS>>({
    start(controller) {
      for (const part of buffered) {
        track(part);
        controller.enqueue(part);
      }
    },
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) {
          settle();
          controller.close();
          return;
        }
        track(value);
        controller.enqueue(surface(value));
      } catch (error) {
        failed = error;
        settle();
        controller.error(error);
      }
    },
    cancel(reason) {
      failed ??= new Error('aborted by client');
      settle();
      return reader.cancel(reason);
    },
  });
}

/** Maps the error from any function above onto a status and a safe message. */
export function aiFailure(error: unknown): { status: number; message: string } {
  if (error instanceof AIUnavailableError) {
    return { status: 503, message: error.message };
  }
  console.error('[ai] unexpected failure:', error);
  return { status: 500, message: 'Something went wrong while talking to the AI. Please try again.' };
}
