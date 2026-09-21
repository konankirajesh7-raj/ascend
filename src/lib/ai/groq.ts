import Groq from 'groq-sdk';
import type { AICompletionOptions } from './gemini';

export function isGroqConfigured() {
  return Boolean(process.env.GROQ_API_KEY && !process.env.GROQ_API_KEY.startsWith('your_'));
}

export async function generateGroq(
  prompt: string,
  options: AICompletionOptions = {},
): Promise<{ text: string; provider: 'groq' }> {
  if (!isGroqConfigured()) throw new Error('Groq is not configured. Set GROQ_API_KEY.');
  const client = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const completion = await client.chat.completions.create(
      {
        model: process.env.GROQ_MODEL ?? 'llama-3.1-8b-instant',
        temperature: options.temperature ?? 0.4,
        max_tokens: options.maxTokens ?? 1200,
        messages: [
          ...(options.system ? [{ role: 'system' as const, content: options.system }] : []),
          { role: 'user', content: prompt },
        ],
      },
      { signal: controller.signal },
    );
    return { text: completion.choices[0]?.message?.content ?? '', provider: 'groq' };
  } finally {
    clearTimeout(timeout);
  }
}
