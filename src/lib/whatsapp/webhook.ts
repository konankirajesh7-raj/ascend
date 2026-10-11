import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const MAX_WHATSAPP_WEBHOOK_BODY_BYTES = 4 * 1024 * 1024;
// Leave room for Postgres JSONB's text representation under E1's 1,000,000-byte check.
const MAX_WHATSAPP_RAW_EVENT_BYTES = 900_000;

export type NormalizedWhatsAppWebhookEvent = {
  object: string | null;
  entry_id: string | null;
  field: string;
  phone_number_id: string;
  value: Record<string, unknown>;
};

export type WhatsAppWebhookEventInsert = {
  user_id: string;
  wa_number_id: string;
  dedupe_key: string;
  event_type: string;
  raw_payload: NormalizedWhatsAppWebhookEvent;
  processing_status: 'pending';
  processing_attempts: 0;
};

export type WhatsAppWebhookEventIdentity = {
  wa_number_id: string;
  dedupe_key: string;
};

export type StoredWhatsAppWebhookEvent = {
  raw_payload: NormalizedWhatsAppWebhookEvent;
  processing_status: 'pending' | 'processing' | 'processed' | 'failed';
  processing_attempts: number;
  processed_at: string | null;
};

export type WhatsAppWebhookRepository = {
  resolvePhoneNumber(phoneNumberId: string): Promise<{
    wa_number_id: string;
    user_id: string;
  } | null>;
  /** Must treat a duplicate dedupe_key as success; the database key is authoritative. */
  insertEvent(event: WhatsAppWebhookEventInsert): Promise<void>;
  getEvent(identity: WhatsAppWebhookEventIdentity): Promise<StoredWhatsAppWebhookEvent | null>;
  markProcessing(
    identity: WhatsAppWebhookEventIdentity,
    expectedStatus: 'pending' | 'failed',
    expectedAttempts: number,
  ): Promise<boolean>;
  markProcessed(identity: WhatsAppWebhookEventIdentity, attempts: number, processedAt: string): Promise<void>;
  markFailed(identity: WhatsAppWebhookEventIdentity, attempts: number, safeErrorCode: string): Promise<void>;
};

export type WhatsAppWebhookProcessor = (
  event: NormalizedWhatsAppWebhookEvent,
  idempotencyKey: string,
) => Promise<void>;

export class WhatsAppWebhookBodyTooLargeError extends Error {
  constructor() {
    super('WhatsApp webhook body exceeds the configured limit.');
    this.name = 'WhatsAppWebhookBodyTooLargeError';
  }
}

export class WhatsAppWebhookPayloadError extends Error {
  constructor() {
    super('Invalid WhatsApp webhook payload.');
    this.name = 'WhatsAppWebhookPayloadError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Expand Meta's entry/change envelope into one stable item per change.
 * This function is deliberately pure: it does not persist, log, or dispatch.
 */
export function normalizeWhatsAppWebhookPayload(
  payload: unknown,
): NormalizedWhatsAppWebhookEvent[] {
  if (!isRecord(payload) || !Array.isArray(payload.entry)) {
    throw new WhatsAppWebhookPayloadError();
  }

  const normalized: NormalizedWhatsAppWebhookEvent[] = [];
  const object = typeof payload.object === 'string' ? payload.object : null;

  for (const entry of payload.entry) {
    if (!isRecord(entry) || !Array.isArray(entry.changes)) {
      throw new WhatsAppWebhookPayloadError();
    }

    for (const change of entry.changes) {
      if (!isRecord(change) || typeof change.field !== 'string' || !isRecord(change.value)) {
        throw new WhatsAppWebhookPayloadError();
      }

      const metadata = change.value.metadata;
      const entryId = typeof entry.id === 'string' ? entry.id : null;
      const phoneNumberId = isRecord(metadata) && typeof metadata.phone_number_id === 'string' && metadata.phone_number_id
        ? metadata.phone_number_id
        : ['account_update', 'history', 'smb_app_state_sync'].includes(change.field) && entryId ? `waba:${entryId}` : null;
      if (!phoneNumberId) throw new WhatsAppWebhookPayloadError();
      if (change.field.length < 1 || change.field.length > 120 || phoneNumberId.length > 255) {
        throw new WhatsAppWebhookPayloadError();
      }

      const event = {
        object,
        entry_id: entryId,
        field: change.field,
        phone_number_id: phoneNumberId,
        value: change.value,
      } satisfies NormalizedWhatsAppWebhookEvent;
      if (Buffer.byteLength(JSON.stringify(event), 'utf8') > MAX_WHATSAPP_RAW_EVENT_BYTES) {
        throw new WhatsAppWebhookBodyTooLargeError();
      }
      normalized.push(event);
    }
  }

  if (normalized.length === 0) {
    throw new WhatsAppWebhookPayloadError();
  }

  return normalized;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!isRecord(value)) return value;

  const sorted: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(value).sort()) sorted[key] = canonicalize(value[key]);
  return sorted;
}

/** A stable per-change SHA-256 key, independent of JSON object key order. */
export function createWhatsAppWebhookDedupeKey(
  event: NormalizedWhatsAppWebhookEvent,
): string {
  const canonicalPayload = JSON.stringify(canonicalize(event));
  return createHash('sha256').update(canonicalPayload, 'utf8').digest('hex');
}

function constantTimeTextEqual(expected: string, received: string): boolean {
  const expectedBytes = Buffer.from(expected, 'utf8');
  const receivedBytes = Buffer.from(received, 'utf8');
  return expectedBytes.byteLength === receivedBytes.byteLength && timingSafeEqual(expectedBytes, receivedBytes);
}

/** Validate Meta's X-Hub-Signature-256 against the exact original request bytes. */
export function verifyWhatsAppRequestSignature(
  rawBody: Uint8Array,
  signatureHeader: string | null,
  appSecret: string | undefined,
): boolean {
  if (!appSecret || !signatureHeader) return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader);
  if (!match) return false;

  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const received = Buffer.from(match[1], 'hex');
  return expected.byteLength === received.byteLength && timingSafeEqual(expected, received);
}

/** Bounded raw-body read; signature verification must happen before text decoding. */
export async function readWhatsAppWebhookBody(
  request: Request,
  maxBytes = MAX_WHATSAPP_WEBHOOK_BODY_BYTES,
): Promise<Uint8Array> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new WhatsAppWebhookBodyTooLargeError();
  }

  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new WhatsAppWebhookBodyTooLargeError();
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

function unauthorized(): Response {
  return new Response('Unauthorized', { status: 401, headers: { 'Cache-Control': 'no-store' } });
}

function unavailable(): Response {
  return new Response('Webhook temporarily unavailable', {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export type WhatsAppWebhookProcessResult =
  | 'processed'
  | 'already_processed'
  | 'in_progress'
  | 'deferred'
  | 'missing';

/**
 * Retryable processing seam for the core safety router. The dedupe key is
 * passed as the router's idempotency key. Until a processor is supplied, the
 * durable event remains pending rather than being falsely marked complete.
 */
export async function processWhatsAppWebhookEvent(
  identity: WhatsAppWebhookEventIdentity,
  repository: WhatsAppWebhookRepository,
  processor?: WhatsAppWebhookProcessor,
): Promise<WhatsAppWebhookProcessResult> {
  const event = await repository.getEvent(identity);
  if (!event) return 'missing';
  if (event.processing_status === 'processed' || event.processed_at) return 'already_processed';
  if (event.processing_status === 'processing') return 'in_progress';
  if (!processor) return 'deferred';

  const attempts = event.processing_attempts + 1;
  const claimed = await repository.markProcessing(
    identity,
    event.processing_status,
    event.processing_attempts,
  );
  if (!claimed) {
    const current = await repository.getEvent(identity);
    if (!current || current.processing_status === 'processed' || current.processed_at) {
      return current ? 'already_processed' : 'missing';
    }
    return current.processing_status === 'processing' ? 'in_progress' : 'deferred';
  }

  try {
    // The core router must use this stable key for its own idempotent side effects.
    await processor(event.raw_payload, identity.dedupe_key);
    await repository.markProcessed(identity, attempts, new Date().toISOString());
    return 'processed';
  } catch {
    // Keep diagnostics intentionally generic; never persist body/provider data.
    try {
      await repository.markFailed(identity, attempts, 'processor_failed');
    } catch {
      // The event remains unprocessed and can be retried by the caller.
    }
    throw new Error('WhatsApp webhook event processing failed.');
  }
}

export type CreateWhatsAppWebhookHandlersOptions = {
  appSecret?: string;
  verifyToken?: string;
  getRepository: () => WhatsAppWebhookRepository | Promise<WhatsAppWebhookRepository>;
  schedule: (work: () => Promise<void>) => void;
  processor?: WhatsAppWebhookProcessor;
};

export function createWhatsAppWebhookHandlers(options: CreateWhatsAppWebhookHandlersOptions) {
  async function GET(request: Request): Promise<Response> {
    if (!options.verifyToken) return unavailable();

    const query = new URL(request.url).searchParams;
    const challenge = query.get('hub.challenge');
    if (
      query.get('hub.mode') !== 'subscribe' ||
      challenge === null ||
      !constantTimeTextEqual(options.verifyToken, query.get('hub.verify_token') ?? '')
    ) {
      return new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });
    }

    return new Response(challenge, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  async function POST(request: Request): Promise<Response> {
    if (!options.appSecret) return unavailable();

    let rawBody: Uint8Array;
    try {
      rawBody = await readWhatsAppWebhookBody(request);
    } catch (error) {
      if (error instanceof WhatsAppWebhookBodyTooLargeError) {
        return new Response('Payload too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
      }
      return new Response('Invalid request body', { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    if (!verifyWhatsAppRequestSignature(rawBody, request.headers.get('x-hub-signature-256'), options.appSecret)) {
      return unauthorized();
    }

    let normalizedEvents: NormalizedWhatsAppWebhookEvent[];
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(rawBody)) as unknown;
      normalizedEvents = normalizeWhatsAppWebhookPayload(parsed);
    } catch (error) {
      if (error instanceof WhatsAppWebhookBodyTooLargeError) {
        return new Response('Payload too large', { status: 413, headers: { 'Cache-Control': 'no-store' } });
      }
      return new Response('Invalid webhook payload', { status: 400, headers: { 'Cache-Control': 'no-store' } });
    }

    let repository: WhatsAppWebhookRepository;
    try {
      repository = await options.getRepository();
    } catch {
      return unavailable();
    }

    const eventIdentities: WhatsAppWebhookEventIdentity[] = [];
    try {
      for (const event of normalizedEvents) {
        const dedupeKey = createWhatsAppWebhookDedupeKey(event);
        const number = await repository.resolvePhoneNumber(event.phone_number_id);
        // The request is already signature-verified. An unmapped number may
        // be a late delivery after disconnect; acknowledge and discard it so
        // Meta does not retry an event that this installation cannot process.
        if (!number) continue;

        await repository.insertEvent({
          user_id: number.user_id,
          wa_number_id: number.wa_number_id,
          dedupe_key: dedupeKey,
          event_type: event.field,
          raw_payload: event,
          processing_status: 'pending',
          processing_attempts: 0,
        });
        eventIdentities.push({ wa_number_id: number.wa_number_id, dedupe_key: dedupeKey });
      }
    } catch {
      return unavailable();
    }

    try {
      if (eventIdentities.length > 0) options.schedule(async () => {
        for (const identity of eventIdentities) {
          try {
            await processWhatsAppWebhookEvent(identity, repository, options.processor);
          } catch {
            // The durable row remains unprocessed and retryable; do not log its payload.
          }
        }
      });
    } catch {
      // A webhook replay will find the already-inserted dedupe key and schedule it again.
      return unavailable();
    }

    return new Response('EVENT_RECEIVED', { status: 200, headers: { 'Cache-Control': 'no-store' } });
  }

  return { GET, POST };
}
