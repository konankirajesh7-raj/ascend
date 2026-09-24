import type { AIProvider } from './registry';

/** Provider API keys, read at call time so a redeploy with new env takes effect. */

const clean = (value: string | undefined) => {
  const trimmed = value?.trim();
  // .env.example ships "your_..." placeholders; those are not keys.
  return trimmed && !trimmed.startsWith('your_') ? trimmed : undefined;
};

export const geminiKey = () => clean(process.env.GEMINI_API_KEY);
export const groqKey = () => clean(process.env.GROQ_API_KEY);

export function providerKey(provider: AIProvider) {
  return provider === 'gemini' ? geminiKey() : groqKey();
}

export const envModel = (name: 'GEMINI_MODEL' | 'GROQ_MODEL' | 'GROQ_VISION_MODEL') => process.env[name]?.trim() || undefined;
