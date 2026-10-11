import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';

import {
  createWhatsAppWebhookDedupeKey,
  createWhatsAppWebhookHandlers,
  normalizeWhatsAppWebhookPayload,
  processWhatsAppWebhookEvent,
  verifyWhatsAppRequestSignature,
} from '@/lib/whatsapp/webhook';

const APP_SECRET = 'unit-test-app-secret';
const VERIFY_TOKEN = 'unit-test-verify-token';

function payload(text = 'வணக்கம் from ASCEND') {
  return {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'business-account-1',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '+15555550100', phone_number_id: 'phone-number-1' },
              messages: [{ from: '15555550199', id: 'message-1', type: 'text', text: { body: text } }],
            },
          },
        ],
      },
    ],
  };
}

function makeRepository() {
  const events = new Map();
  let inserts = 0;
  const repository = {
    async resolvePhoneNumber(phoneNumberId) {
      return phoneNumberId === 'phone-number-1'
        ? { wa_number_id: 'number-row-1', user_id: 'user-1' }
        : null;
    },
    async insertEvent(event) {
      inserts += 1;
      const key = `${event.wa_number_id}:${event.dedupe_key}`;
      if (!events.has(key)) {
        events.set(key, {
          raw_payload: event.raw_payload,
          processing_status: event.processing_status,
          processing_attempts: event.processing_attempts,
          processed_at: null,
          last_error: null,
        });
      }
    },
    async getEvent(identity) {
      return events.get(`${identity.wa_number_id}:${identity.dedupe_key}`) ?? null;
    },
    async markProcessing(identity, expectedStatus, expectedAttempts) {
      const event = events.get(`${identity.wa_number_id}:${identity.dedupe_key}`);
      if (
        event && !event.processed_at && event.processing_status === expectedStatus &&
        event.processing_attempts === expectedAttempts
      ) {
        event.processing_status = 'processing';
        event.processing_attempts += 1;
        event.last_error = null;
        return true;
      }
      return false;
    },
    async markProcessed(identity, attempts, processedAt) {
      const event = events.get(`${identity.wa_number_id}:${identity.dedupe_key}`);
      if (event && event.processing_status === 'processing' && event.processing_attempts === attempts && !event.processed_at) {
        event.processed_at = processedAt;
        event.processing_status = 'processed';
        event.last_error = null;
      }
    },
    async markFailed(identity, attempts, safeErrorCode) {
      const event = events.get(`${identity.wa_number_id}:${identity.dedupe_key}`);
      if (event && event.processing_status === 'processing' && event.processing_attempts === attempts && !event.processed_at) {
        event.processing_status = 'failed';
        event.last_error = safeErrorCode;
      }
    },
  };
  return { repository, events, get inserts() { return inserts; } };
}

function makeHandlers({ repository = makeRepository().repository, ...overrides } = {}) {
  const scheduled = [];
  const handlers = createWhatsAppWebhookHandlers({
    appSecret: APP_SECRET,
    verifyToken: VERIFY_TOKEN,
    getRepository: () => repository,
    schedule: (work) => scheduled.push(work),
    ...overrides,
  });
  return { ...handlers, scheduled, repository };
}

function signedRequest(body, secret = APP_SECRET) {
  const bytes = Buffer.from(body, 'utf8');
  const signature = `sha256=${createHmac('sha256', secret).update(bytes).digest('hex')}`;
  return new Request('http://localhost/api/whatsapp/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature },
    body: bytes,
  });
}

test('normalizes each change with its phone_number_id and hashes key-order-independently', () => {
  const events = normalizeWhatsAppWebhookPayload(payload());
  assert.equal(events.length, 1);
  assert.equal(events[0].phone_number_id, 'phone-number-1');
  assert.equal(events[0].entry_id, 'business-account-1');

  const reordered = {
    field: events[0].field,
    value: {
      messages: events[0].value.messages,
      metadata: events[0].value.metadata,
      messaging_product: events[0].value.messaging_product,
    },
    entry_id: events[0].entry_id,
    phone_number_id: events[0].phone_number_id,
    object: events[0].object,
  };
  assert.equal(createWhatsAppWebhookDedupeKey(events[0]), createWhatsAppWebhookDedupeKey(reordered));
});

test('verifies the signature over original UTF-8 bytes and rejects a bad signature', () => {
  const rawBody = Buffer.from(JSON.stringify(payload('తెలుగు café 😀')), 'utf8');
  const valid = `sha256=${createHmac('sha256', APP_SECRET).update(rawBody).digest('hex')}`;
  assert.equal(verifyWhatsAppRequestSignature(rawBody, valid, APP_SECRET), true);
  assert.equal(verifyWhatsAppRequestSignature(rawBody, `${valid.slice(0, -1)}0`, APP_SECRET), false);
  assert.equal(verifyWhatsAppRequestSignature(rawBody, 'not-a-signature', APP_SECRET), false);
});

test('GET verifies the subscription handshake and safely rejects wrong or missing configuration', async () => {
  const handlers = makeHandlers();
  const valid = await handlers.GET(
    new Request(`http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=challenge-123`),
  );
  assert.equal(valid.status, 200);
  assert.equal(await valid.text(), 'challenge-123');

  const invalid = await handlers.GET(
    new Request('http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123'),
  );
  assert.equal(invalid.status, 403);

  const unconfigured = makeHandlers({ verifyToken: undefined });
  assert.equal((await unconfigured.GET(new Request('http://localhost/api/whatsapp/webhook'))).status, 503);
});

test('rejects an invalid signature before persistence and processing', async () => {
  const state = makeRepository();
  const handlers = makeHandlers({ repository: state.repository });
  const request = new Request('http://localhost/api/whatsapp/webhook', {
    method: 'POST',
    headers: { 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) },
    body: JSON.stringify(payload()),
  });

  const response = await handlers.POST(request);
  assert.equal(response.status, 401);
  assert.equal(state.inserts, 0);
  assert.equal(handlers.scheduled.length, 0);
});

test('persists before scheduling and deduplicates webhook replays', async () => {
  const state = makeRepository();
  const handlers = makeHandlers({ repository: state.repository });
  const rawBody = JSON.stringify(payload());

  const first = await handlers.POST(signedRequest(rawBody));
  const replay = await handlers.POST(signedRequest(rawBody));
  assert.equal(first.status, 200);
  assert.equal(replay.status, 200);
  assert.equal(state.inserts, 2); // both inserts are attempted; the unique key keeps one durable row
  assert.equal(state.events.size, 1);
  assert.equal(handlers.scheduled.length, 2);

  await Promise.all(handlers.scheduled.map((work) => work()));
  const stored = [...state.events.values()][0];
  assert.equal(stored.processed_at, null); // E2 has no core safety router yet
});

test('does not log or echo request bodies', async () => {
  const handlers = makeHandlers();
  const sentinel = 'private webhook body sentinel';
  const rawBody = JSON.stringify(payload(sentinel));
  const logged = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...args) => logged.push(args.join(' '));
  console.warn = (...args) => logged.push(args.join(' '));
  console.error = (...args) => logged.push(args.join(' '));
  try {
    const response = await handlers.POST(signedRequest(rawBody));
    assert.equal(response.status, 200);
    assert.equal(logged.some((line) => line.includes(sentinel)), false);
    assert.equal(await response.text(), 'EVENT_RECEIVED');
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
  }
});

test('processor is retryable, passes the idempotency key, and skips completed events', async () => {
  const state = makeRepository();
  const event = normalizeWhatsAppWebhookPayload(payload())[0];
  const dedupeKey = createWhatsAppWebhookDedupeKey(event);
  const identity = { wa_number_id: 'number-row-1', dedupe_key: dedupeKey };
  await state.repository.insertEvent({
    user_id: 'user-1',
    wa_number_id: 'number-row-1',
    dedupe_key: dedupeKey,
    event_type: event.field,
    raw_payload: event,
    processing_status: 'pending',
    processing_attempts: 0,
  });

  let attempts = 0;
  await assert.rejects(
    processWhatsAppWebhookEvent(identity, state.repository, async () => {
      attempts += 1;
      throw new Error('do not persist provider/body details');
    }),
    /processing failed/,
  );
  assert.equal((await state.repository.getEvent(identity)).last_error, 'processor_failed');

  let receivedKey;
  assert.equal(
    await processWhatsAppWebhookEvent(identity, state.repository, async (_event, key) => {
      attempts += 1;
      receivedKey = key;
    }),
    'processed',
  );
  assert.equal(receivedKey, dedupeKey);
  assert.equal(await processWhatsAppWebhookEvent(identity, state.repository, async () => attempts++), 'already_processed');
  assert.equal(attempts, 2);
});

test('returns 503 when configuration is unavailable and acknowledges unmapped signed events', async () => {
  const unconfigured = makeHandlers({ appSecret: undefined });
  assert.equal((await unconfigured.POST(signedRequest(JSON.stringify(payload())))).status, 503);

  const state = makeRepository();
  const handlers = makeHandlers({
    repository: {
      ...state.repository,
      async resolvePhoneNumber() { return null; },
    },
  });
  assert.equal((await handlers.POST(signedRequest(JSON.stringify(payload())))).status, 200);
  assert.equal(handlers.scheduled.length, 0);
});
