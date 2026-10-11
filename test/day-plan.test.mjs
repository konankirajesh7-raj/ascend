import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDayPlan, nowNext } from '@/lib/plan/today';

// Friday 25 Sep 2026; college 09:15–16:00.
const TODAY = '2026-09-25';
const routine = [{ weekday: 5, start_time: '09:15', end_time: '16:00' }];
const task = (over) => ({ id: over.title, scheduled_date: TODAY, scheduled_time: null, duration_minutes: 30, status: 'pending', due_date: null, ...over });

test('headline: tasks, the first time, a close deadline', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 7 * 60,
    routine,
    tasks: [task({ title: 'Gym', scheduled_time: '07:30:00' }), task({ title: 'Read' })],
    due: [{ id: 'd1', circular_id: 'c1', title: 'Scholarship form', due_date: '2026-09-27', notice: 'NSP' }],
  });
  assert.equal(plan.todo.length, 2);
  assert.equal(plan.todo[0].title, 'Gym');
  assert.match(plan.headline, /^2 tasks today, first at 07:30\. Scholarship form is due in 2 days\./);
});

test('free time excludes classes and today\'s timed tasks', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 15 * 60,
    routine,
    tasks: [task({ title: 'Lab record', scheduled_time: '17:00', duration_minutes: 60 })],
    due: [],
  });
  assert.deepEqual(plan.free.map((w) => `${w.start}-${w.end}`), ['16:00-17:00', '18:00-22:30']);
  assert.equal(plan.freeMinutes, 330);
});

test('a slipped task gets a free slot today; one past its own deadline does not come back', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 16 * 60,
    routine,
    tasks: [
      task({ title: 'Pay fee', scheduled_date: '2026-09-24', status: 'missed', due_date: '2026-09-30' }),
      task({ title: 'Old form', scheduled_date: '2026-09-23', status: 'missed', due_date: '2026-09-24' }),
      task({ title: 'Ancient', scheduled_date: '2026-09-10', status: 'missed' }),
    ],
    due: [],
  });
  assert.deepEqual(plan.carryOver.map((c) => c.task.title), ['Pay fee']);
  assert.equal(plan.carryOver[0].slot, '17:00');
  assert.match(plan.headline, /1 slipped from earlier — there is time at 17:00\./);
});

test('late at night there is no free time left', () => {
  const plan = buildDayPlan({ today: TODAY, nowMinutes: 23 * 60, routine, tasks: [], due: [] });
  assert.equal(plan.freeMinutes, 0);
  assert.equal(plan.headline, 'Nothing planned today.');
});

test('all done is celebrated, and free time is offered', () => {
  const plan = buildDayPlan({ today: TODAY, nowMinutes: 18 * 60, routine, tasks: [task({ title: 'A', status: 'completed' })], due: [] });
  assert.equal(plan.doneCount, 1);
  assert.match(plan.headline, /^All 1 of today's task is done\. 4½ h free from 18:00\.$/);
});

test('deadlines further than three days out are not "due soon"', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 8 * 60,
    routine,
    tasks: [],
    due: [
      { id: 'a', circular_id: 'c', title: 'Far', due_date: '2026-10-05', notice: null },
      { id: 'b', circular_id: 'c', title: 'Today one', due_date: TODAY, notice: null },
    ],
  });
  assert.deepEqual(plan.dueSoon.map((d) => d.item.title), ['Today one']);
  assert.match(plan.headline, /Today one is due today\./);
});

test('timeline orders the local now-line, classes, timed tasks, free windows, and dated deadlines', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 8 * 60 + 30,
    routine: [
      { id: 'dbms', weekday: 5, start_time: '09:15', end_time: '10:15', kind: 'class', label: 'DBMS', location: 'Room 12' },
      { id: 'lab', weekday: 5, start_time: '11:00', end_time: '12:30', kind: 'lab', label: 'Networks Lab', location: 'Lab 3' },
    ],
    tasks: [task({ title: 'Submit record', scheduled_time: '13:00', duration_minutes: 30 })],
    due: [
      { id: 'today', circular_id: 'c1', title: 'Fee form', due_date: TODAY, notice: null },
      { id: 'tomorrow', circular_id: 'c2', title: 'ID copy', due_date: '2026-09-26', notice: 'Office' },
    ],
  });

  assert.deepEqual(plan.timeline.map((entry) => `${entry.date}:${entry.type}:${entry.start ?? entry.at ?? entry.label}`), [
    `${TODAY}:now:08:30`,
    `${TODAY}:free:08:30`,
    `${TODAY}:class:09:15`,
    `${TODAY}:free:10:15`,
    `${TODAY}:class:11:00`,
    `${TODAY}:free:12:30`,
    `${TODAY}:task:13:00`,
    `${TODAY}:free:13:30`,
    `${TODAY}:deadline:Fee form`,
    '2026-09-26:deadline:ID copy',
  ]);
  assert.deepEqual(plan.timeline.filter((entry) => entry.type === 'class').map(({ label, kind, location }) => ({ label, kind, location })), [
    { label: 'DBMS', kind: 'class', location: 'Room 12' },
    { label: 'Networks Lab', kind: 'lab', location: 'Lab 3' },
  ]);
  assert.equal(plan.timeline.find((entry) => entry.type === 'free').suggestion, 'Fits a 45 min focus block');
  assert.equal(plan.nowMinutes, 8 * 60 + 30);
});

test('free windows suggest a pending untimed task that fits', () => {
  const plan = buildDayPlan({
    today: TODAY,
    nowMinutes: 16 * 60,
    routine,
    tasks: [task({ title: 'Read chapter', duration_minutes: 25 })],
    due: [],
  });
  assert.equal(plan.timeline.find((entry) => entry.type === 'free').suggestion, 'Fits Read chapter (25 min)');
});

test('term dates, holiday, and cancellation exceptions determine class entries', () => {
  const routineWithClasses = [
    { id: 'lecture', weekday: 5, start_time: '09:00', end_time: '10:00', kind: 'class', label: 'Biology', location: null },
    { id: 'lab', weekday: 5, start_time: '10:30', end_time: '12:00', kind: 'lab', label: 'Chemistry lab', location: 'Block B' },
  ];
  const build = (date, exceptions = []) => buildDayPlan({
    today: date,
    nowMinutes: 7 * 60,
    routine: routineWithClasses,
    tasks: [],
    due: [],
    term: { term_start: '2026-09-25', term_end: '2026-09-30' },
    exceptions,
  });

  assert.deepEqual(build('2026-09-24').timeline.filter((entry) => entry.type === 'class'), []);
  assert.deepEqual(build('2026-10-01').timeline.filter((entry) => entry.type === 'class'), []);
  assert.deepEqual(build(TODAY, [{ id: 'holiday', exception_date: TODAY, kind: 'holiday', routine_block_id: null, label: null, start_time: null, end_time: null, location: null }]).timeline.filter((entry) => entry.type === 'class'), []);
  assert.deepEqual(
    build(TODAY, [{ id: 'cancel-lab', exception_date: TODAY, kind: 'cancelled', routine_block_id: 'lab', label: null, start_time: null, end_time: null, location: null }])
      .timeline.filter((entry) => entry.type === 'class').map((entry) => entry.id),
    ['lecture'],
  );
  assert.deepEqual(
    build(TODAY, [{ id: 'makeup', exception_date: TODAY, kind: 'extra_class', routine_block_id: null, label: 'Make-up class', start_time: '14:00', end_time: '15:00', location: 'Hall 2' }])
      .timeline.filter((entry) => entry.type === 'class').map(({ id, label, location }) => ({ id, label, location })),
    [
      { id: 'lecture', label: 'Biology', location: null },
      { id: 'lab', label: 'Chemistry lab', location: 'Block B' },
      { id: 'makeup', label: 'Make-up class', location: 'Hall 2' },
    ],
  );
});

test('nowNext uses the snapshot clock, treats interval boundaries consistently, and ignores other dates', () => {
  const makePlan = (nowMinutes, tasks = []) => buildDayPlan({
    today: TODAY,
    nowMinutes,
    routine: [{ id: 'lecture', weekday: 5, start_time: '09:00', end_time: '10:00', kind: 'class', label: 'Biology', location: 'Room 4' }],
    tasks: [
      task({ title: 'Earlier date', scheduled_date: '2026-09-24', scheduled_time: '08:00' }),
      task({ title: 'Lab notes', scheduled_time: '10:00', duration_minutes: 30 }),
      ...tasks,
    ],
    due: [{ id: 'future-due', circular_id: 'c', title: 'Tomorrow deadline', due_date: '2026-09-26', notice: null }],
  });

  const beforeClass = nowNext(makePlan(8 * 60 + 59));
  assert.equal(beforeClass.now, null);
  assert.equal(beforeClass.next.label, 'Biology');

  const atClassStart = nowNext(makePlan(9 * 60));
  assert.equal(atClassStart.now.label, 'Biology');
  assert.equal(atClassStart.next.label, 'Lab notes');

  const atTaskStart = nowNext(makePlan(10 * 60));
  assert.equal(atTaskStart.now.label, 'Lab notes');
  assert.equal(atTaskStart.next, null);

  const atTaskEnd = nowNext(makePlan(10 * 60 + 30));
  assert.equal(atTaskEnd.now.type, 'free');
  assert.equal(atTaskEnd.next, null);

  const afterToday = nowNext(makePlan(23 * 60 + 59));
  assert.equal(afterToday.now, null);
  assert.equal(afterToday.next, null);
});
