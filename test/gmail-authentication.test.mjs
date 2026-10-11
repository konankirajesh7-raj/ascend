import assert from 'node:assert/strict';
import test from 'node:test';

import { hasAlignedGoogleDmarc } from '@/lib/gmail/authentication';

const sender = 'exam@college.ac.in';

test('only aligned DMARC pass from Google permits a trusted sender check', () => {
  assert.equal(hasAlignedGoogleDmarc([
    { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass (p=NONE) header.from=college.ac.in' },
  ], sender), true);
  assert.equal(hasAlignedGoogleDmarc([
    { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=evil.example' },
  ], sender), false);
  assert.equal(hasAlignedGoogleDmarc([
    { name: 'Authentication-Results', value: 'sender.example; dmarc=pass header.from=college.ac.in' },
  ], sender), false);
  assert.equal(hasAlignedGoogleDmarc([
    { name: 'Authentication-Results', value: 'mx.google.com; dmarc=fail header.from=college.ac.in' },
  ], sender), false);
  assert.equal(hasAlignedGoogleDmarc([], sender), false);
  assert.equal(hasAlignedGoogleDmarc([
    { name: 'Authentication-Results', value: 'mx.google.com; dmarc=pass header.from=college.ac.in' },
  ], null), false);
});
