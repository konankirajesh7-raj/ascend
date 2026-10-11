import assert from 'node:assert/strict';
import test from 'node:test';

import { safeAppOrigin } from '@/lib/gmail/origin';

function withEnvironment(values, run) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('accepts only canonical HTTPS origins in production', () => {
  withEnvironment({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://ascend.example' }, () => {
    assert.equal(safeAppOrigin(), 'https://ascend.example');
  });
  withEnvironment({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'http://ascend.example' }, () => {
    assert.equal(safeAppOrigin(), null);
  });
  withEnvironment({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: 'https://ascend.example/path' }, () => {
    assert.equal(safeAppOrigin(), null);
  });
});

test('uses loopback request origins only for local development and rejects placeholders', () => {
  withEnvironment({ NODE_ENV: 'development', NEXT_PUBLIC_APP_URL: undefined }, () => {
    assert.equal(safeAppOrigin('http://localhost:3000/api'), 'http://localhost:3000');
    assert.equal(safeAppOrigin('https://attacker.example/api'), null);
  });
  withEnvironment({ NODE_ENV: 'production', NEXT_PUBLIC_APP_URL: undefined }, () => {
    assert.equal(safeAppOrigin('http://localhost:3000/api'), null);
  });
  withEnvironment({ NODE_ENV: 'development', NEXT_PUBLIC_APP_URL: 'https://your-domain.example' }, () => {
    assert.equal(safeAppOrigin(), null);
  });
});
