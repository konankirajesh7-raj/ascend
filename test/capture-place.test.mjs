import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeTasks } from '@/lib/capture/server';
import { quickParse } from '@/lib/capture/parse';

// Thursday 24 Sep 2026, 20:00 in India; college 09:15–16:00 on weekdays.
const NOW = new Date('2026-09-24T14:30:00Z');
const TZ = 'Asia/Kolkata';
const context = {
  today: '2026-09-24',
  nowMinutes: 20 * 60,
  routine: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: '09:15', end_time: '16:00' })),
  busy: [],
};
const task = (text) => ({ ...quickParse(text, NOW, TZ), goal_id: null });

test('a fixed time stays exactly where the student put it', () => {
  const [draft] = placeTasks([task('meet prof tomorrow at 3pm')], context);
  assert.equal(draft.date, '2026-09-25');
  assert.equal(draft.time, '15:00');
  assert.equal(draft.due_date, null);
  assert.equal(draft.note, 'At the time you gave.');
});

test('"by Friday 5pm" is worked on before Friday 5pm, outside class', () => {
  const [draft] = placeTasks([task('submit lab record by Friday 5pm')], context);
  assert.equal(draft.due_date, '2026-09-25');
  assert.equal(draft.due_time, '17:00');
  // Due tomorrow, so high priority; tonight is free after 20:30.
  assert.equal(draft.priority, 'high');
  assert.ok(draft.date <= '2026-09-25');
  const clash = draft.date === '2026-09-25' && draft.time >= '09:15' && draft.time < '16:00';
  assert.equal(clash, false, `placed in class time: ${draft.date} ${draft.time}`);
  assert.equal(draft.tight, false);
});

test('an undated task goes to the next free slot, not into class', () => {
  const [draft] = placeTasks([task('buy a lab notebook')], context);
  assert.equal(draft.date, '2026-09-24');
  assert.ok(draft.time >= '20:30', draft.time);
});

test('two tasks do not land on the same slot', () => {
  const drafts = placeTasks([task('buy a lab notebook'), task('call home')], context);
  assert.notEqual(`${drafts[0].date} ${drafts[0].time}`, `${drafts[1].date} ${drafts[1].time}`);
});

test('an existing task blocks its time', () => {
  const busy = [{ date: '2026-09-24', start: '20:30', end: '22:30' }];
  const [draft] = placeTasks([task('buy a lab notebook')], { ...context, busy });
  assert.notEqual(draft.date, '2026-09-24');
  // Next day is a college day: after class.
  assert.ok(draft.time >= '16:00', `${draft.date} ${draft.time}`);
});

test('a past deadline becomes a do-it-today warning', () => {
  const [draft] = placeTasks([{ ...task('pay fine'), date: '2026-09-20', deadline: true }], context);
  assert.equal(draft.date, '2026-09-24');
});

test('a day with no time gets a free slot that day, after class', () => {
  const [draft] = placeTasks([task('revise signals for 2 hours tomorrow evening')], context);
  assert.equal(draft.date, '2026-09-25');
  assert.ok(draft.time >= '16:00', draft.time);
  assert.equal(draft.minutes, 120);
  assert.equal(draft.note, 'In free time on the day you gave.');
});

test('a deadline tomorrow with tonight gone still fits before it is due', () => {
  const [draft] = placeTasks([task('submit lab record by Friday 5pm')], { ...context, nowMinutes: 23 * 60 });
  assert.equal(draft.tight, false);
  assert.equal(draft.date, '2026-09-25');
  // After class (16:00), finished by 17:00.
  assert.equal(draft.time, '16:00');
  assert.equal(draft.note, 'On the deadline day, before it is due.');
});
