import Groq from 'groq-sdk';
import type { AICompletion, AICompletionOptions, AIUsage } from './gemini';

/**
 * Groq retires models fairly aggressively — the previous default,
 * llama-3.1-8b-instant, had been withdrawn and every fallback call was
 * failing. Override with GROQ_MODEL; check /openai/v1/models for what is
 * currently served.
 */
const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-20b';

export function isGroqConfigured() {
  return Boolean(process.env.GROQ_API_KEY && !process.env.GROQ_API_KEY.startsWith('your_'));
}

function groqClient() {
  if (!isGroqConfigured()) throw new Error('Groq is not configured. Set GROQ_API_KEY.');
  return new Groq({ apiKey: process.env.GROQ_API_KEY });
}

function groqMessages(prompt: string, options: AICompletionOptions) {
  return [
    ...(options.system ? [{ role: 'system' as const, content: options.system }] : []),
    { role: 'user' as const, content: prompt },
  ];
}

function toUsage(usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null | undefined): AIUsage | undefined {
  if (!usage) return undefined;
  return {
    inputTokens: usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    totalTokens: usage.total_tokens,
  };
}

export async function generateGroq(
  prompt: string,
  options: AICompletionOptions = {},
): Promise<AICompletion> {
  const client = groqClient();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const completion = await client.chat.completions.create(
      {
        model: process.env.GROQ_MODEL ?? GROQ_DEFAULT_MODEL,
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? 1200,
        messages: groqMessages(prompt, options),
      },
      { signal: controller.signal },
    );
    const message = completion.choices[0]?.message;
    return {
      // Reasoning models on Groq put their answer in `reasoning` and leave
      // `content` empty when the budget runs out mid-thought. Preferring
      // content but accepting reasoning stops that returning a blank coach.
      text: message?.content?.trim()
        ? message.content
        : ((message as { reasoning?: string } | undefined)?.reasoning ?? ''),
      provider: 'groq',
      usage: toUsage(completion.usage),
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** Streaming counterpart of generateGroq — used as the fallback when Gemini cannot stream. */
export async function* streamGroq(
  prompt: string,
  options: AICompletionOptions = {},
): AsyncGenerator<string, AIUsage | undefined, void> {
  const client = groqClient();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  try {
    const stream = await client.chat.completions.create(
      {
        model: process.env.GROQ_MODEL ?? GROQ_DEFAULT_MODEL,
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? 1200,
        messages: groqMessages(prompt, options),
        stream: true,
      },
      { signal: controller.signal },
    );
    let usage: AIUsage | undefined;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
      // Groq sends usage only on the final chunk.
      const chunkUsage = toUsage(chunk.x_groq?.usage);
      if (chunkUsage) usage = chunkUsage;
    }
    return usage;
  } finally {
    clearTimeout(timeout);
  }
}
