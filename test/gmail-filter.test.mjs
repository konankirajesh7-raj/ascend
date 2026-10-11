import assert from 'node:assert/strict';
import test from 'node:test';

import { isEligibleGmailMessage } from '@/lib/gmail/filter';

function mail(overrides = {}) {
  return {
    id: 'message-1',
    from: 'Registrar <office@college.example>',
    subject: 'Notice',
    snippet: 'Details inside',
    labelIds: [],
    internalDate: '1791590400000',
    ...overrides,
  };
}

test('accepts Primary mail by default and honors includePrimary=false', () => {
  assert.equal(isEligibleGmailMessage(mail({ labelIds: ['CATEGORY_PERSONAL'] })), true);
  assert.equal(
    isEligibleGmailMessage(mail({ from: 'person@gmail.com', labelIds: ['CATEGORY_PERSONAL'] }), {
      includePrimary: false,
    }),
    false,
  );
});

test('accepts institutional domains regardless of Gmail category', () => {
  for (const from of [
    'staff@college.ac.in',
    'staff@dept.college.ac.in',
    'Staff <staff@college.EDU.IN>',
    'staff@dept.college.edu.in',
  ]) {
    assert.equal(isEligibleGmailMessage(mail({ from, labelIds: ['CATEGORY_UPDATES'] })), true, from);
  }

  assert.equal(isEligibleGmailMessage(mail({ from: 'staff@ac.in' })), true);
  assert.equal(isEligibleGmailMessage(mail({ from: 'staff@edu.in' })), true);
});

test('accepts a selected college domain and its true subdomains, not lookalikes', () => {
  const filter = { collegeDomains: [' MyCollege.edu ', '@chosen.ac.in'] };
  assert.equal(isEligibleGmailMessage(mail({ from: 'notices@mycollege.edu' }), filter), true);
  assert.equal(isEligibleGmailMessage(mail({ from: 'notices@dept.mycollege.edu' }), filter), true);
  assert.equal(isEligibleGmailMessage(mail({ from: 'notices@notmycollege.edu' }), filter), false);
  assert.equal(isEligibleGmailMessage(mail({ from: 'notices@mycollege.edu.attacker.com' }), filter), false);
  assert.equal(isEligibleGmailMessage(mail({ from: 'notices@dept.chosen.ac.in' }), filter), true);
});

test('always excludes spam, trash, promotions, and social even when sender qualifies', () => {
  for (const label of ['SPAM', 'TRASH', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL']) {
    assert.equal(
      isEligibleGmailMessage(mail({ from: 'notice@college.ac.in', labelIds: [label, 'CATEGORY_PERSONAL'] })),
      false,
      label,
    );
  }
});

test('normalizes sender names, casing, whitespace, and terminal domain dots', () => {
  assert.equal(isEligibleGmailMessage(mail({ from: '  "Registrar Office" <Office@Dept.COLLEGE.AC.IN.>  ' })), true);
  assert.equal(isEligibleGmailMessage(mail({ from: ' OFFICE@college.edu.in ' })), true);
});

test('rejects empty, malformed, ambiguous, injected, and oversized sender headers', () => {
  for (const from of [
    '',
    'office@',
    '@college.ac.in',
    'Office office@college.ac.in',
    'office@@college.ac.in',
    'Office <office@outside.example> office@college.ac.in',
    'One <office@college.ac.in>, Two <person@gmail.com>',
    'One <<office@college.ac.in>>',
    'office@dept..college.ac.in',
    'office@college_ac_in',
    'office@college.ac.in\r\nFrom: attacker@gmail.com',
    `${'x'.repeat(2049)}@college.ac.in`,
  ]) {
    assert.equal(isEligibleGmailMessage(mail({ from })), false, JSON.stringify(from.slice(0, 80)));
  }
});

test('rejects missing or malformed labels instead of failing open', () => {
  assert.equal(isEligibleGmailMessage(mail({ labelIds: undefined })), false);
  assert.equal(isEligibleGmailMessage(mail({ labelIds: ['CATEGORY_PERSONAL', 7] })), false);
  assert.equal(isEligibleGmailMessage(mail({ labelIds: Array(101).fill('CATEGORY_PERSONAL') })), false);
});

test('ignores malformed custom domains and safely bounds the domain list', () => {
  assert.equal(
    isEligibleGmailMessage(mail({ from: 'notice@college.example' }), {
      collegeDomains: ['https://college.example', 'college.example/path', 'bad_domain.example'],
    }),
    false,
  );
  assert.equal(
    isEligibleGmailMessage(mail({ from: 'notice@later.example' }), {
      collegeDomains: [...Array(50).fill('other.example'), 'later.example'],
    }),
    false,
  );
});
