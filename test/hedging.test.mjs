import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4 } from 'ai/test';

import { aiText, AIUnavailableError } from '@/lib/ai/run';
import { resetCircuits } from '@/lib/ai/breaker';
import { toRoutineDrafts } from '@/lib/ai/timetable';

const usage = {
  inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 3, text: 3, reasoning: 0 },
};

const silence = () => {
  const warn = console.warn;
  console.warn = () => {};
  return () => {
    console.warn = warn;
  };
};

const entry = (provider, model) => ({ provider, modelId: model.modelId, model });

/** Answers after `ms`, or rejects when cancelled; records whether it was cancelled. */
function slow(text, ms, modelId) {
  const state = { cancelled: false };
  const model = new MockLanguageModelV4({
    provider: 'mock',
    modelId,
    doGenerate: ({ abortSignal }) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => resolve({ content: [{ type: 'text', text }], finishReason: { unified: 'stop', raw: 'stop' }, usage, warnings: [] }),
          ms,
        );
        abortSignal?.addEventListener('abort', () => {
          state.cancelled = true;
          clearTimeout(timer);
          reject(new Error('aborted'));
        });
      }),
  });
  return { model, state };
}

test.beforeEach(() => resetCircuits());

test('a slow model does not hold up the next one: the first answer wins', async () => {
  const restore = silence();
  try {
    const stuck = slow('late answer', 5_000, 'overloaded');
    const quick = slow('fast answer', 100, 'healthy');
    const started = performance.now();
    const result = await aiText({
      feature: 'test',
      prompt: 'hi',
      hedgeAfterMs: 200,
      chain: [entry('gemini', stuck.model), entry('gemini', quick.model)],
    });
    assert.equal(result.text, 'fast answer');
    assert.equal(result.model, 'healthy');
    assert.ok(performance.now() - started < 1_500, 'answered long before the slow model would have');
    assert.equal(stuck.state.cancelled, true, 'the loser is cancelled, not left running');
  } finally {
    restore();
  }
});

test('with hedging, a failure starts the next model immediately', async () => {
  const restore = silence();
  try {
    const broken = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'broken',
      doGenerate: async () => {
        throw Object.assign(new Error('Service Unavailable'), { statusCode: 503 });
      },
    });
    const quick = slow('ok', 50, 'healthy');
    const started = performance.now();
    const result = await aiText({ feature: 'test', prompt: 'hi', hedgeAfterMs: 10_000, chain: [entry('gemini', broken), entry('gemini', quick.model)] });
    assert.equal(result.text, 'ok');
    assert.ok(performance.now() - started < 1_000, 'did not wait for the hedge timer after a failure');
  } finally {
    restore();
  }
});

test('with hedging, all models failing still gives one friendly error', async () => {
  const restore = silence();
  try {
    const broken = () =>
      new MockLanguageModelV4({
        provider: 'mock',
        modelId: 'broken',
        doGenerate: async () => {
          throw Object.assign(new Error('Service Unavailable'), { statusCode: 503 });
        },
      });
    await assert.rejects(
      aiText({ feature: 'test', prompt: 'hi', hedgeAfterMs: 100, chain: [entry('gemini', broken()), entry('groq', broken())] }),
      (error) => error instanceof AIUnavailableError && error.failures.length === 2,
    );
  } finally {
    restore();
  }
});

test('subject codes carry their full names from the legend', () => {
  // Sorted by start time, so lunch (12:15) comes before the lab (13:00).
  const [lunch, lab] = toRoutineDrafts({
    blocks: [
      { day: 'monday', start: '13:00', end: '15:00', label: 'MPMC LAB', full_name: 'Microprocessors and Microcontrollers Lab', kind: 'lab', location: null },
      { day: 'monday', start: '12:15', end: '13:00', label: 'LUNCH', full_name: 'Lunch', kind: 'meal', location: null },
    ],
    notes: null,
  });
  assert.equal(lab.label, 'MPMC LAB (Microprocessors and Microcontrollers Lab)');
  assert.equal(lunch.label, 'LUNCH', 'a name that only repeats the code is not added');
});
