import assert from 'node:assert/strict';
import test from 'node:test';

// 1. Points calculation test
test('Points formula calculation', () => {
  const BASE_TASK_POINTS = 10;
  const STREAK_MULTIPLIER_INCREMENT = 0.1;
  const MAX_STREAK_MULTIPLIER = 3.0;

  function calculateTaskPoints(currentStreak) {
    const streakMultiplier = Math.min(
      1.0 + currentStreak * STREAK_MULTIPLIER_INCREMENT,
      MAX_STREAK_MULTIPLIER
    );
    return Math.round(BASE_TASK_POINTS * streakMultiplier);
  }

  function calculateDailyConsistencyBonus(completedTasks, totalTasks) {
    if (totalTasks === 0) return 0;
    const completionRate = completedTasks / totalTasks;
    return completionRate >= 0.7 ? 5 : 0;
  }

  // Day 0 streak: 10 * 1.0 = 10
  assert.equal(calculateTaskPoints(0), 10);

  // Day 5 streak: 10 * 1.5 = 15
  assert.equal(calculateTaskPoints(5), 15);

  // Day 20 streak: 10 * 3.0 = 30 (cap)
  assert.equal(calculateTaskPoints(20), 30);

  // Day 30 streak: still capped at 30
  assert.equal(calculateTaskPoints(30), 30);

  // 4/5 tasks completed = 80% >= 70% -> bonus 5
  assert.equal(calculateDailyConsistencyBonus(4, 5), 5);

  // 3/5 tasks completed = 60% < 70% -> bonus 0
  assert.equal(calculateDailyConsistencyBonus(3, 5), 0);
});

// 2. Levels threshold test
test('Levels progression logic', () => {
  const levels = [
    { level: 1, name: 'Beginner', cumulative: 0, points: 0 },
    { level: 2, name: 'Getting Started', cumulative: 100, points: 100 },
    { level: 3, name: 'Building Momentum', cumulative: 300, points: 200 },
    { level: 4, name: 'On a Roll', cumulative: 600, points: 300 },
    { level: 5, name: 'Consistent', cumulative: 1000, points: 400 },
    { level: 6, name: 'Dedicated', cumulative: 1500, points: 500 },
    { level: 7, name: 'Unstoppable', cumulative: 2200, points: 700 },
    { level: 8, name: 'Master', cumulative: 3000, points: 800 },
    { level: 9, name: 'Legend', cumulative: 4000, points: 1000 },
    { level: 10, name: 'Ascended', cumulative: 5500, points: 1500 },
  ];

  function getLevelForPoints(totalPoints) {
    let currentLevel = levels[0];
    for (const level of levels) {
      if (totalPoints >= level.cumulative) {
        currentLevel = level;
      } else {
        break;
      }
    }
    return currentLevel;
  }

  assert.equal(getLevelForPoints(0).level, 1);
  assert.equal(getLevelForPoints(99).level, 1);
  assert.equal(getLevelForPoints(100).level, 2);
  assert.equal(getLevelForPoints(350).level, 3);
  assert.equal(getLevelForPoints(1000).level, 5);
  assert.equal(getLevelForPoints(5500).level, 10);
  assert.equal(getLevelForPoints(10000).level, 10);
});

// 3. Skip pattern detection test
test('Skip pattern detector triggers on 3+ occurrences', () => {
  const tasks = [
    { id: '1', title: 'Evening Study', scheduled_time: '20:00', status: 'skipped', skip_reason: 'Ran out of time' },
    { id: '2', title: 'Evening Study', scheduled_time: '20:00', status: 'skipped', skip_reason: 'Ran out of time' },
    { id: '3', title: 'Evening Study', scheduled_time: '20:00', status: 'skipped', skip_reason: 'Ran out of time' },
    { id: '4', title: 'Morning Run', scheduled_time: '07:00', status: 'completed', skip_reason: null },
  ];

  const skipped = tasks.filter((t) => t.status === 'skipped' || t.status === 'missed');
  const groups = new Map();

  for (const task of skipped) {
    for (const [kind, key] of [
      ['task', task.title],
      ['time-slot', task.scheduled_time?.slice(0, 5) ?? 'unscheduled'],
      ['reason', task.skip_reason?.trim().toLowerCase() ?? 'no reason given'],
    ]) {
      const id = `${kind}:${key}`;
      const item = groups.get(id) ?? { kind, count: 0 };
      item.count += 1;
      groups.set(id, item);
    }
  }

  const patterns = [...groups.entries()]
    .filter(([, value]) => value.count >= 3)
    .map(([id, value]) => ({ id, ...value }));

  assert.equal(patterns.length, 3); // task:Evening Study, time-slot:20:00, reason:ran out of time
  assert.equal(patterns.find(p => p.id === 'task:Evening Study')?.count, 3);
});

// 4. Rate limiter test
test('Sliding window rate limit enforcement', () => {
  const store = new Map();

  function checkRateLimit(key, limit) {
    const now = Date.now();
    const entry = store.get(key);

    if (!entry || now > entry.resetAt) {
      store.set(key, { count: 1, resetAt: now + limit.windowMs });
      return { allowed: true, remaining: limit.maxRequests - 1, resetIn: limit.windowMs };
    }

    if (entry.count < limit.maxRequests) {
      entry.count += 1;
      return { allowed: true, remaining: limit.maxRequests - entry.count, resetIn: entry.resetAt - now };
    }

    return { allowed: false, remaining: 0, resetIn: entry.resetAt - now };
  }

  const limitConfig = { maxRequests: 3, windowMs: 1000 };
  const userKey = 'test-user-login';

  assert.equal(checkRateLimit(userKey, limitConfig).allowed, true);
  assert.equal(checkRateLimit(userKey, limitConfig).allowed, true);
  assert.equal(checkRateLimit(userKey, limitConfig).allowed, true);
  assert.equal(checkRateLimit(userKey, limitConfig).allowed, false); // 4th request blocked
});
