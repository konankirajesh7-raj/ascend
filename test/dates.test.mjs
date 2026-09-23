import assert from 'node:assert/strict';
import test from 'node:test';

import { localDateString } from '@/lib/utils/dates';

test('localDateString uses the local calendar day, not the UTC one', () => {
  const previousTz = process.env.TZ;
  process.env.TZ = 'Asia/Kolkata';
  try {
    // 20:00 UTC on the 23rd is 01:30 on the 24th in India.
    const lateNight = new Date('2026-09-23T20:00:00Z');
    assert.equal(lateNight.toISOString().slice(0, 10), '2026-09-23', 'UTC says the 23rd');
    assert.equal(localDateString(lateNight), '2026-09-24', 'the user is already on the 24th');
  } finally {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  }
});

test('localDateString zero-pads month and day', () => {
  const previousTz = process.env.TZ;
  process.env.TZ = 'UTC';
  try {
    assert.equal(localDateString(new Date('2026-01-05T12:00:00Z')), '2026-01-05');
  } finally {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  }
});
