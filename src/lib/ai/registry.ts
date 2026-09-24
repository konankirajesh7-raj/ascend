import { createGoogle } from '@ai-sdk/google';
import { createGroq } from '@ai-sdk/groq';
import type { LanguageModel } from 'ai';
import { availableModels } from './discovery';
import { isCircuitOpen } from './breaker';
import { envModel, geminiKey, groqKey } from './keys';

/**
 * Model registry. Features ask for *capabilities*, never a model name, so a
 * model can be swapped, retired or added here without touching a call site.
 *
 * Each provider lists candidates in order of preference. The first one that
 * the provider actually serves right now (see discovery.ts) is used — which is
 * what keeps a retired model from taking the coach down, as gemini-2.0-flash
 * did. An env var, when set, is tried first.
 */

export type AIProvider = 'gemini' | 'groq';

export type Capability =
  | 'text'
  | 'json'
  | 'tools'
  | 'vision'
  | 'pdf'
  | 'audio'
  | 'search';

interface ProviderSpec {
  provider: AIProvider;
  capabilities: readonly Capability[];
  candidates: () => string[];
  configured: () => boolean;
  build: (modelId: string) => LanguageModel;
}

let googleProvider: ReturnType<typeof createGoogle> | null = null;
let groqProvider: ReturnType<typeof createGroq> | null = null;

const PROVIDERS: readonly ProviderSpec[] = [
  {
    provider: 'gemini',
    capabilities: ['text', 'json', 'tools', 'vision', 'pdf', 'audio', 'search'],
    candidates: () =>
      dedupe([
        envModel('GEMINI_MODEL'),
        'gemini-3.6-flash',
        'gemini-3.5-flash',
        'gemini-flash-latest',
        'gemini-2.5-flash',
      ]),
    configured: () => Boolean(geminiKey()),
    build: (modelId) => {
      googleProvider ??= createGoogle({ apiKey: geminiKey() });
      return googleProvider(modelId);
    },
  },
  {
    provider: 'groq',
    // Text only on this account: no vision model is served, and it can't read
    // PDFs or audio in a chat call. Scanned documents therefore need Gemini.
    capabilities: ['text', 'json', 'tools'],
    candidates: () =>
      dedupe([
        envModel('GROQ_MODEL'),
        'openai/gpt-oss-20b',
        'openai/gpt-oss-120b',
        'qwen/qwen3.6-27b',
      ]),
    configured: () => Boolean(groqKey()),
    build: (modelId) => {
      groqProvider ??= createGroq({ apiKey: groqKey() });
      return groqProvider(modelId);
    },
  },
];

function dedupe(values: (string | undefined)[]): string[] {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

export interface ResolvedModel {
  provider: AIProvider;
  modelId: string;
  model: LanguageModel;
}

export interface ChainOptions {
  needs?: Capability[];
  /** 'fast' puts Groq first — for short inline replies where latency matters most. */
  prefer?: 'quality' | 'fast';
}

/**
 * Every usable model for the requested capabilities, in fallback order.
 * Skips providers without a key, providers whose circuit is open, and models
 * the provider no longer serves.
 */
export async function resolveChain(options: ChainOptions = {}): Promise<ResolvedModel[]> {
  const needs = options.needs?.length ? options.needs : (['text'] as Capability[]);
  const providers =
    options.prefer === 'fast' ? [...PROVIDERS].reverse() : [...PROVIDERS];

  const healthy: ResolvedModel[] = [];
  const tripped: ResolvedModel[] = [];
  for (const spec of providers) {
    if (!spec.configured()) continue;
    if (!needs.every((need) => spec.capabilities.includes(need))) continue;

    const served = await availableModels(spec.provider);
    const modelId = spec.candidates().find((id) => served === null || served.has(id));
    if (!modelId) continue;

    const entry = { provider: spec.provider, modelId, model: spec.build(modelId) };
    // A tripped provider goes last rather than being dropped: if every
    // provider is tripped, trying one beats failing without trying at all.
    (isCircuitOpen(spec.provider) ? tripped : healthy).push(entry);
  }
  return [...healthy, ...tripped];
}

/** For the health endpoint and error messages: is any provider set up at all? */
export function isAnyProviderConfigured() {
  return PROVIDERS.some((spec) => spec.configured());
}

export { providerKey } from './keys';
