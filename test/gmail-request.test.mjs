import assert from 'node:assert/strict';
import test from 'node:test';

import { isSameOriginRequest } from '@/lib/gmail/request';

function request(headers = {}, url = 'https://ascend.example/api/change') {
  return new Request(url, { method: 'POST', headers });
}

test('accepts same-origin mutations and rejects cross-origin requests', () => {
  assert.equal(isSameOriginRequest(request({ origin: 'https://ascend.example' })), true);
  assert.equal(isSameOriginRequest(request({ origin: 'https://attacker.example' })), false);
  assert.equal(isSameOriginRequest(request({ 'sec-fetch-site': 'cross-site' })), false);
});

test('does not treat a same-site subdomain as same-origin in production', () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.equal(isSameOriginRequest(request({ 'sec-fetch-site': 'same-site' })), false);
    assert.equal(isSameOriginRequest(request({ 'sec-fetch-site': 'same-origin' })), true);
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
