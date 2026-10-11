import assert from 'node:assert/strict';
import test from 'node:test';

import {
  attendanceBySubject,
  classesForDate,
  dateWeekday,
  isInTerm,
} from '@/lib/attendance/logic';

const term = (term_start, term_end) => ({ term_start, term_end });

function block(id, label, weekday, options = {}) {
  return {
    id,
    label,
    weekday,
    kind: options.kind ?? 'class',
    start_time: options.start_time ?? '09:00:00',
    end_time: options.end_time ?? '10:00:00',
    location: options.location ?? null,
  };
}

function exception(id, exception_date, kind, options = {}) {
  return {
    id,
    exception_date,
    kind,
    routine_block_id: options.routine_block_id ?? null,
    label: options.label ?? null,
    start_time: options.start_time ?? null,
    end_time: options.end_time ?? null,
    location: options.location ?? null,
  };
}

function mark(routine_block_id, class_date, status, exception_id = null) {
  return { routine_block_id, exception_id, class_date, status };
}

function subjectAttendance(result, subject) {
  const match = result.find((item) => item.subject === subject);
  assert.ok(match, `expected attendance for ${subject}`);
  return match;
}

test('dateWeekday is UTC-stable and rejects malformed calendar dates', () => {
  const previousTz = process.env.TZ;
  process.env.TZ = 'Pacific/Kiritimati';
  try {
    assert.equal(dateWeekday('2026-09-14'), 1, '14 September 2026 is Monday');
    assert.equal(dateWeekday('2024-02-29'), 4, 'leap day is Thursday');
    assert.ok(Number.isNaN(dateWeekday('2026-02-29')));
    assert.ok(Number.isNaN(dateWeekday('not-a-date')));
  } finally {
    if (previousTz === undefined) delete process.env.TZ;
    else process.env.TZ = previousTz;
  }
});

test('term bounds are inclusive and malformed or reversed ranges do not include dates', () => {
  const semester = term('2026-09-14', '2026-09-20');
  assert.equal(isInTerm('2026-09-14', semester), true);
  assert.equal(isInTerm('2026-09-20', semester), true);
  assert.equal(isInTerm('2026-09-13', semester), false);
  assert.equal(isInTerm('2026-09-21', semester), false);
  assert.equal(isInTerm('2026-02-30', semester), false);
  assert.equal(isInTerm('2026-09-15', term('2026-09-20', '2026-09-14')), false);
});

test('classesForDate includes only class/lab blocks for the matching weekday and term dates', () => {
  const routine = [
    block('mon-class', 'Algorithms', 1),
    block('mon-lab', 'Networks Lab', 1, { kind: 'lab', start_time: '11:00', end_time: '12:00' }),
    block('tue-class', 'Databases', 2),
    block('mon-study', 'Study', 1, { kind: 'study' }),
  ];
  const semester = term('2026-09-14', '2026-09-20');

  assert.deepEqual(
    classesForDate('2026-09-14', routine, semester).map(({ id, kind }) => ({ id, kind })),
    [
      { id: 'mon-class', kind: 'class' },
      { id: 'mon-lab', kind: 'lab' },
    ],
  );
  assert.deepEqual(classesForDate('2026-09-15', routine, semester).map(({ id }) => id), ['tue-class']);
  assert.deepEqual(classesForDate('2026-09-13', routine, semester), []);
  assert.deepEqual(classesForDate('2026-09-21', routine, semester), []);
  assert.deepEqual(classesForDate('2026-02-30', routine), []);
});

test('holiday suppresses every class that day; cancellation removes only its routine block and extras are sorted', () => {
  const routine = [
    block('math', 'Mathematics', 1, { start_time: '09:00', end_time: '10:00' }),
    block('lab', 'Physics Lab', 1, { kind: 'lab', start_time: '11:00', end_time: '12:00' }),
  ];
  const dated = [
    exception('cancel-lab', '2026-09-14', 'cancelled', { routine_block_id: 'lab' }),
    exception('extra-class', '2026-09-14', 'extra_class', {
      label: 'Make-up class',
      start_time: '08:00',
      end_time: '08:45',
      location: 'Room 4',
    }),
    exception('bad-extra', '2026-09-14', 'extra_class', {
      label: 'Invalid time',
      start_time: '12:00',
      end_time: '11:00',
    }),
  ];

  assert.deepEqual(
    classesForDate('2026-09-14', routine, term('2026-09-14', '2026-09-20'), dated)
      .map(({ id, source, label, location }) => ({ id, source, label, location })),
    [
      { id: 'extra-class', source: 'exception', label: 'Make-up class', location: 'Room 4' },
      { id: 'math', source: 'routine', label: 'Mathematics', location: null },
    ],
  );

  const holiday = [...dated, exception('holiday', '2026-09-14', 'holiday')];
  assert.deepEqual(classesForDate('2026-09-14', routine, term('2026-09-14', '2026-09-20'), holiday), []);
});

test('unfinished classes today remain forecast sessions until the exact end-time cutoff', () => {
  const input = {
    today: '2026-09-14',
    nowMinutes: 599,
    threshold: 75,
    term: term('2026-09-07', '2026-09-28'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [],
  };

  const beforeEnd = subjectAttendance(attendanceBySubject(input), 'Mathematics');
  assert.deepEqual(
    {
      attended: beforeEnd.attended,
      held: beforeEnd.held,
      percent: beforeEnd.percent,
      futureSessions: beforeEnd.futureSessions,
      attendNext: beforeEnd.attendNext,
      canRecover: beforeEnd.canRecover,
    },
    { attended: 0, held: 1, percent: 0, futureSessions: 3, attendNext: 3, canRecover: true },
  );

  const atEnd = subjectAttendance(attendanceBySubject({ ...input, nowMinutes: 600 }), 'Mathematics');
  assert.deepEqual(
    {
      attended: atEnd.attended,
      held: atEnd.held,
      futureSessions: atEnd.futureSessions,
      attendNext: atEnd.attendNext,
      canRecover: atEnd.canRecover,
    },
    { attended: 0, held: 2, futureSessions: 2, attendNext: null, canRecover: false },
  );

  const markedDuringClass = subjectAttendance(
    attendanceBySubject({ ...input, nowMinutes: 500, marks: [mark('math', '2026-09-14', 'present')] }),
    'Mathematics',
  );
  assert.deepEqual(
    { attended: markedDuringClass.attended, held: markedDuringClass.held, futureSessions: markedDuringClass.futureSessions },
    { attended: 1, held: 2, futureSessions: 2 },
  );
});

test('attendance separates subjects and calculates exact attend-next and can-miss counts', () => {
  const routine = [
    block('math', 'Mathematics', 1),
    block('physics', 'Physics', 3, { start_time: '13:00', end_time: '14:00' }),
  ];
  const marks = [
    mark('math', '2026-09-07', 'present'),
    mark('math', '2026-09-14', 'present'),
    mark('math', '2026-09-21', 'absent'),
    mark('math', '2026-09-28', 'absent'),
    mark('physics', '2026-09-09', 'present'),
    mark('physics', '2026-09-16', 'present'),
    mark('physics', '2026-09-23', 'present'),
  ];
  const result = attendanceBySubject({
    today: '2026-09-28',
    nowMinutes: 14 * 60,
    threshold: 75,
    term: term('2026-09-07', '2026-10-26'),
    routine,
    exceptions: [],
    marks,
  });

  assert.deepEqual(result.map(({ subject }) => subject), ['Mathematics', 'Physics']);
  const math = subjectAttendance(result, 'Mathematics');
  assert.deepEqual(
    {
      attended: math.attended,
      held: math.held,
      percent: math.percent,
      futureSessions: math.futureSessions,
      canMissMore: math.canMissMore,
      attendNext: math.attendNext,
      canRecover: math.canRecover,
    },
    { attended: 2, held: 4, percent: 50, futureSessions: 4, canMissMore: null, attendNext: 4, canRecover: true },
  );

  const physics = subjectAttendance(result, 'Physics');
  assert.deepEqual(
    {
      attended: physics.attended,
      held: physics.held,
      percent: physics.percent,
      futureSessions: physics.futureSessions,
      canMissMore: physics.canMissMore,
    },
    { attended: 3, held: 3, percent: 100, futureSessions: 4, canMissMore: 1 },
  );
});

test('can-miss uses the minimum whole attendance count required by the threshold', () => {
  const result = attendanceBySubject({
    today: '2026-09-28',
    nowMinutes: 600,
    threshold: 75,
    term: term('2026-09-07', '2026-10-26'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [
      mark('math', '2026-09-07', 'present'),
      mark('math', '2026-09-14', 'present'),
      mark('math', '2026-09-21', 'present'),
      mark('math', '2026-09-28', 'present'),
    ],
  });
  const math = subjectAttendance(result, 'Mathematics');

  assert.deepEqual(
    { attended: math.attended, held: math.held, futureSessions: math.futureSessions, canMissMore: math.canMissMore },
    { attended: 4, held: 4, futureSessions: 4, canMissMore: 2 },
  );
});

test('threshold comparisons use the exact rate, and recovery is bounded by remaining sessions', () => {
  const fractional = attendanceBySubject({
    today: '2026-09-21',
    nowMinutes: 600,
    threshold: 66.8,
    term: term('2026-09-07', '2026-09-28'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [
      mark('math', '2026-09-07', 'present'),
      mark('math', '2026-09-14', 'present'),
      mark('math', '2026-09-21', 'absent'),
    ],
  });
  const math = subjectAttendance(fractional, 'Mathematics');
  assert.equal(math.percent, 67, 'the displayed percent is rounded');
  assert.equal(math.canMissMore, null, 'the actual 66.7% rate is below the 66.8% threshold');
  assert.equal(math.attendNext, 1);
  assert.equal(math.canRecover, true);

  const unreachable = attendanceBySubject({
    today: '2026-09-14',
    nowMinutes: 600,
    threshold: 75,
    term: term('2026-09-07', '2026-09-21'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [mark('math', '2026-09-07', 'absent'), mark('math', '2026-09-14', 'absent')],
  });
  const unreachableMath = subjectAttendance(unreachable, 'Mathematics');
  assert.equal(unreachableMath.futureSessions, 1);
  assert.equal(unreachableMath.attendNext, null);
  assert.equal(unreachableMath.canRecover, false);
});

test('cancelled marks do not enter held counts, and attendance IDs are source-specific', () => {
  const result = attendanceBySubject({
    today: '2026-09-14',
    nowMinutes: 720,
    threshold: 75,
    term: term('2026-09-14', '2026-09-14'),
    routine: [block('same-id', 'Mathematics', 1)],
    exceptions: [exception('same-id', '2026-09-14', 'extra_class', {
      label: 'Mathematics',
      start_time: '11:00',
      end_time: '12:00',
    })],
    marks: [mark('same-id', '2026-09-14', 'present')],
  });
  const math = subjectAttendance(result, 'Mathematics');
  assert.deepEqual(
    { attended: math.attended, held: math.held, percent: math.percent },
    { attended: 1, held: 2, percent: 50 },
    'a routine mark must not be applied to an exception with a colliding ID',
  );

  const cancelled = attendanceBySubject({
    today: '2026-09-14',
    nowMinutes: 600,
    threshold: 75,
    term: term('2026-09-14', '2026-09-14'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [mark('math', '2026-09-14', 'cancelled')],
  });
  assert.deepEqual(
    { attended: subjectAttendance(cancelled, 'Mathematics').attended, held: subjectAttendance(cancelled, 'Mathematics').held },
    { attended: 0, held: 0 },
  );
});

test('attendance forecast respects holiday, cancelled-class, and extra-class exceptions', () => {
  const result = attendanceBySubject({
    today: '2026-09-14',
    nowMinutes: 600,
    threshold: 75,
    term: term('2026-09-07', '2026-09-28'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [
      exception('holiday', '2026-09-21', 'holiday'),
      exception('cancel', '2026-09-28', 'cancelled', { routine_block_id: 'math' }),
      exception('makeup', '2026-09-23', 'extra_class', {
        label: 'Make-up',
        start_time: '11:00',
        end_time: '12:00',
      }),
    ],
    marks: [mark('math', '2026-09-07', 'present'), mark('math', '2026-09-14', 'present')],
  });

  assert.deepEqual(result.map(({ subject, held, futureSessions }) => ({ subject, held, futureSessions })), [
    { subject: 'Make-up', held: 0, futureSessions: 1 },
    { subject: 'Mathematics', held: 2, futureSessions: 0 },
  ]);
});

test('invalid term, clock, or threshold inputs fail closed', () => {
  const valid = {
    today: '2026-09-14',
    nowMinutes: 600,
    threshold: 75,
    term: term('2026-09-07', '2026-09-28'),
    routine: [block('math', 'Mathematics', 1)],
    exceptions: [],
    marks: [],
  };
  assert.deepEqual(attendanceBySubject({ ...valid, today: '2026-02-30' }), []);
  assert.deepEqual(attendanceBySubject({ ...valid, nowMinutes: Number.NaN }), []);
  assert.deepEqual(attendanceBySubject({ ...valid, threshold: 0 }), []);
  assert.deepEqual(attendanceBySubject({ ...valid, threshold: 101 }), []);
  assert.deepEqual(attendanceBySubject({ ...valid, term: term('2026-09-28', '2026-09-07') }), []);
  assert.deepEqual(attendanceBySubject({ ...valid, term: term(null, '2026-09-28') }), []);
});
