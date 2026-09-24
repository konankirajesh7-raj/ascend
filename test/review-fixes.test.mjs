import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';

import { aiText, openStream, AIUnavailableError } from '@/lib/ai/run';
import { isCircuitOpen, resetCircuits } from '@/lib/ai/breaker';
import { parseClock, parseIsoDate } from '@/lib/ai/actionTypes';
import { executeAction, signAction, verifyAction } from '@/lib/ai/coachActions';
import { clampDate } from '@/lib/ai/plan';

// Regression tests for the Phase 1 review findings.

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 3, text: 3, reasoning: 0 },
};
const stop = { unified: 'stop', raw: 'stop' };

const silence = () => {
  const warn = console.warn;
  console.warn = () => {};
  return () => {
    console.warn = warn;
  };
};

const entry = (provider, model) => ({ provider, modelId: model.modelId, model });

function answering(text) {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'working',
    doGenerate: async () => ({ content: [{ type: 'text', text }], finishReason: stop, usage, warnings: [] }),
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't' },
        { type: 'text-delta', id: 't', delta: text },
        { type: 'text-end', id: 't' },
        { type: 'finish', usage, finishReason: stop },
      ]),
    }),
  });
}

function throwing(message, statusCode) {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'broken',
    doGenerate: async () => {
      throw Object.assign(new Error(message), { statusCode });
    },
  });
}

async function readText(stream) {
  let text = '';
  for await (const part of stream) if (part.type === 'text-delta') text += part.text;
  return text;
}

test.beforeEach(() => resetCircuits());

test('a model that only thinks and says nothing is swapped out, not committed to', async () => {
  const restore = silence();
  try {
    const thinker = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'thinker',
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'stream-start', warnings: [] },
          { type: 'reasoning-start', id: 'r' },
          { type: 'reasoning-delta', id: 'r', delta: 'Let me consider the week...' },
          { type: 'reasoning-end', id: 'r' },
          { type: 'finish', usage, finishReason: { unified: 'length', raw: 'length' } },
        ]),
      }),
    });
    const opened = await openStream({
      feature: 'test',
      messages: [{ role: 'user', content: 'hi' }],
      chain: [entry('groq', thinker), entry('gemini', answering('an actual answer'))],
    });
    assert.equal(opened.provider, 'gemini');
    assert.equal(await readText(opened.stream), 'an actual answer');
  } finally {
    restore();
  }
});

test('the chain stops at its overall deadline instead of running past it', async () => {
  const restore = silence();
  try {
    const slow = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'slow',
      doGenerate: ({ abortSignal }) =>
        new Promise((_, reject) => abortSignal?.addEventListener('abort', () => reject(new Error('aborted: timeout')))),
    });
    const started = performance.now();
    await assert.rejects(
      aiText({
        feature: 'test',
        prompt: 'hi',
        timeoutMs: 30_000,
        deadlineMs: 2_500,
        chain: [entry('groq', slow), entry('gemini', answering('late'))],
      }),
      AIUnavailableError,
    );
    assert.ok(performance.now() - started < 4_000, 'did not wait out the 30s per-model timeout');
  } finally {
    restore();
  }
});

test('request-specific failures and inline budgets do not trip the shared breaker', async () => {
  const restore = silence();
  try {
    for (let i = 0; i < 4; i += 1) {
      await aiText({
        feature: 'test',
        prompt: 'hi',
        chain: [entry('groq', throwing('Request too large for model', 413)), entry('gemini', answering('ok'))],
      });
    }
    assert.equal(isCircuitOpen('groq'), false, 'a 413 is caused by the request, not by Groq');

    for (let i = 0; i < 4; i += 1) {
      await aiText({
        feature: 'test',
        prompt: 'hi',
        countFailures: false,
        chain: [entry('gemini', throwing('Service Unavailable', 503)), entry('groq', answering('ok'))],
      });
    }
    assert.equal(isCircuitOpen('gemini'), false, 'inline calls opt out of counting');
  } finally {
    restore();
  }
});

test('times are read the way a person writes them, or not at all', () => {
  assert.equal(parseClock('19:00'), '19:00');
  assert.equal(parseClock('7:30 pm'), '19:30');
  assert.equal(parseClock('7 PM'), '19:00');
  assert.equal(parseClock('12 am'), '00:00');
  assert.equal(parseClock('12 p.m.'), '12:00');
  assert.equal(parseClock('07:05:00'), '07:05');
  assert.equal(parseClock('7'), null, 'morning or evening? refuse to guess');
  assert.equal(parseClock('25:00'), null);
  assert.equal(parseClock('13 pm'), null);
  assert.equal(parseClock('evening'), null);
});

test('only real calendar dates are accepted', () => {
  assert.equal(parseIsoDate('2026-09-25'), '2026-09-25');
  assert.equal(parseIsoDate('2026-9-5'), '2026-09-05');
  assert.equal(parseIsoDate('2026-09-31'), null, 'September has 30 days');
  assert.equal(parseIsoDate('2026-02-29'), null, '2026 is not a leap year');
  assert.equal(parseIsoDate('2028-02-29'), '2028-02-29');
  assert.equal(clampDate('2026-09-31', '2026-09-24', null), '2026-09-24', 'plans fall back instead of failing the insert');
});

const untouchedDb = new Proxy(
  {},
  {
    get: () => {
      throw new Error('database must not be touched');
    },
  },
);

test('a task is saved as shown on the card, or not at all', async () => {
  const base = { title: 'Pay fee', duration_minutes: 15, recurrence: 'once', goal_id: null };
  const past = await executeAction(untouchedDb, 'u', '2026-09-24', 'createTask', { ...base, date: '2026-09-23', time: '17:00' });
  assert.match(past.error, /already passed/);
  const impossible = await executeAction(untouchedDb, 'u', '2026-09-24', 'createTask', { ...base, date: '2026-09-31', time: null });
  assert.match(impossible.error, /not a real date/);
  const vague = await executeAction(untouchedDb, 'u', '2026-09-24', 'createTask', { ...base, date: '2026-09-25', time: 'evening' });
  assert.match(vague.error, /time was unclear/);
});

/** Just enough of supabase-js for one select, eq, eq, maybeSingle read. */
function fakeDb(row) {
  const writes = [];
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: row }),
    update: (values) => {
      writes.push(values);
      return chain;
    },
  };
  return { db: { from: () => chain }, writes };
}

test('a move is refused when the card named a different task than the id points at', async () => {
  const { db, writes } = fakeDb({
    id: 't1',
    title: 'Gym session',
    status: 'pending',
    scheduled_date: '2026-09-24',
    scheduled_time: '18:00:00',
    goal_id: 'g',
  });
  const result = await executeAction(db, 'u', '2026-09-24', 'rescheduleTask', {
    task_id: 't1',
    task_title: 'Submit lab record',
    date: '2026-09-25',
    time: '18:00',
    reason: 'x',
  });
  assert.equal(result.ok, false);
  assert.match(result.error, /Gym session/);
  assert.equal(writes.length, 0, 'nothing was moved');
});

test('proposals are signed; an edited or invented one fails verification', () => {
  const previous = process.env.ACTION_SIGNING_SECRET;
  process.env.ACTION_SIGNING_SECRET = 'test-secret';
  try {
    const action = { toolCallId: 't', name: 'createTask', input: { title: 'Pay fee', date: '2026-09-25' }, status: 'proposed' };
    const signed = signAction('m1', action);
    assert.equal(verifyAction('m1', signed), true);
    // jsonb hands keys back in its own order: still valid.
    assert.equal(verifyAction('m1', { ...signed, input: { date: '2026-09-25', title: 'Pay fee' } }), true);
    assert.equal(verifyAction('m1', { ...signed, input: { ...signed.input, title: 'Something else' } }), false);
    assert.equal(verifyAction('m2', signed), false, 'bound to its message');
    assert.equal(verifyAction('m1', { ...action }), false, 'unsigned');
    assert.equal(verifyAction('m1', { ...signed, name: 'createGoal' }), false);
  } finally {
    if (previous === undefined) delete process.env.ACTION_SIGNING_SECRET;
    else process.env.ACTION_SIGNING_SECRET = previous;
  }
});
