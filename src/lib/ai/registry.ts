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
  /** Only used when a request needs one of these (a vision-only model line). */
  onlyFor?: readonly Capability[];
  capabilities: readonly Capability[];
  candidates: () => string[];
  configured: () => boolean;
  build: (modelId: string) => LanguageModel;
}

let googleProvider: ReturnType<typeof createGoogle> | null = null;
let groqProvider: ReturnType<typeof createGroq> | null = null;

/**
 * Order is the default preference. Groq comes first for text: it answers in
 * about half a second and its free tier is generous, while this project's
 * Gemini free tier allows only ~20 requests per model per window. Gemini is
 * kept for what only it can do — images, PDFs, audio, grounded search — and
 * as the fallback for everything else.
 */
const PROVIDERS: readonly ProviderSpec[] = [
  {
    // Groq's multimodal model: reads a photo in about a second, on
    // infrastructure independent of Google's. It is first for images because
    // the Gemini free tier is often overloaded (a real timetable waited 40s
    // for a 503, then 90s for nothing). No PDFs: those go to Gemini or to
    // their text layer.
    provider: 'groq',
    onlyFor: ['vision'],
    capabilities: ['text', 'json', 'vision'],
    candidates: () => dedupe([envModel('GROQ_VISION_MODEL'), 'qwen/qwen3.8-27b', 'meta-llama/llama-4-scout-17b-16e-instruct']),
    configured: () => Boolean(groqKey()),
    build: (modelId) => {
      groqProvider ??= createGroq({ apiKey: groqKey() });
      return groqProvider(modelId);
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
        'openai/gpt-oss-120b',
        'openai/gpt-oss-20b',
        'qwen/qwen3.8-27b',
      ]),
    configured: () => Boolean(groqKey()),
    build: (modelId) => {
      groqProvider ??= createGroq({ apiKey: groqKey() });
      return groqProvider(modelId);
    },
  },
  {
    provider: 'gemini',
    capabilities: ['text', 'json', 'tools', 'vision', 'pdf', 'audio', 'search'],
    candidates: () =>
      dedupe([
        envModel('GEMINI_MODEL'),
        'gemini-3.6-flash',
        // An older generation stays responsive when the newest is swamped.
        'gemini-2.5-flash',
        'gemini-3.5-flash',
        'gemini-flash-latest',
      ]),
    configured: () => Boolean(geminiKey()),
    build: (modelId) => {
      googleProvider ??= createGoogle({ apiKey: geminiKey() });
      return googleProvider(modelId);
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
  /** 'quality' puts Gemini first — for rare, long-form writing where depth beats speed. */
  prefer?: 'quality' | 'fast';
}

/**
 * Every usable model for the requested capabilities, in fallback order:
 * each provider's preferred model first, then one sibling model per provider
 * as a last resort — a "high demand" 503 on one Gemini model often leaves
 * another with capacity. Skips providers without a key and models the
 * provider no longer serves; a provider whose circuit is open goes last.
 */
export async function resolveChain(options: ChainOptions = {}): Promise<ResolvedModel[]> {
  const needs = options.needs?.length ? options.needs : (['text'] as Capability[]);
  const providers =
    options.prefer === 'quality' ? [...PROVIDERS].reverse() : [...PROVIDERS];
  // Reading images and documents is where outages hurt most and alternatives
  // are fewest, so those requests may try every served model of a provider.
  const depth = needs.some((need) => need === 'vision' || need === 'pdf' || need === 'audio') ? 4 : 2;

  const tiers: ResolvedModel[][] = [];
  for (const spec of providers) {
    if (!spec.configured()) continue;
    if (!needs.every((need) => spec.capabilities.includes(need))) continue;
    if (spec.onlyFor && !needs.some((need) => spec.onlyFor!.includes(need))) continue;

    const served = await availableModels(spec.provider);
    const models = spec.candidates().filter((id) => served === null || served.has(id)).slice(0, depth);
    models.forEach((modelId, rank) => {
      (tiers[rank] ??= []).push({ provider: spec.provider, modelId, model: spec.build(modelId) });
    });
  }

  // Each provider's best model first, then each one's next best, and so on.
  // A tripped provider goes last rather than being dropped: if every
  // provider is tripped, trying one beats failing without trying at all.
  const ordered = tiers.flat();
  return [
    ...ordered.filter((entry) => !isCircuitOpen(entry.provider)),
    ...ordered.filter((entry) => isCircuitOpen(entry.provider)),
  ];
}

/** For the health endpoint and error messages: is any provider set up at all? */
export function isAnyProviderConfigured() {
  return PROVIDERS.some((spec) => spec.configured());
}

export { providerKey } from './keys';
