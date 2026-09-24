import assert from 'node:assert/strict';
import test from 'node:test';

import {
  appliesToMe,
  buildIcs,
  buildReviewItems,
  clashes,
  cleanExtraction,
  digestText,
  eligibilityVerdict,
  escalate,
  normaliseBranch,
  reminderStep,
  scheduleItems,
} from '@/lib/circulars/logic';

const cite = { page: 1, quote: 'as printed', confidence: 0.9 };

function extraction(overrides = {}) {
  return {
    is_notice: true,
    title: 'Post-matric scholarship renewal 2026-27',
    issued_on: '2026-09-20',
    reference_no: 'SCH/2026/14',
    department: 'Scholarship Cell',
    contact: 'Scholarship Cell, Room 12',
    summary: 'Renew your scholarship online and submit the documents.',
    summary_te: null,
    priority: 'high',
    audience: { everyone: false, programs: ['B.Tech'], branches: ['ECE', 'CSE'], years: [3], semesters: [], sections: [], notes: null },
    eligibility: { criteria: [], min_cgpa: null, max_family_income: null, hostel_only: false, day_scholars_only: false },
    deadlines: [{ label: 'Last date to apply', date: '2026-10-10', time: '17:00', ...cite }],
    actions: [
      { title: 'Fill the online renewal form', details: null, due_date: null, due_time: null, minutes: 45, ...cite },
      { title: 'Submit printout at the cell', details: null, due_date: '2026-10-12', due_time: null, minutes: 30, ...cite },
    ],
    documents: [
      { name: 'Income certificate', kind: 'income_certificate', copies: 1, attested: false, ...cite },
      { name: 'Aadhaar copy', kind: 'aadhaar', copies: 2, attested: true, ...cite },
    ],
    fees: [{ label: 'processing fee', amount: 100, due_date: null, payment_mode: 'online', late_fine: null, ...cite }],
    events: [],
    revises: null,
    ...overrides,
  };
}

test('cleaning drops impossible dates and bounds everything the model returns', () => {
  const clean = cleanExtraction(
    extraction({
      issued_on: '2026-02-30',
      deadlines: [
        { label: 'Apply', date: '2026-09-31', time: '5 PM', page: 0, quote: 'x'.repeat(900), confidence: 7 },
        { label: '   ', date: '2026-10-01', time: null, ...cite },
      ],
      actions: [{ title: 'Do it', details: null, due_date: null, due_time: null, minutes: 9999, ...cite }],
    }),
  );
  assert.equal(clean.issued_on, null);
  assert.equal(clean.deadlines.length, 1, 'blank rows removed');
  assert.equal(clean.deadlines[0].date, null, 'Sept 31 is not a date');
  assert.equal(clean.deadlines[0].time, '17:00');
  assert.equal(clean.deadlines[0].page, null);
  assert.equal(clean.deadlines[0].quote.length, 300);
  assert.equal(clean.deadlines[0].confidence, 1);
  assert.equal(clean.actions[0].minutes, 480);
});

test('branches match whether written as codes or in full', () => {
  assert.equal(normaliseBranch('Electronics & Communication Engg.'), 'ECE');
  assert.equal(normaliseBranch('ECE'), 'ECE');
  assert.equal(normaliseBranch('Computer Science and Engineering'), 'CSE');
  assert.equal(normaliseBranch('CSE (AI & ML)'), 'CSE');
  assert.equal(normaliseBranch('Mechanical'), 'MECH');
});

test('"does it apply to me" compares the audience with the profile', () => {
  const audience = extraction().audience;
  const me = { program: 'B.Tech', branch: 'Electronics and Communication Engineering', year_of_study: 3, semester: 5, section: 'B' };
  assert.equal(appliesToMe(audience, me).verdict, 'yes');
  assert.equal(appliesToMe(audience, { ...me, year_of_study: 2 }).verdict, 'no');
  assert.match(appliesToMe(audience, { ...me, year_of_study: 2 }).reasons[0], /year 3; you are year 2/);
  assert.equal(appliesToMe(audience, { ...me, branch: null }).verdict, 'unclear', 'unknown branch cannot be judged');
  assert.equal(appliesToMe({ ...audience, everyone: true }, null).verdict, 'yes');
});

test('eligibility gives a verdict with reasons', () => {
  const rules = { criteria: ['Minimum 75% attendance'], min_cgpa: 7, max_family_income: null, hostel_only: false, day_scholars_only: false };
  assert.equal(eligibilityVerdict({ ...rules, criteria: [] }, { cgpa: 8.1, residence: null }).verdict, 'eligible');
  assert.equal(eligibilityVerdict({ ...rules, criteria: [] }, { cgpa: 6.4, residence: null }).verdict, 'not_eligible');
  const check = eligibilityVerdict(rules, { cgpa: 8.1, residence: null });
  assert.equal(check.verdict, 'check', 'attendance cannot be checked from the profile');
  assert.ok(check.reasons.some((reason) => reason.includes('75% attendance')));
  assert.equal(eligibilityVerdict({ ...rules, criteria: [], min_cgpa: null }, null).verdict, 'none');
});

test('urgency rises as the deadline nears', () => {
  assert.equal(escalate('low', '2026-09-25', '2026-09-24'), 'critical');
  assert.equal(escalate('medium', '2026-09-29', '2026-09-24'), 'high');
  assert.equal(escalate('critical', '2026-12-01', '2026-09-24'), 'critical', 'never lowered');
  assert.equal(escalate('low', null, '2026-09-24'), 'low');
});

test('the checklist: actions, fees become tasks; vault documents start ticked', () => {
  const items = buildReviewItems(cleanExtraction(extraction()), '2026-09-24', new Set(['aadhaar']));
  const tasks = items.filter((item) => item.makeTask);
  assert.deepEqual(tasks.map((item) => item.title), ['Fill the online renewal form', 'Submit printout at the cell', 'Pay processing fee — ₹100']);
  const form = items.find((item) => item.title === 'Fill the online renewal form');
  assert.equal(form.due_date, '2026-10-10', 'an undated action inherits the notice deadline');
  assert.equal(form.due_time, '17:00');
  assert.equal(items.find((item) => item.title === 'Aadhaar copy').done, true, 'already in the vault');
  assert.equal(items.find((item) => item.title === 'Income certificate').done, false);
  assert.equal(items.find((item) => item.kind === 'deadline').makeTask, false, 'actions cover the deadline');
});

const routine = [
  // Mon–Fri classes 09:00–16:00, commute to 17:00.
  ...[1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, start_time: '09:00', end_time: '16:00' },
    { weekday, start_time: '16:00', end_time: '17:00' },
  ]),
];

test('tasks are fitted into free time before the deadline, around classes', () => {
  const placements = scheduleItems(
    [
      { key: 'a', kind: 'action', title: 'Fill form', due_date: '2026-10-10', due_time: '17:00', priority: 'high', minutes: 45 },
      { key: 'b', kind: 'action', title: 'Print', due_date: '2026-10-10', due_time: null, priority: 'high', minutes: 30 },
    ],
    routine,
    '2026-09-24',
    { nowMinutes: 20 * 60 },
  );
  const [a, b] = placements;
  // Window opens 5 days before (Oct 5, a Monday) and closes a day before.
  assert.equal(a.scheduled_date, '2026-10-05');
  assert.equal(a.scheduled_time, '17:00', 'evening, after classes and the commute');
  assert.equal(b.scheduled_date, '2026-10-05');
  assert.equal(b.scheduled_time, '17:45', 'the second task does not overlap the first');
  assert.ok(placements.every((p) => !p.tight));
});

test('today only uses time that has not passed; overdue and impossible items are flagged', () => {
  const [soon] = scheduleItems(
    [{ key: 'x', kind: 'action', title: 'Submit', due_date: '2026-09-25', due_time: null, priority: 'critical', minutes: 60 }],
    routine,
    '2026-09-24',
    { nowMinutes: 18 * 60 },
  );
  assert.equal(soon.scheduled_date, '2026-09-24');
  assert.equal(soon.scheduled_time, '18:30', 'after now plus 30 minutes');

  const [late] = scheduleItems(
    [{ key: 'y', kind: 'action', title: 'Old', due_date: '2026-09-20', due_time: null, priority: 'high', minutes: 30 }],
    routine,
    '2026-09-24',
    { nowMinutes: 23 * 60 },
  );
  assert.equal(late.tight, true);
  assert.match(late.note, /deadline has passed/);
});

test('events keep their own date and time', () => {
  const [event] = scheduleItems(
    [{ key: 'e', kind: 'event', title: 'Orientation', due_date: '2026-10-02', due_time: '10:00', priority: 'medium', minutes: 60 }],
    routine,
    '2026-09-24',
  );
  assert.deepEqual([event.scheduled_date, event.scheduled_time], ['2026-10-02', '10:00']);
});

test('three deadlines in one week raise a clash warning', () => {
  const warnings = clashes([
    { date: '2026-10-05', title: 'Scholarship' },
    { date: '2026-10-07', title: 'Exam fee' },
    { date: '2026-10-09', title: 'Project review' },
    { date: '2026-11-20', title: 'Far away' },
  ]);
  assert.equal(warnings.length, 1);
  assert.deepEqual(warnings[0].titles, ['Scholarship', 'Exam fee', 'Project review']);
});

test('the reminder ladder fires on exact days only', () => {
  assert.equal(reminderStep('2026-10-01', '2026-09-24'), '7d');
  assert.equal(reminderStep('2026-09-27', '2026-09-24'), '3d');
  assert.equal(reminderStep('2026-09-25', '2026-09-24'), '1d');
  assert.equal(reminderStep('2026-09-24', '2026-09-24'), 'day');
  assert.equal(reminderStep('2026-09-23', '2026-09-24'), 'overdue');
  assert.equal(reminderStep('2026-09-30', '2026-09-24'), null);
});

test('the class-rep digest is WhatsApp-ready', () => {
  const text = digestText(cleanExtraction(extraction()));
  assert.match(text, /^📢 \*Post-matric scholarship renewal 2026-27\* \(Ref: SCH\/2026\/14\)/);
  assert.match(text, /• Last date to apply — Sat, 10 Oct, 17:00/);
  assert.match(text, /• Aadhaar copy × 2 \(attested\)/);
  assert.match(text, /• processing fee — ₹100/);
});

test('calendar export is valid iCalendar with escaping and reminders', () => {
  const ics = buildIcs(
    'Scholarship, renewal',
    [
      { id: 'a', title: 'Last date; apply', date: '2026-10-10', time: '17:00', details: 'Room 12, Block A' },
      { id: 'b', title: 'Orientation', date: '2026-10-02', time: null },
    ],
    new Date('2026-09-24T10:00:00Z'),
  );
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.match(ics, /X-WR-CALNAME:Scholarship\\, renewal/);
  assert.match(ics, /DTSTART:20261010T170000\r\nDTEND:20261010T173000/);
  assert.match(ics, /SUMMARY:Last date\\; apply/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261002\r\nDTEND;VALUE=DATE:20261003/);
  assert.equal((ics.match(/TRIGGER:-P1D/g) ?? []).length, 2);
});

test('a payment listed as both a fee and an action becomes one task; fines are not tasks', () => {
  const items = buildReviewItems(
    cleanExtraction(
      extraction({
        actions: [
          { title: 'Apply online', details: null, due_date: null, due_time: null, minutes: 30, ...cite },
          { title: 'Pay processing fee of Rs.100', details: null, due_date: null, due_time: null, minutes: 10, ...cite },
        ],
        fees: [
          { label: 'Processing fee', amount: 100, due_date: null, payment_mode: null, late_fine: null, ...cite },
          { label: 'Late fine', amount: 200, due_date: null, payment_mode: null, late_fine: 'Rs. 200 per day', ...cite },
        ],
      }),
    ),
    '2026-09-24',
    new Set(),
  );
  assert.deepEqual(
    items.filter((item) => item.makeTask).map((item) => item.title),
    ['Apply online', 'Pay Processing fee — ₹100'],
  );
  assert.equal(items.find((item) => item.title.startsWith('Late fine')).title, 'Late fine — ₹200 (only if late)');
});
