import assert from 'node:assert/strict';
import test from 'node:test';

import { calendarLines } from '@/lib/ai/prompts';
import { executeAction, describeStoredAction, ACTION_SCHEMAS } from '@/lib/ai/coachActions';
import { isActionName, ACTION_NAMES } from '@/lib/ai/actionTypes';

test('the calendar spells out weekdays so models do not have to compute them', () => {
  const lines = calendarLines('2026-09-24');
  assert.match(lines, /^Today: Thursday 2026-09-24$/m);
  assert.match(lines, /Friday 2026-09-25/);
  assert.match(lines, /Monday 2026-09-28/);
  assert.match(lines, /Thursday 2026-10-01/, 'seven days ahead, across a month boundary');
  assert.equal(calendarLines('not a date'), 'Today: not a date');
});

test('the shared action vocabulary matches the server schemas', () => {
  assert.deepEqual([...ACTION_NAMES].sort(), Object.keys(ACTION_SCHEMAS).sort());
  assert.equal(isActionName('createTask'), true);
  assert.equal(isActionName('findTasks'), false, 'read-only tools are never confirm cards');
  assert.equal(isActionName('deleteEverything'), false);
});

test('a malformed proposal is refused before touching the database', async () => {
  const db = new Proxy({}, { get: () => { throw new Error('database must not be touched'); } });
  const result = await executeAction(db, 'user', '2026-09-24', 'createTask', { title: '' });
  assert.deepEqual(result, { ok: false, error: 'This suggestion was malformed, so nothing was changed.' });
  const moved = await executeAction(db, 'user', '2026-09-24', 'rescheduleTask', { task_id: 5 });
  assert.equal(moved.ok, false);
});

test('history lines tell the model what the user decided', () => {
  const base = { toolCallId: 't', name: 'createTask', input: { title: 'Pay fee' } };
  assert.match(describeStoredAction({ ...base, status: 'done', summary: 'Added it.' }), /confirmed — Added it\./);
  assert.match(describeStoredAction({ ...base, status: 'declined' }), /declined by the user/);
  assert.match(describeStoredAction({ ...base, status: 'proposed' }), /not answered yet/);
});
