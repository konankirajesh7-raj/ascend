import { GoogleGenerativeAI, type GenerativeModel, type UsageMetadata } from '@google/generative-ai';

export type AIProvider = 'gemini' | 'groq';

export interface AICompletionOptions {
  system?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AIUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface AICompletion {
  text: string;
  provider: AIProvider;
  usage?: AIUsage;
}

/** Delay before retry attempt 2 and attempt 3 — three attempts in total. */
const RETRY_DELAYS_MS = [500, 1500];

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith('your_'));
}

function geminiModel(options: AICompletionOptions): GenerativeModel {
  if (!isGeminiConfigured()) throw new Error('Gemini is not configured. Set GEMINI_API_KEY.');
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  return client.getGenerativeModel({
    model: process.env.GEMINI_MODEL ?? 'gemini-3.6-flash',
    systemInstruction: options.system,
    generationConfig: {
      temperature: options.temperature ?? 0.4,
      maxOutputTokens: options.maxTokens ?? 1200,
    },
  });
}

/**
 * The Gemini SDK does not expose the HTTP status as a field; it embeds it in the
 * message as "[GoogleGenerativeAI Error]: ... [503 Service Unavailable]".
 */
function statusOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { status?: unknown };
    if (typeof candidate.status === 'number') return candidate.status;
  }
  const message = error instanceof Error ? error.message : '';
  const match = message.match(/\[(\d{3})\b/);
  return match ? Number(match[1]) : undefined;
}

function isRetryable(error: unknown, aborted: boolean) {
  if (aborted) return false;
  const status = statusOf(error);
  if (status === undefined) return true; // transport-level failure — worth another try
  return status === 429 || status >= 500;
}

async function withRetry<T>(run: () => Promise<T>, isAborted: () => boolean): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (attempt >= RETRY_DELAYS_MS.length || !isRetryable(error, isAborted())) throw lastError;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
}

function toUsage(metadata: UsageMetadata | undefined): AIUsage | undefined {
  if (!metadata) return undefined;
  return {
    inputTokens: metadata.promptTokenCount,
    outputTokens: metadata.candidatesTokenCount,
    totalTokens: metadata.totalTokenCount,
  };
}

export async function generateGemini(
  prompt: string,
  options: AICompletionOptions = {},
): Promise<AICompletion> {
  const model = geminiModel(options);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
  try {
    const result = await withRetry(
      () => model.generateContent(prompt, { signal: controller.signal }),
      () => controller.signal.aborted,
    );
    return {
      text: result.response.text(),
      provider: 'gemini',
      usage: toUsage(result.response.usageMetadata),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Yields response text as it arrives and returns the token usage once the
 * stream closes, so callers can both render live text and record cost.
 */
export async function* streamGemini(
  prompt: string,
  options: AICompletionOptions = {},
): AsyncGenerator<string, AIUsage | undefined, void> {
  const model = geminiModel(options);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  try {
    const result = await withRetry(
      () => model.generateContentStream(prompt, { signal: controller.signal }),
      () => controller.signal.aborted,
    );
    for await (const chunk of result.stream) {
      const text = chunk.text();
      if (text) yield text;
    }
    const final = await result.response;
    return toUsage(final.usageMetadata);
  } finally {
    clearTimeout(timeout);
  }
}
