import assert from 'node:assert/strict';
import test from 'node:test';
import { retainWhatsAppData } from '@/lib/whatsapp/retention';

function makeDb({ messages = [], events = [], storageError = null } = {}) {
  const calls = [];
  const db = {
    calls,
    from(table) {
      let operation = 'select';
      const query = {
        select(columns) {
          calls.push({ table, method: 'select', columns });
          operation = 'select';
          return query;
        },
        delete() {
          calls.push({ table, method: 'delete' });
          operation = 'delete';
          return query;
        },
        lt(column, value) {
          calls.push({ table, method: 'lt', column, value });
          return query;
        },
        limit(value) {
          calls.push({ table, method: 'limit', value });
          return query;
        },
        in(column, values) {
          calls.push({ table, method: 'in', column, values });
          return query;
        },
        then(resolve, reject) {
          const data = operation === 'select' ? (table === 'wa_messages' ? messages : events) : null;
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
    storage: {
      from(bucket) {
        return {
          async remove(paths) {
            calls.push({ table: bucket, method: 'remove', paths });
            return { error: storageError };
          },
        };
      },
    },
  };
  return db;
}

test('retention deletes rows only after their stored 30-day/14-day expiry in bounded batches', async () => {
  const now = new Date('2026-10-11T00:00:00.000Z');
  const db = makeDb({
    messages: [
      { id: 'message-1', media_path: 'owner/one.pdf' },
      { id: 'message-2', media_path: null },
    ],
    events: [{ id: 'event-1' }],
  });

  const result = await retainWhatsAppData(db, now);

  assert.deepEqual(result, { deletedMessages: 2, deletedMedia: 1, deletedEvents: 1 });
  assert.ok(db.calls.some((call) => call.table === 'wa_messages' && call.method === 'lt' && call.column === 'expires_at' && call.value === '2026-10-11T00:00:00.000Z'));
  assert.ok(db.calls.some((call) => call.table === 'wa_webhook_events' && call.method === 'lt' && call.column === 'expires_at' && call.value === '2026-10-11T00:00:00.000Z'));
  assert.deepEqual(db.calls.find((call) => call.table === 'whatsapp-media').paths, ['owner/one.pdf']);
  assert.ok(db.calls.findIndex((call) => call.table === 'whatsapp-media') < db.calls.findIndex((call) => call.table === 'wa_messages' && call.method === 'delete'));
  assert.ok(db.calls.every((call) => !('payload' in call) && !('body' in call)));
});

test('media removal failure leaves message rows and raw event rows untouched for retry', async () => {
  const db = makeDb({
    messages: [{ id: 'message-1', media_path: 'owner/one.pdf' }],
    events: [{ id: 'event-1' }],
    storageError: { message: 'storage unavailable' },
  });

  await assert.rejects(retainWhatsAppData(db), /Could not remove expired WhatsApp media/);
  assert.equal(db.calls.some((call) => call.table === 'wa_messages' && call.method === 'delete'), false);
  assert.equal(db.calls.some((call) => call.table === 'wa_webhook_events'), false);
});

test('retention deletes old text-only messages without calling the media bucket', async () => {
  const db = makeDb({ messages: [{ id: 'message-1', media_path: null }] });

  const result = await retainWhatsAppData(db);

  assert.equal(result.deletedMessages, 1);
  assert.equal(result.deletedMedia, 0);
  assert.equal(db.calls.some((call) => call.table === 'whatsapp-media'), false);
});
