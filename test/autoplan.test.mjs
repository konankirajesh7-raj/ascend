import assert from 'node:assert/strict';
import test from 'node:test';

import { CONFIDENCE, MAX_AUTO_TASKS, decideAutoPlan } from '@/lib/autoplan/decide';
import { buildCommitPayload } from '@/lib/autoplan/payload';
import {
  DEFAULT_AUTOMATION,
  MAX_TRUSTED,
  isTrustedContact,
  isTrustedSender,
  normaliseContact,
  normaliseSender,
  parseAutomation,
} from '@/lib/autoplan/settings';
import { appliesToMe, buildReviewItems, eligibilityVerdict, scheduleItems } from '@/lib/circulars/logic';

const TODAY = '2026-10-05'; // a Monday
const cite = { page: 1, quote: 'as printed', confidence: 0.92 };

function extraction(overrides = {}) {
  return {
    is_notice: true,
    title: 'Post-matric scholarship renewal 2026-27',
    issued_on: '2026-10-01',
    reference_no: 'SCH/2026/14',
    department: 'Scholarship Cell',
    contact: null,
    summary: 'Renew your scholarship online and submit the printout.',
    summary_te: null,
    priority: 'high',
    audience: { everyone: true, programs: [], branches: [], years: [], semesters: [], sections: [], notes: null },
    eligibility: { criteria: [], min_cgpa: null, max_family_income: null, hostel_only: false, day_scholars_only: false },
    deadlines: [{ label: 'Last date to apply', date: '2026-10-12', time: '17:00', ...cite }],
    actions: [
      { title: 'Fill the online renewal form', details: null, due_date: '2026-10-12', due_time: null, minutes: 45, ...cite },
      { title: 'Submit the printout at the cell', details: null, due_date: '2026-10-14', due_time: null, minutes: 30, ...cite },
    ],
    documents: [{ name: 'Income certificate', kind: 'income_certificate', copies: 1, attested: false, ...cite }],
    fees: [],
    events: [],
    revises: null,
    ...overrides,
  };
}

// Classes 09:00–16:00 on weekdays; evenings are free.
const routine = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start_time: '09:00', end_time: '16:00', kind: 'class', label: 'Classes' }));

/** The planner's inputs for a notice, built the way src/lib/autoplan/run.ts builds them. */
function review(notice, overrides = {}) {
  const items = buildReviewItems(notice, TODAY, new Set());
  const placements = scheduleItems(items.filter((item) => item.makeTask), routine, TODAY, { nowMinutes: 8 * 60, busy: [] });
  return {
    settings: DEFAULT_AUTOMATION,
    trusted: true,
    revisesEarlier: false,
    applies: appliesToMe(notice.audience, null).verdict,
    eligibility: eligibilityVerdict(notice.eligibility, null).verdict,
    items,
    placements,
    today: TODAY,
    addedToday: 0,
    ...overrides,
  };
}

test('a clear notice from a trusted source is added on its own', () => {
  assert.deepEqual(decideAutoPlan(review(extraction())), { action: 'add' });
});

// Each row breaks exactly one thing about that clear notice.
const WAITS = [
  ['off', 'automatic adding is switched off', {}, { settings: { ...DEFAULT_AUTOMATION, autoAdd: false } }],
  ['untrusted', 'the sender is not one the student chose', {}, { trusted: false }],
  ['corrigendum', 'it revises an earlier notice', {}, { revisesEarlier: true }],
  ['not_for_you', 'it is for another branch', {}, { applies: 'no' }],
  ['unclear_audience', 'who it is for cannot be checked', {}, { applies: 'unclear' }],
  ['not_eligible', 'the student does not meet a condition', {}, { eligibility: 'not_eligible' }],
  ['nothing_to_do', 'it only informs', { deadlines: [], actions: [], fees: [], events: [] }, {}],
  [
    'no_date',
    'no step has a date',
    { deadlines: [], actions: [{ title: 'Collect your ID card', details: null, due_date: null, due_time: null, minutes: 20, ...cite }] },
    {},
  ],
  [
    'unsure',
    'one step was hard to read',
    { actions: [{ title: 'Fill the online renewal form', details: null, due_date: '2026-10-12', due_time: null, minutes: 45, ...cite, confidence: 0.55 }] },
    {},
  ],
  ['overdue', 'a deadline has passed', { deadlines: [{ label: 'Last date', date: '2026-10-01', time: null, ...cite }], actions: [] }, {}],
  ['daily_cap', 'the day\'s limit is used up', {}, { addedToday: DEFAULT_AUTOMATION.dailyCap }],
];

for (const [code, why, change, inputs] of WAITS) {
  test(`waits for review when ${why}`, () => {
    const decision = decideAutoPlan(review(extraction(change), inputs));
    assert.equal(decision.action, 'review');
    assert.equal(decision.code, code);
    assert.ok(decision.reason.length > 10 && decision.reason.length <= 300, 'a reason the Inbox can show');
  });
}

test('waits when there is no free time before the deadline', () => {
  const notice = extraction({
    deadlines: [],
    actions: [{ title: 'Submit the form today', details: null, due_date: TODAY, due_time: '10:00', minutes: 240, ...cite }],
  });
  const inputs = review(notice);
  assert.ok(inputs.placements.some((placement) => placement.tight), 'the scheduler found no slot');
  assert.equal(decideAutoPlan(inputs).code, 'no_time');
});

test('waits when the notice has more steps than a glance can check', () => {
  const actions = Array.from({ length: MAX_AUTO_TASKS + 1 }, (_, index) => ({
    title: `Step ${index + 1}`,
    details: null,
    due_date: '2026-10-30',
    due_time: null,
    minutes: 15,
    ...cite,
  }));
  assert.equal(decideAutoPlan(review(extraction({ deadlines: [], actions }))).code, 'too_long');
});

test('strict asks for more certainty and settled eligibility', () => {
  const strict = { ...DEFAULT_AUTOMATION, strictness: 'strict' };
  const fairlySure = extraction({
    actions: [{ title: 'Fill the online renewal form', details: null, due_date: '2026-10-12', due_time: null, minutes: 45, ...cite, confidence: 0.85 }],
    deadlines: [{ label: 'Last date to apply', date: '2026-10-12', time: '17:00', ...cite, confidence: 0.85 }],
    documents: [],
  });
  assert.ok(0.85 >= CONFIDENCE.balanced && 0.85 < CONFIDENCE.strict);
  assert.equal(decideAutoPlan(review(fairlySure)).action, 'add', 'balanced accepts 0.85');
  assert.equal(decideAutoPlan(review(fairlySure, { settings: strict })).code, 'unsure', 'strict does not');

  const income = extraction({ eligibility: { criteria: [], min_cgpa: null, max_family_income: 200000, hostel_only: false, day_scholars_only: false } });
  assert.equal(decideAutoPlan(review(income)).action, 'add', 'balanced adds it; the checklist says to check the income limit');
  assert.equal(decideAutoPlan(review(income, { settings: strict })).code, 'check_eligibility');
});

test('a missing confidence counts as unsure, never as certain', () => {
  const notice = extraction();
  const inputs = review(notice);
  inputs.items = inputs.items.map((item) => (item.makeTask ? { ...item, confidence: Number.NaN } : item));
  assert.equal(decideAutoPlan(inputs).code, 'unsure');
});

test('the payload is what the review screen would save', () => {
  const notice = extraction({ fees: [{ label: 'Late fine after the last date', amount: 50, due_date: null, payment_mode: null, late_fine: null, ...cite }] });
  const items = buildReviewItems(notice, TODAY, new Set(['income_certificate']));
  const placements = scheduleItems(items.filter((item) => item.makeTask), routine, TODAY, { nowMinutes: 8 * 60, busy: [] });
  const payload = buildCommitPayload(items, placements);

  const tasks = payload.filter((row) => row.task);
  assert.equal(tasks.length, items.filter((item) => item.makeTask).length, 'every schedulable step has a task');
  for (const row of tasks) {
    assert.match(row.task.scheduled_date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(row.task.scheduled_date >= TODAY);
    assert.ok(row.task.duration_minutes > 0);
    assert.equal(row.task.title, row.title);
  }
  assert.ok(!payload.some((row) => row.kind === 'fee' && !row.task), 'a fine is a warning, not a checklist line');
  const paper = payload.find((row) => row.kind === 'document');
  assert.equal(paper.done, true, 'a paper already in the vault starts ticked');
  assert.equal(paper.task, undefined);
  assert.deepEqual(Object.keys(payload[0]).sort(), [
    'amount', 'confidence', 'details', 'document_kind', 'done', 'due_date', 'due_time', 'kind', 'priority', 'source_page', 'source_quote', 'task', 'title',
  ]);
});

test('the payload honours what the student unticked or moved', () => {
  const items = buildReviewItems(extraction(), TODAY, new Set());
  const placements = scheduleItems(items.filter((item) => item.makeTask), routine, TODAY, { nowMinutes: 8 * 60, busy: [] });
  const [first, second] = items.filter((item) => item.makeTask);
  const payload = buildCommitPayload(items, new Map(placements.map((placement) => [placement.key, placement])), {
    included: { [first.key]: false },
    overrides: { [second.key]: { date: '2026-10-09', time: null } },
  });
  assert.ok(!payload.some((row) => row.title === first.title), 'an unticked step is left out');
  const moved = payload.find((row) => row.title === second.title);
  assert.equal(moved.task.scheduled_date, '2026-10-09');
  assert.equal(moved.task.scheduled_time, null, '"no set time" is kept, not replaced by the planner\'s time');
});

test('automation settings tolerate anything stored in the column', () => {
  assert.deepEqual(parseAutomation(null), DEFAULT_AUTOMATION);
  assert.deepEqual(parseAutomation('nonsense'), DEFAULT_AUTOMATION);
  assert.deepEqual(parseAutomation([]), DEFAULT_AUTOMATION);
  const parsed = parseAutomation({
    autoAdd: false,
    strictness: 'paranoid',
    dailyCap: 9999,
    trustedSenders: ['Exam Cell <Exam@College.AC.in>', 'college.ac.in', 'not an address', 42, 'exam@college.ac.in'],
    trustedContacts: ['+91 98765 43210', '12', '919876543210'],
  });
  assert.equal(parsed.autoAdd, false);
  assert.equal(parsed.strictness, 'balanced', 'an unknown strictness falls back');
  assert.equal(parsed.dailyCap, 30, 'the cap is bounded');
  assert.deepEqual(parsed.trustedSenders, ['exam@college.ac.in', '@college.ac.in'], 'normalised and de-duplicated');
  assert.deepEqual(parsed.trustedContacts, ['919876543210']);
  assert.equal(parseAutomation({ dailyCap: -3 }).dailyCap, 1);
  assert.equal(parseAutomation({ trustedSenders: Array.from({ length: 80 }, (_, i) => `a${i}@x.in`) }).trustedSenders.length, MAX_TRUSTED);
});

test('a trusted sender is an exact address or a listed domain', () => {
  const settings = { trustedSenders: ['@college.ac.in', 'placements@gmail.com'] };
  assert.ok(isTrustedSender('Exam Cell <exam@college.ac.in>', settings));
  assert.ok(isTrustedSender('dean@exam.college.ac.in', settings), 'a sub-domain of a listed domain');
  assert.ok(isTrustedSender('PLACEMENTS@gmail.com', settings));
  assert.ok(!isTrustedSender('someone@gmail.com', settings), 'listing one gmail address does not trust gmail');
  assert.ok(!isTrustedSender('exam@college.ac.in.evil.example', settings), 'a look-alike domain is not the domain');
  assert.ok(!isTrustedSender('exam@notcollege.ac.in', settings));
  assert.ok(!isTrustedSender('', settings));
  assert.equal(normaliseSender('mailto:Dean@College.ac.in '), 'dean@college.ac.in');
  assert.equal(normaliseSender('*.college.ac.in'), '@college.ac.in');
  assert.equal(normaliseSender('college'), null);
});

test('a trusted WhatsApp contact is matched on digits only', () => {
  const settings = { trustedContacts: ['919876543210'] };
  assert.ok(isTrustedContact('+91 98765-43210', settings));
  assert.ok(!isTrustedContact('9876543210', settings), 'without the country code it is a different number');
  assert.equal(normaliseContact('abc'), null);
});

test('the automatic-read allowance runs out, and never goes negative', async () => {
  const { AUTO_AI_CEILING, autoBudget } = await import('@/lib/ai/budget');
  assert.deepEqual(autoBudget(0), { attempts: 0, left: AUTO_AI_CEILING, allowed: true });
  assert.equal(autoBudget(AUTO_AI_CEILING - 1).allowed, true);
  assert.deepEqual(autoBudget(AUTO_AI_CEILING), { attempts: AUTO_AI_CEILING, left: 0, allowed: false });
  assert.equal(autoBudget(AUTO_AI_CEILING + 50).left, 0);
  assert.equal(autoBudget(Number.NaN).allowed, true, 'an unreadable count does not block reading');
  assert.equal(autoBudget(3, 3).allowed, false, 'a custom ceiling is honoured');
});
