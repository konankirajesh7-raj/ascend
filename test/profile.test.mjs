import assert from 'node:assert/strict';
import test from 'node:test';

import { validateBlocks, freeWindows, expiryState, describeRoutine, toMinutes, hhmm } from '@/lib/profile/routine';
import { toRoutineDrafts } from '@/lib/ai/timetable';

const block = (weekday, start_time, end_time, label = 'Class', kind = 'class') => ({ weekday, start_time, end_time, label, kind });

test('times convert both ways and reject nonsense', () => {
  assert.equal(toMinutes('09:30'), 570);
  assert.equal(toMinutes('9:05:00'), 545);
  assert.equal(toMinutes('24:00'), null);
  assert.equal(toMinutes('noon'), null);
  assert.equal(hhmm('7:05:00'), '07:05');
});

test('the editor refuses backwards, unnamed and overlapping blocks', () => {
  const problems = validateBlocks([
    block(1, '09:00', '10:00', 'DBMS'),
    block(1, '09:30', '10:30', 'OS'),
    block(2, '11:00', '10:00', 'Backwards'),
    block(3, '10:00', '11:00', '  '),
    block(4, '09:00', '10:00', 'Fine'),
  ]);
  const messages = problems.map((p) => `${p.index}:${p.message}`);
  assert.ok(messages.some((m) => m.startsWith('1:Overlaps “DBMS”')));
  assert.ok(messages.some((m) => m.startsWith('2:It must end after it starts')));
  assert.ok(messages.some((m) => m.startsWith('3:Give it a name')));
  assert.ok(!messages.some((m) => m.startsWith('4:')), 'a valid block has no problem');
  assert.deepEqual(validateBlocks([block(1, '09:00', '10:00'), block(1, '10:00', '11:00')]), [], 'touching is not overlapping');
});

test('free windows are the gaps between fixed blocks, within waking hours', () => {
  const week = [block(1, '09:00', '12:30'), block(1, '13:30', '16:00'), block(1, '16:00', '17:00', 'Bus', 'commute')];
  assert.deepEqual(freeWindows(week, 1), [
    { start: '06:00', end: '09:00', minutes: 180 },
    { start: '12:30', end: '13:30', minutes: 60 },
    { start: '17:00', end: '22:30', minutes: 330 },
  ]);
  assert.deepEqual(freeWindows(week, 2), [{ start: '06:00', end: '22:30', minutes: 990 }], 'an empty day is one long window');
  assert.deepEqual(
    freeWindows([block(3, '06:10', '22:20')], 3, { minMinutes: 20 }),
    [],
    'slivers under the minimum are not windows',
  );
});

test('document expiry: expired, due within 30 days, or fine', () => {
  assert.equal(expiryState(null, '2026-09-24'), 'none');
  assert.equal(expiryState('2026-09-23', '2026-09-24'), 'expired');
  assert.equal(expiryState('2026-10-20', '2026-09-24'), 'expiring');
  assert.equal(expiryState('2027-03-31', '2026-09-24'), 'valid');
});

test('the coach gets one readable line per day', () => {
  const text = describeRoutine([block(1, '10:00:00', '11:00:00', 'OS'), block(1, '09:00:00', '10:00:00', 'DBMS'), block(2, '14:00', '17:00', 'DBMS Lab', 'lab')]);
  assert.equal(text, 'Mon: 09:00–10:00 DBMS (class), 10:00–11:00 OS (class)\nTue: 14:00–17:00 DBMS Lab (lab)');
  assert.equal(describeRoutine([block(1, '09:00', '10:00')], 3), '', 'nothing on that day');
});

test('timetable extraction keeps only usable blocks, sorted', () => {
  const drafts = toRoutineDrafts({
    blocks: [
      { day: 'tuesday', start: '14:00', end: '17:00', label: 'DBMS Lab', kind: 'lab', location: 'Lab 2' },
      { day: 'monday', start: '9:00', end: '9:50', label: 'Maths', kind: 'class', location: null },
      { day: 'monday', start: '11:00', end: '10:00', label: 'Backwards', kind: 'class', location: null },
      { day: 'friday', start: 'ten', end: '11:00', label: 'Unreadable', kind: 'class', location: null },
      { day: 'friday', start: '10:00', end: '11:00', label: '   ', kind: 'class', location: null },
    ],
    notes: null,
  });
  assert.deepEqual(drafts, [
    { weekday: 1, start_time: '09:00', end_time: '09:50', kind: 'class', label: 'Maths', location: null, source: 'timetable_photo' },
    { weekday: 2, start_time: '14:00', end_time: '17:00', kind: 'lab', label: 'DBMS Lab', location: 'Lab 2', source: 'timetable_photo' },
  ]);
});
