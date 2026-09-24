import { createAdminClient, isAdminConfigured } from '@/lib/supabase/admin';
import type { AIProvider } from './registry';

export interface AIEvent {
  userId?: string | null;
  feature: string;
  provider: AIProvider;
  model: string;
  ok: boolean;
  errorClass?: string | null;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}

/**
 * Coarse, non-sensitive failure buckets. The raw provider message can carry
 * URLs and key hints, so only the class is stored; details stay in the log.
 */
export function classifyError(error: unknown): string {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  const status = (error as { statusCode?: number; status?: number } | null)?.statusCode
    ?? (error as { status?: number } | null)?.status;

  if (status === 401 || status === 403 || /api key|unauthori[sz]ed|permission/i.test(text)) return 'auth';
  if (status === 404 || /not found|no longer (available|supported)|decommissioned/i.test(text)) return 'model_gone';
  // Groq answers an oversized request with 429 "Request too large": that is
  // the request's fault, not the provider's, and must not trip the breaker.
  if (/request too large|too large for model|context length|maximum context/i.test(text)) return 'bad_request';
  if (status === 429 || /rate limit|quota|resource.?exhausted/i.test(text)) return 'rate_limited';
  if (/timeout|timed out|aborted/i.test(text)) return 'timeout';
  // Rejected for its own content (too long, malformed) — not a provider outage.
  if (status === 400 || status === 413 || status === 422 || /too large|context length|maximum context/i.test(text)) return 'bad_request';
  if (/bad_output|NoObjectGenerated|NoOutputGenerated|TypeValidation|JSONParse|schema/i.test(text)) return 'bad_output';
  if (status && status >= 500) return 'provider_down';
  if (/fetch failed|ECONN|ENOTFOUND|network/i.test(text)) return 'network';
  return 'other';
}

/** Fire-and-forget. Telemetry must never slow down or fail the request it describes. */
export function recordAIEvent(event: AIEvent) {
  if (!isAdminConfigured()) return;
  try {
    void createAdminClient()
      .from('ai_events')
      .insert({
        user_id: event.userId ?? null,
        feature: event.feature,
        provider: event.provider,
        model: event.model,
        ok: event.ok,
        error_class: event.errorClass ?? null,
        latency_ms: event.latencyMs == null ? null : Math.round(event.latencyMs),
        input_tokens: event.inputTokens ?? null,
        output_tokens: event.outputTokens ?? null,
      })
      .then(({ error }) => {
        if (error) console.warn('[ai] telemetry insert failed:', error.message);
      });
  } catch {
    // Missing admin env at runtime — nothing to record into.
  }
}
