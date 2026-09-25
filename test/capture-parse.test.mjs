import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quickParse, needsAi, utcOffsetMinutes, findWhen } from '@/lib/capture/parse';

// Thursday 24 Sep 2026, 20:00 in India.
const NOW = new Date('2026-09-24T14:30:00Z');
const TZ = 'Asia/Kolkata';
const parse = (text) => quickParse(text, NOW, TZ);

test('IST is 330 minutes east of UTC', () => {
  assert.equal(utcOffsetMinutes(NOW, TZ), 330);
  assert.equal(utcOffsetMinutes(NOW, 'UTC'), 0);
});

test('a deadline with a day and a time', () => {
  const task = parse('submit lab record by Friday 5pm');
  assert.equal(task.title, 'Submit lab record');
  assert.equal(task.date, '2026-09-25');
  assert.equal(task.time, '17:00');
  assert.equal(task.deadline, true);
  assert.equal(task.when_text, 'Friday 5pm');
});

test('a plain day is when to do it, not a deadline', () => {
  const task = parse('call mom tomorrow');
  assert.equal(task.title, 'Call mom');
  assert.equal(task.date, '2026-09-25');
  assert.equal(task.time, null);
  assert.equal(task.deadline, false);
});

test('"due" anywhere makes it a deadline', () => {
  const task = parse('DSP assignment due next monday');
  assert.equal(task.title, 'DSP assignment');
  assert.equal(task.date, '2026-09-28');
  assert.equal(task.deadline, true);
});

test('a time already past today moves to tomorrow', () => {
  const task = parse('meet prof at 3pm');
  assert.equal(task.title, 'Meet prof');
  assert.equal(task.date, '2026-09-25');
  assert.equal(task.time, '15:00');
});

test('no date at all leaves the date for the scheduler', () => {
  const task = parse('buy a lab notebook');
  assert.equal(task.title, 'Buy a lab notebook');
  assert.equal(task.date, null);
  assert.equal(task.when_text, null);
});

test('recurrence, priority and duration words come out of the title', () => {
  const task = parse('urgent: revise signals for 2 hours every day at 6am');
  assert.equal(task.title, 'Revise signals');
  assert.equal(task.recurrence, 'daily');
  assert.equal(task.priority, 'high');
  assert.equal(task.minutes, 120);
  assert.equal(task.time, '06:00');
});

test('filler like "remind me to" is dropped', () => {
  assert.equal(parse('remind me to pay hostel fee before 30 Sep').title, 'Pay hostel fee');
  assert.equal(parse('remind me to pay hostel fee before 30 Sep').deadline, true);
});

test('the date is read in the student timezone, whatever the server runs in', () => {
  // 01:30 on the 26th in India is still the 25th in UTC.
  const late = new Date('2026-09-25T20:00:00Z');
  assert.equal(findWhen('tomorrow', late, TZ).date, '2026-09-27');
  assert.equal(findWhen('tomorrow', late, 'UTC').date, '2026-09-26');
});

test('"in 2 hours" is a time, not a duration', () => {
  const task = parse('call the warden in 2 hours');
  assert.equal(task.minutes, null);
  assert.equal(task.date, '2026-09-24');
  assert.equal(task.time, '22:00');
});

test('a duration next to a day', () => {
  const task = parse('read for 30 min tomorrow');
  assert.equal(task.title, 'Read');
  assert.equal(task.minutes, 30);
  assert.equal(task.date, '2026-09-25');
});

test('several tasks, Telugu or corrections go to the AI', () => {
  assert.equal(needsAi('submit lab record by Friday 5pm'), false);
  assert.equal(needsAi('buy milk, call mom'), true);
  assert.equal(needsAi('record submit\nfee pay'), true);
  assert.equal(needsAi('ఫీజు కట్టాలి శుక్రవారం'), true);
  assert.equal(needsAi('gym at 6 no wait 7'), true);
  assert.equal(needsAi('pay ₹500 fee by Friday'), false);
});

// Friday 25 Sep 2026 in India: 08:00 and 19:00.
const FRI_MORNING = new Date('2026-09-25T02:30:00Z');
const FRI_EVENING = new Date('2026-09-25T13:30:00Z');

test('numeric dates are day first, as written in India', () => {
  assert.equal(quickParse('pay hostel fee by 5/10', FRI_MORNING, TZ).date, '2026-10-05');
  assert.equal(quickParse('fee due 05.10.2026', FRI_MORNING, TZ).date, '2026-10-05');
});

test('a date that is today stays today, morning or evening, on any server clock', () => {
  for (const now of [FRI_MORNING, FRI_EVENING]) {
    assert.equal(quickParse('submit record by Friday', now, TZ).date, '2026-09-25');
    assert.equal(quickParse('pay exam fee by 25 Sep', now, TZ).date, '2026-09-25');
  }
});

test('a weekday that has passed means next week; a gone time on it too', () => {
  assert.equal(quickParse('return book by Wednesday', FRI_MORNING, TZ).date, '2026-09-30');
  assert.equal(quickParse('lab by Friday 5pm', FRI_MORNING, TZ).date, '2026-09-25');
  assert.equal(quickParse('lab by Friday 5pm', FRI_EVENING, TZ).date, '2026-10-02');
});

test('an explicit past date is not moved to next year (it is overdue)', () => {
  assert.equal(quickParse('pay fine by 20 Sep', FRI_MORNING, TZ).date, '2026-09-20');
  // The nearest 5 January is next year's.
  assert.equal(quickParse('renew card by 5 Jan', FRI_MORNING, TZ).date, '2027-01-05');
});
