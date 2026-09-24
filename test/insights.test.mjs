import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deadlineRadar, feeSummary, noticeLines } from '@/lib/circulars/insights';

const TODAY = '2026-10-07';
const notices = [
  { id: 'n1', title: 'Post-Matric Scholarship', status: 'committed' },
  { id: 'n2', title: 'Supplementary exams', status: 'ready' },
  { id: 'n3', title: 'Old notice', status: 'superseded' },
];
const item = (over) => ({ id: over.title, circular_id: 'n1', kind: 'action', due_date: null, amount: null, done: false, task_id: 't', details: null, ...over });
const items = [
  item({ title: 'Apply online', due_date: '2026-10-10', done: true }),
  item({ title: 'Submit printout', due_date: '2026-10-14' }),
  item({ title: 'Aadhaar card', kind: 'document', due_date: '2026-10-10', done: true }),
  item({ title: 'Income certificate', kind: 'document', due_date: '2026-10-10' }),
  item({ title: 'Processing fee', kind: 'fee', amount: 100, due_date: '2026-10-10' }),
  item({ title: 'Late fine (only if late)', kind: 'fee', amount: null, task_id: null, details: 'Rs. 200 per day after 14-10-2026' }),
  item({ title: 'Last date', kind: 'deadline', due_date: '2026-10-10', task_id: null }),
  item({ title: 'Exam fee', kind: 'fee', amount: 500, due_date: '2026-10-12', circular_id: 'n2' }),
];

test('coach lines: progress, next due, missing documents, unpaid fees', () => {
  const lines = noticeLines(notices, items, TODAY);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^- "Post-Matric Scholarship": 2 of 5 steps done/);
  assert.match(lines[0], /next: Processing fee — Sat, 10 Oct, due in 3 days/);
  assert.match(lines[0], /documents ready 1 of 2 \(missing: Income certificate\)/);
  assert.match(lines[0], /unpaid: Processing fee ₹100/);
  assert.doesNotMatch(lines[0], /Late fine/);
  // Read but not committed: flagged so the coach can nudge.
  assert.match(lines[1], /"Supplementary exams" \(read but NOT yet added to the plan\)/);
});

test('fees: only committed notices, fines apart, totals and overdue', () => {
  const later = feeSummary(notices, items, '2026-10-11');
  assert.deepEqual(later.unpaid.map((row) => row.item.title), ['Processing fee']);
  assert.equal(later.totalDue, 100);
  assert.equal(later.overdue, 1);
  assert.equal(later.unpaid[0].days, -1);
  assert.deepEqual(later.fines, [{ notice: 'Post-Matric Scholarship', text: 'Rs. 200 per day after 14-10-2026' }]);

  const paid = feeSummary(notices, items.map((row) => (row.title === 'Processing fee' ? { ...row, done: true } : row)), TODAY);
  assert.equal(paid.totalDue, 0);
  assert.equal(paid.totalPaid, 100);
});

test('radar: weeks rated by separate deadlines and planned hours', () => {
  const weeks = deadlineRadar(
    [
      { title: 'Apply', date: '2026-10-08', notice: 'Scholarship' },
      { title: 'Fee', date: '2026-10-09', notice: 'Scholarship' },
      { title: 'Exam fee', date: '2026-10-12', notice: 'Exams' },
      { title: 'Record', date: '2026-10-13', notice: null },
      { title: 'Project', date: '2026-10-15', notice: 'Project' },
    ],
    [{ scheduled_date: '2026-10-22', duration_minutes: 9 * 60 }],
    TODAY,
  );
  assert.deepEqual(weeks.map((week) => week.start), ['2026-10-07', '2026-10-14', '2026-10-21', '2026-10-28']);
  // Two steps of one notice plus two more notices: three separate deadlines.
  assert.equal(weeks[0].load, 'heavy');
  assert.equal(weeks[0].deadlines.length, 4);
  assert.equal(weeks[1].load, 'light');
  assert.equal(weeks[2].load, 'busy');
  assert.equal(weeks[3].load, 'free');
});

test('radar: many steps of one notice in a week still make it busy', () => {
  const steps = ['Apply', 'Pay fee', 'Print', 'Submit'].map((title) => ({ title, date: '2026-10-10', notice: 'Scholarship' }));
  assert.equal(deadlineRadar(steps, [], TODAY)[0].load, 'busy');
  assert.equal(deadlineRadar(steps.slice(0, 1), [], TODAY)[0].load, 'light');
});
