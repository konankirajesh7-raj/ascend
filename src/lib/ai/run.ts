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
}

type Input = { prompt: string; messages?: never } | { messages: ModelMessage[]; prompt?: never };

export type CallOptions = BaseCall & Input;

/**
 * Thinking models spend their output budget reasoning before they answer; at
 * the default level a short coach reply can come back empty. Low is plenty for
 * everything this app asks.
 */
const providerOptions = {
  google: { thinkingConfig: { thinkingLevel: 'low' } },
  groq: { reasoningEffort: 'low' },
};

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

function noteFailure(call: BaseCall, entry: ResolvedModel, error: unknown, started: number): Failure {
  const errorClass = classifyError(error);
  // A retired model: drop the cached list so the registry picks another now.
  if (errorClass === 'model_gone') invalidateModels(entry.provider);
  // Unusable output says nothing about whether the provider is healthy.
  if (errorClass !== 'bad_output') recordFailure(entry.provider);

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

async function withFailover<T>(
  call: BaseCall,
  run: (entry: ResolvedModel) => Promise<{ value: T; usage?: LanguageModelUsage }>,
) {
  const failures: Failure[] = [];
  for (const entry of await chainFor(call)) {
    if (call.abortSignal?.aborted) break;
    const started = performance.now();
    try {
      const { value, usage } = await run(entry);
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

class EmptyResponseError extends Error {
  constructor() {
    super('bad_output: the model returned an empty response');
    this.name = 'EmptyResponseError';
  }
}

export async function aiText(call: CallOptions): Promise<AICompletion> {
  const { value, ...meta } = await withFailover(call, async ({ model }) => {
    const result = await generateText({
      model,
      ...input(call),
      system: call.system,
      temperature: call.temperature ?? 0.4,
      maxOutputTokens: call.maxOutputTokens ?? 1200,
      maxRetries: 1,
      timeout: call.timeoutMs ?? 25_000,
      abortSignal: call.abortSignal,
      providerOptions,
    });
    const text = result.text.trim();
    if (!text) throw new EmptyResponseError();
    return { value: text, usage: result.totalUsage };
  });
  return { text: value, ...meta };
}

/**
 * Schema-validated output. A reply that does not match the schema counts as a
 * failure and the next model is tried — the caller gets a valid object or an
 * error, never half-parsed JSON.
 */
export async function aiObject<T>(
  call: CallOptions & { schema: z.ZodType<T>; schemaName?: string; schemaDescription?: string },
): Promise<AIObjectResult<T>> {
  const { value, ...meta } = await withFailover(call, async ({ model }) => {
    const result = await generateText({
      model,
      ...input(call),
      system: call.system,
      temperature: call.temperature ?? 0.2,
      maxOutputTokens: call.maxOutputTokens ?? 4000,
      maxRetries: 1,
      timeout: call.timeoutMs ?? 45_000,
      abortSignal: call.abortSignal,
      providerOptions,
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
  /** No content by then → abandon this model and try the next. */
  firstChunkMs?: number;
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

const CONTENT_PARTS = new Set(['text-delta', 'reasoning-delta', 'tool-call', 'tool-input-start']);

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

  for (const entry of await chainFor(call)) {
    if (call.abortSignal?.aborted) break;
    const started = performance.now();
    const firstChunkMs = call.firstChunkMs ?? 12_000;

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
      maxOutputTokens: call.maxOutputTokens ?? 1500,
      maxRetries: 0,
      // The SDK's own guards back ours up once content is flowing.
      timeout: { firstChunkMs: firstChunkMs + 2_000, chunkMs: 20_000, totalMs: 90_000 },
      abortSignal: controller.signal,
      providerOptions,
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
        if (CONTENT_PARTS.has(value.type)) break;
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
        controller.enqueue(value);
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
