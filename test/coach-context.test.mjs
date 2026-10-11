import assert from 'node:assert/strict';
import test from 'node:test';

import { buildCoachPrompt, buildCoachSystem } from '@/lib/ai/coach';

const context = {
  goals: [],
  tasks: [],
  nowNext: 'Now: DBMS 09:00–10:00. Next: open until 11:30 (Review notes).',
  attendance: ['DBMS: 80% (8/10); can miss 1 more and stay at or above 75%.'],
};

test('chat coach receives shared now/next and attendance context', () => {
  const prompt = buildCoachSystem(context);

  assert.match(prompt, /Right now and next: Now: DBMS 09:00–10:00/);
  assert.match(prompt, /Attendance this term/);
  assert.match(prompt, /DBMS: 80% \(8\/10\); can miss 1 more/);
});

test('one-shot coach receives the same timetable and attendance context', () => {
  const prompt = buildCoachPrompt('Should I skip tomorrow?', context);

  assert.match(prompt, /Right now and next: Now: DBMS 09:00–10:00/);
  assert.match(prompt, /Attendance this term/);
  assert.match(prompt, /DBMS: 80% \(8\/10\); can miss 1 more/);
});
