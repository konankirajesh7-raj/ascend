import assert from 'node:assert/strict';
import test from 'node:test';
import { MockLanguageModelV4, convertArrayToReadableStream } from 'ai/test';
import { z } from 'zod';

import { aiObject, aiText, openStream, AIUnavailableError } from '@/lib/ai/run';
import { isCircuitOpen, recordFailure, recordSuccess, resetCircuits } from '@/lib/ai/breaker';
import { classifyError } from '@/lib/ai/telemetry';
import { normalisePlan } from '@/lib/ai/plan';
import { checkRateLimit, refundRateLimit } from '@/lib/utils/rate-limit';

// Contract tests for the AI runner: whatever a provider does — error, hang,
// return nothing, return junk — the caller gets an answer from the next one
// or one friendly error. Never a raw provider message, never a hang.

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

function entry(provider, model) {
  return { provider, modelId: model.modelId, model };
}

function failing(message = 'Service Unavailable https://secret.example/v1?key=abc') {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'broken',
    doGenerate: async () => {
      throw Object.assign(new Error(message), { statusCode: 503 });
    },
    doStream: async () => {
      throw Object.assign(new Error(message), { statusCode: 503 });
    },
  });
}

function answering(text, modelId = 'working') {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId,
    doGenerate: async () => ({
      content: [{ type: 'text', text }],
      finishReason: stop,
      usage,
      warnings: [],
    }),
    doStream: async () => ({
      stream: convertArrayToReadableStream([
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't' },
        ...text.split(' ').map((word, index) => ({
          type: 'text-delta',
          id: 't',
          delta: index ? ` ${word}` : word,
        })),
        { type: 'text-end', id: 't' },
        { type: 'finish', usage, finishReason: stop },
      ]),
    }),
  });
}

async function readText(stream) {
  let text = '';
  for await (const part of stream) if (part.type === 'text-delta') text += part.text;
  return text;
}

test.beforeEach(() => resetCircuits());

test('aiText falls over to the next provider when the first errors', async () => {
  const restore = silence();
  try {
    const result = await aiText({
      feature: 'test',
      prompt: 'hi',
      chain: [entry('gemini', failing()), entry('groq', answering('from groq'))],
    });
    assert.equal(result.text, 'from groq');
    assert.equal(result.provider, 'groq');
    assert.equal(result.usage?.inputTokens, 5);
  } finally {
    restore();
  }
});

test('an empty reply counts as a failure, not an answer', async () => {
  const restore = silence();
  try {
    const result = await aiText({
      feature: 'test',
      prompt: 'hi',
      chain: [entry('gemini', answering('   ')), entry('groq', answering('real answer'))],
    });
    assert.equal(result.text, 'real answer');
  } finally {
    restore();
  }
});

test('when every provider fails the error is friendly and leaks nothing', async () => {
  const restore = silence();
  try {
    await assert.rejects(
      aiText({ feature: 'test', prompt: 'hi', chain: [entry('gemini', failing()), entry('groq', failing())] }),
      (error) => {
        assert.ok(error instanceof AIUnavailableError);
        assert.doesNotMatch(error.message, /secret|key=|https?:/);
        assert.equal(error.failures.length, 2);
        assert.equal(error.failures[0].errorClass, 'provider_down');
        return true;
      },
    );
  } finally {
    restore();
  }
});

test('no configured provider is reported as such', async () => {
  await assert.rejects(aiText({ feature: 'test', prompt: 'hi', chain: [] }), (error) => {
    assert.ok(error instanceof AIUnavailableError);
    assert.equal(error.configured, false);
    return true;
  });
});

test('aiObject rejects output that breaks the schema and tries the next model', async () => {
  const restore = silence();
  try {
    const schema = z.object({ tasks: z.array(z.object({ title: z.string() })).min(1) });
    const result = await aiObject({
      feature: 'test',
      prompt: 'plan',
      schema,
      chain: [
        entry('gemini', answering('not json at all')),
        entry('groq', answering('{"tasks":[{"title":"Read chapter 1"}]}')),
      ],
    });
    assert.deepEqual(result.object, { tasks: [{ title: 'Read chapter 1' }] });
    assert.equal(result.provider, 'groq');
  } finally {
    restore();
  }
});

test('openStream swaps providers before the user sees anything', async () => {
  const restore = silence();
  try {
    const opened = await openStream({
      feature: 'test',
      messages: [{ role: 'user', content: 'hi' }],
      chain: [entry('gemini', failing()), entry('groq', answering('hello there friend'))],
    });
    assert.equal(opened.provider, 'groq');
    assert.equal(await readText(opened.stream), 'hello there friend');
  } finally {
    restore();
  }
});

test('a provider that never sends a token is abandoned at the first-chunk deadline', async () => {
  const restore = silence();
  try {
    const hanging = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'hanging',
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            // …and then nothing, ever.
          },
        }),
      }),
    });
    const started = performance.now();
    const opened = await openStream({
      feature: 'test',
      messages: [{ role: 'user', content: 'hi' }],
      firstChunkMs: 300,
      chain: [entry('gemini', hanging), entry('groq', answering('fallback reply'))],
    });
    assert.equal(await readText(opened.stream), 'fallback reply');
    assert.ok(performance.now() - started < 3_000, 'fell over well within the deadline budget');
  } finally {
    restore();
  }
});

test('the circuit opens after three straight failures and closes on success', () => {
  const now = Date.now();
  recordFailure('gemini', now);
  recordFailure('gemini', now);
  assert.equal(isCircuitOpen('gemini', now), false);
  recordFailure('gemini', now);
  assert.equal(isCircuitOpen('gemini', now + 1), true);
  assert.equal(isCircuitOpen('gemini', now + 61_000), false, 'cool-down expires');
  recordFailure('groq', now);
  recordSuccess('groq');
  recordFailure('groq', now);
  recordFailure('groq', now);
  assert.equal(isCircuitOpen('groq', now + 1), false, 'a success resets the count');
});

test('errors are sorted into coarse classes', () => {
  assert.equal(classifyError(Object.assign(new Error('x'), { statusCode: 401 })), 'auth');
  assert.equal(classifyError(Object.assign(new Error('models/foo is not found'), { statusCode: 404 })), 'model_gone');
  assert.equal(classifyError(Object.assign(new Error('slow down'), { statusCode: 429 })), 'rate_limited');
  assert.equal(classifyError(new Error('The operation timed out')), 'timeout');
  assert.equal(classifyError(new Error('bad_output: the model returned an empty response')), 'bad_output');
  assert.equal(classifyError(Object.assign(new Error('boom'), { statusCode: 502 })), 'provider_down');
});

test('plans are repaired: no past dates, no duplicates, clamped durations', () => {
  const plan = normalisePlan(
    {
      summary: ' Steady reps. ',
      tasks: [
        { title: 'Read', description: null, scheduled_date: '2020-01-01', scheduled_time: '7:30', duration_minutes: 2, recurrence: 'daily' },
        { title: 'read', description: '', scheduled_date: '2026-10-01', scheduled_time: null, duration_minutes: 30, recurrence: 'once' },
        { title: 'Mock test', description: 'Full paper', scheduled_date: '2027-5-9', scheduled_time: '25:00', duration_minutes: 900, recurrence: 'weekly' },
      ],
    },
    '2026-09-24',
    '2026-12-31',
  );
  assert.equal(plan.summary, 'Steady reps.');
  assert.equal(plan.tasks.length, 2, 'case-insensitive duplicate dropped');
  assert.deepEqual(plan.tasks[0], {
    title: 'Read',
    description: null,
    scheduled_date: '2026-09-24',
    scheduled_time: '07:30',
    duration_minutes: 10,
    recurrence: 'daily',
  });
  assert.equal(plan.tasks[1].scheduled_date, '2026-12-31', 'clamped to the target date');
  assert.equal(plan.tasks[1].scheduled_time, null, 'impossible time dropped');
  assert.equal(plan.tasks[1].duration_minutes, 240);
});

test('a refunded request does not count against the limit', () => {
  const key = `refund-test-${Math.random()}`;
  const config = { maxRequests: 1, windowMs: 60_000 };
  assert.equal(checkRateLimit(key, config).allowed, true);
  refundRateLimit(key);
  assert.equal(checkRateLimit(key, config).allowed, true, 'the failed call was given back');
  assert.equal(checkRateLimit(key, config).allowed, false);
});
