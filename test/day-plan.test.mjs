import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDayPlan } from '@/lib/plan/today';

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
