import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptIntegrationSecret, encryptIntegrationSecret, hasValidIntegrationKeyring } from '@/lib/crypto/secretbox';

// Deterministic, high-diversity key bytes are test fixtures only.
const key = (offset) => Buffer.from(Array.from({ length: 32 }, (_, index) => (index + offset) % 256)).toString('base64url');
const KEY_A = key(0);
const KEY_B = key(73);

function withKeyring(value, run) {
  const previous = process.env.INTEGRATIONS_KEY;
  if (value === undefined) delete process.env.INTEGRATIONS_KEY;
  else process.env.INTEGRATIONS_KEY = value;

  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.INTEGRATIONS_KEY;
    else process.env.INTEGRATIONS_KEY = previous;
  }
}

function flipFirstCharacter(value) {
  return `${value[0] === 'A' ? 'B' : 'A'}${value.slice(1)}`;
}

test('encrypts and decrypts UTF-8 secrets with a fresh versioned envelope', () => {
  withKeyring(`active=${KEY_A}`, () => {
    const secret = 'refresh-token: 🔐 / token-123';
    const first = encryptIntegrationSecret(secret);
    const second = encryptIntegrationSecret(secret);

    assert.match(first, /^v1\.active\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{22}$/);
    assert.notEqual(first, second);
    assert.notEqual(first.split('.')[2], second.split('.')[2]);
    assert.equal(decryptIntegrationSecret(first), secret);
  });
});

test('rejects tampered IV, ciphertext, authentication tag, and authenticated key id', () => {
  const envelope = withKeyring(`active=${KEY_A}`, () => encryptIntegrationSecret('sensitive token'));
  const parts = envelope.split('.');

  withKeyring(`active=${KEY_A},legacy=${KEY_A}`, () => {
    const tamperedIv = [...parts];
    tamperedIv[2] = flipFirstCharacter(tamperedIv[2]);
    assert.throws(() => decryptIntegrationSecret(tamperedIv.join('.')), /authentication failed/);

    const tamperedCiphertext = [...parts];
    tamperedCiphertext[3] = flipFirstCharacter(tamperedCiphertext[3]);
    assert.throws(() => decryptIntegrationSecret(tamperedCiphertext.join('.')), /authentication failed/);

    const tamperedTag = [...parts];
    tamperedTag[4] = flipFirstCharacter(tamperedTag[4]);
    assert.throws(() => decryptIntegrationSecret(tamperedTag.join('.')), /authentication failed/);

    const tamperedKid = [...parts];
    tamperedKid[1] = 'legacy';
    assert.throws(() => decryptIntegrationSecret(tamperedKid.join('.')), /authentication failed/);
  });

  const tamperedVersion = [...parts];
  tamperedVersion[0] = 'v2';
  withKeyring(`active=${KEY_A}`, () => {
    assert.throws(() => decryptIntegrationSecret(tamperedVersion.join('.')), /unsupported/);
  });
});

test('reports an unknown key id without attempting decryption', () => {
  const envelope = withKeyring(`active=${KEY_A}`, () => encryptIntegrationSecret('token'));
  const tamperedKid = envelope.replace('v1.active.', 'v1.missing.');

  withKeyring(`active=${KEY_A}`, () => {
    assert.throws(() => decryptIntegrationSecret(tamperedKid), /Unknown integration secret key id: missing/);
  });
});

test('decrypts retained-key envelopes while encrypting with the first rotation key', () => {
  const oldEnvelope = withKeyring(`retired=${KEY_A}`, () => encryptIntegrationSecret('old token'));

  withKeyring(`current=${KEY_B},retired=${KEY_A}`, () => {
    assert.equal(decryptIntegrationSecret(oldEnvelope), 'old token');
    const newEnvelope = encryptIntegrationSecret('new token');
    assert.match(newEnvelope, /^v1\.current\./);
    assert.equal(decryptIntegrationSecret(newEnvelope), 'new token');
  });
});

test('rejects missing, malformed, weak, and duplicate-id keyring configuration', () => {
  const invalidKeyrings = [
    undefined,
    '',
    'active=not-a-key',
    `active=${Buffer.alloc(31, 0x42).toString('base64url')}`,
    `active=${Buffer.alloc(32, 0).toString('base64url')}`,
    `bad.id=${KEY_A}`,
    `active=${KEY_A},`,
    `active=${KEY_A},active=${KEY_B}`,
  ];

  for (const keyring of invalidKeyrings) {
    withKeyring(keyring, () => {
      assert.throws(() => encryptIntegrationSecret('token'), /INTEGRATIONS_KEY/);
    });
  }
});

test('exposes only a boolean readiness check for server setup screens', () => {
  withKeyring(undefined, () => assert.equal(hasValidIntegrationKeyring(), false));
  withKeyring(`active=${KEY_A}`, () => assert.equal(hasValidIntegrationKeyring(), true));
});
