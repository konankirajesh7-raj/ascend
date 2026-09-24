import assert from 'node:assert/strict';
import test from 'node:test';

import { splitNotices } from '@/lib/ai/circular';

const long = (label) => `${label}: ${'details of the notice '.repeat(8)}`;

test('one notice with no markers stays one notice', () => {
  assert.deepEqual(splitNotices(long('Scholarship')), [long('Scholarship').trim()]);
});

test('a notice board photo splits into its notices', () => {
  const text = `=== NOTICE ===\n${long('Exam fee')}\n=== NOTICE ===\n${long('Sports day')}`;
  const parts = splitNotices(text);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].startsWith('Exam fee'));
  assert.ok(parts[1].startsWith('Sports day'));
});

test('a stray short fragment stays with the notice before it', () => {
  const parts = splitNotices(`=== NOTICE ===\n${long('Exam fee')}\n=== NOTICE ===\nHOD, ECE`);
  assert.equal(parts.length, 1);
  assert.ok(parts[0].endsWith('HOD, ECE'));
});

test('at most six notices are taken from one photo', () => {
  const text = Array.from({ length: 9 }, (_, i) => `=== NOTICE ===\n${long(`Notice ${i}`)}`).join('\n');
  assert.equal(splitNotices(text).length, 6);
});

test('a short heading before the first notice joins that notice', () => {
  const parts = splitNotices(`Notice board, Block A\n=== NOTICE ===\n${long('Exam fee')}\n=== NOTICE ===\n${long('Sports day')}`);
  assert.equal(parts.length, 2);
  assert.ok(parts[0].startsWith('Notice board, Block A\nExam fee'));
});
