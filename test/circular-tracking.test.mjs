import assert from 'node:assert/strict';
import test from 'node:test';

import { buildReviewItems, cleanExtraction, isPenalty, isTrackable, timeFromQuote } from '@/lib/circulars/logic';

test('a time the model missed is recovered from the line it quoted', () => {
  assert.equal(timeFromQuote('Biometric authentication (Seminar Hall 1) 15-10-2026, 10:00 AM - 1:00 PM'), '10:00');
  assert.equal(timeFromQuote('on or before 14-10-2026, 4:00 PM'), '16:00');
  assert.equal(timeFromQuote('report by 4 pm at the office'), '16:00');
  assert.equal(timeFromQuote('from 9.30 in the Seminar Hall'), '09:30');
  assert.equal(timeFromQuote('Last date: 10-10-2026'), null, 'a date is not a time');
  assert.equal(timeFromQuote('Room 12, Block 4'), null);
});

test('cleaning fills an empty event time from its quote', () => {
  const clean = cleanExtraction({
    is_notice: true, title: 'x', issued_on: null, reference_no: null, department: null, contact: null, summary: '', summary_te: null,
    priority: 'medium',
    audience: { everyone: true, programs: [], branches: [], years: [], semesters: [], sections: [], notes: null },
    eligibility: { criteria: [], min_cgpa: null, max_family_income: null, hostel_only: false, day_scholars_only: false },
    deadlines: [], actions: [], documents: [], fees: [],
    events: [{ title: 'Biometric', date: '2026-10-15', time: null, venue: 'Seminar Hall 1', page: 2, quote: '15-10-2026, 10:00 AM - 1:00 PM', confidence: 0.9 }],
    revises: null,
  });
  assert.equal(clean.events[0].time, '10:00');
});

test('progress counts steps and papers, not deadline lines or fines', () => {
  assert.equal(isTrackable({ kind: 'action', title: 'Apply online' }), true);
  assert.equal(isTrackable({ kind: 'document', title: 'Aadhaar' }), true);
  assert.equal(isTrackable({ kind: 'fee', title: 'Pay Processing fee — ₹100', task_id: 't1' }), true);
  assert.equal(isTrackable({ kind: 'deadline', title: 'Last date' }), false);
  assert.equal(isPenalty({ kind: 'fee', title: 'Late fine for printed application (only if late)', task_id: null }), true);
  assert.equal(isTrackable({ kind: 'fee', title: 'Late fine (only if late)', task_id: null }), false);
});

test('a fine never borrows the notice deadline as its own date', () => {
  const items = buildReviewItems(
    cleanExtraction({
      is_notice: true, title: 'x', issued_on: null, reference_no: null, department: null, contact: null, summary: '', summary_te: null,
      priority: 'medium',
      audience: { everyone: true, programs: [], branches: [], years: [], semesters: [], sections: [], notes: null },
      eligibility: { criteria: [], min_cgpa: null, max_family_income: null, hostel_only: false, day_scholars_only: false },
      deadlines: [{ label: 'Apply', date: '2026-10-10', time: null, page: 1, quote: 'q', confidence: 1 }],
      actions: [], documents: [], events: [],
      fees: [{ label: 'Late fine', amount: 200, due_date: null, payment_mode: null, late_fine: 'Rs 200/day', page: 4, quote: 'q', confidence: 1 }],
      revises: null,
    }),
    '2026-09-24',
    new Set(),
  );
  const fine = items.find((item) => item.kind === 'fee');
  assert.equal(fine.due_date, null);
  assert.equal(fine.makeTask, false);
});

import { clashes } from '@/lib/circulars/logic';

test('steps of one notice are one commitment, not a clash', () => {
  const sameNotice = [
    { date: '2026-10-10', title: 'Scholarship', group: 'a' },
    { date: '2026-10-14', title: 'Scholarship', group: 'a' },
    { date: '2026-10-15', title: 'Scholarship', group: 'a' },
  ];
  assert.equal(clashes(sameNotice).length, 0);
  const three = [...sameNotice, { date: '2026-10-12', title: 'Exam fee', group: 'b' }, { date: '2026-10-13', title: 'Project review', group: 'c' }];
  assert.deepEqual(clashes(three)[0].titles, ['Scholarship', 'Exam fee', 'Project review']);
});

test('an action that repeats a fixed-time event is folded into the event', () => {
  const base = {
    is_notice: true, title: 'x', issued_on: null, reference_no: null, department: null, contact: null, summary: '', summary_te: null,
    priority: 'medium',
    audience: { everyone: true, programs: [], branches: [], years: [], semesters: [], sections: [], notes: null },
    eligibility: { criteria: [], min_cgpa: null, max_family_income: null, hostel_only: false, day_scholars_only: false },
    deadlines: [], documents: [], fees: [], revises: null,
  };
  const cite = { page: 1, quote: 'q', confidence: 1 };
  const items = buildReviewItems(
    cleanExtraction({
      ...base,
      actions: [
        { title: 'Collect hall tickets', details: null, due_date: '2026-10-06', due_time: '10:00', minutes: 20, ...cite },
        { title: 'Revise unit 1', details: null, due_date: '2026-10-06', due_time: null, minutes: 60, ...cite },
      ],
      events: [{ title: 'Hall ticket collection', date: '2026-10-06', time: '10:00', venue: 'ECE office', ...cite }],
    }),
    '2026-09-24',
    new Set(),
  );
  assert.deepEqual(items.filter((i) => i.makeTask).map((i) => i.title), ['Revise unit 1', 'Hall ticket collection']);
});
