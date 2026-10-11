import assert from 'node:assert/strict';
import test from 'node:test';

import { readBoundedText } from '@/lib/gmail/http';

test('reads a response exactly up to its byte limit', async () => {
  const response = new Response('hello');
  assert.equal(await readBoundedText(response, 5), 'hello');
});

test('rejects an oversized declared response before reading it', async () => {
  const response = new Response('small', { headers: { 'content-length': '100' } });
  await assert.rejects(readBoundedText(response, 5), /size limit/);
});

test('bounds chunked responses and cancels the stream on overflow', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4));
      controller.enqueue(new Uint8Array(4));
    },
    cancel() {
      cancelled = true;
    },
  });
  const response = new Response(body);
  await assert.rejects(readBoundedText(response, 5), /size limit/);
  assert.equal(cancelled, true);
});
