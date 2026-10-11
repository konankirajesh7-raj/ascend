import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOAuthStateCookie,
  isGraphApiVersion,
  isMetaId,
  isStrictSameOriginRequest,
  validateOAuthStateCookie,
  whatsappSetupStatus,
} from '@/app/api/integrations/whatsapp/_shared';

const integrationKey = Buffer.from(Array.from({ length: 32 }, (_, index) => (index * 7 + 13) % 256)).toString('base64url');
const configEnv = {
  WHATSAPP_APP_ID: '123456789012345',
  WHATSAPP_APP_SECRET: 'abcdef1234567890abcdef1234567890',
  WHATSAPP_CONFIG_ID: '987654321012345',
  WHATSAPP_VERIFY_TOKEN: 'a-long-random-verify-token',
  WHATSAPP_GRAPH_API_VERSION: 'v22.0',
  INTEGRATIONS_KEY: `active=${integrationKey}`,
  NEXT_PUBLIC_SUPABASE_URL: 'https://example-project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'server-only-role-key-value',
};

function withEnvironment(values, run) {
  const names = [...new Set([...Object.keys(configEnv), ...Object.keys(values)])];
  const previous = new Map(names.map((name) => [name, process.env[name]]));
  for (const name of names) {
    if (Object.hasOwn(values, name)) process.env[name] = values[name];
    else delete process.env[name];
  }
  try {
    return run();
  } finally {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

test('requires the explicit Graph version and reports only public signup values', () => {
  withEnvironment(configEnv, () => {
    const status = whatsappSetupStatus();
    assert.equal(status.configured, true);
    assert.deepEqual(status.missingConfiguration, []);
    assert.deepEqual(status.publicConfig, {
      appId: configEnv.WHATSAPP_APP_ID,
      configId: configEnv.WHATSAPP_CONFIG_ID,
      graphApiVersion: configEnv.WHATSAPP_GRAPH_API_VERSION,
    });
    assert.equal(JSON.stringify(status).includes(configEnv.WHATSAPP_APP_SECRET), false);
    assert.equal(JSON.stringify(status).includes(configEnv.SUPABASE_SERVICE_ROLE_KEY), false);
  });
});

test('marks WhatsApp unavailable when the Graph version or encryption setup is missing/invalid', () => {
  withEnvironment({ ...configEnv, WHATSAPP_GRAPH_API_VERSION: 'v22.00' }, () => {
    const status = whatsappSetupStatus();
    assert.equal(status.configured, false);
    assert.ok(status.missingConfiguration.includes('WHATSAPP_GRAPH_API_VERSION'));
    assert.equal(status.publicConfig, null);
  });

  withEnvironment({ ...configEnv, INTEGRATIONS_KEY: '' }, () => {
    assert.ok(whatsappSetupStatus().missingConfiguration.includes('INTEGRATIONS_KEY'));
  });
});

test('validates Graph versions and Meta asset identifiers without defaults', () => {
  assert.equal(isGraphApiVersion('v22.0'), true);
  assert.equal(isGraphApiVersion(undefined), false);
  assert.equal(isGraphApiVersion('v2.0'), false);
  assert.equal(isGraphApiVersion('22.0'), false);
  assert.equal(isGraphApiVersion('v22.00'), false);
  assert.equal(isMetaId('123456'), true);
  assert.equal(isMetaId('123456x'), false);
  assert.equal(isMetaId(123456), false);
});

test('binds one-time OAuth state to the signed-in user and its short expiry', () => {
  const now = 1_800_000_000_000;
  const state = 'A'.repeat(43);
  const cookie = createOAuthStateCookie(state, 'user-123', now);
  assert.equal(validateOAuthStateCookie(cookie, state, 'user-123', now + 1_000), true);
  assert.equal(validateOAuthStateCookie(cookie, 'B'.repeat(43), 'user-123', now + 1_000), false);
  assert.equal(validateOAuthStateCookie(cookie, state, 'another-user', now + 1_000), false);
  assert.equal(validateOAuthStateCookie(cookie, state, 'user-123', now + 600_001), false);
  assert.equal(validateOAuthStateCookie(cookie, state, 'user-123', now - 60_001), false);
  assert.equal(validateOAuthStateCookie('not-json', state, 'user-123', now), false);
});

test('requires an explicit matching Origin for state-changing requests', () => {
  const request = (origin, fetchSite = 'same-origin') => new Request('https://ascend.example/api/connect', {
    method: 'POST',
    headers: {
      ...(origin ? { Origin: origin } : {}),
      'Sec-Fetch-Site': fetchSite,
    },
  });
  assert.equal(isStrictSameOriginRequest(request('https://ascend.example')), true);
  assert.equal(isStrictSameOriginRequest(request('https://evil.example', 'cross-site')), false);
  assert.equal(isStrictSameOriginRequest(request(null)), false);
});
