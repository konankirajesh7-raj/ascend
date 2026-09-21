import { GoogleGenerativeAI } from '@google/generative-ai';

export interface AICompletionOptions {
  system?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface AICompletion {
  text: string;
  provider: 'gemini';
  usage?: { inputTokens?: number; outputTokens?: number };
}

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY.startsWith('your_'));
}

export async function generateGemini(
  prompt: string,
  options: AICompletionOptions = {},
): Promise<AICompletion> {
  if (!isGeminiConfigured()) throw new Error('Gemini is not configured. Set GEMINI_API_KEY.');
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
  const model = client.getGenerativeModel({
    model: process.env.GEMINI_MODEL ?? 'gemini-1.5-flash',
    systemInstruction: options.system,
    generationConfig: {
      temperature: options.temperature ?? 0.4,
      maxOutputTokens: options.maxTokens ?? 1200,
    },
  });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 30_000);
  try {
    const result = await model.generateContent(prompt, { signal: controller.signal });
    const response = result.response;
    return { text: response.text(), provider: 'gemini' };
  } finally {
    clearTimeout(timeout);
  }
}
