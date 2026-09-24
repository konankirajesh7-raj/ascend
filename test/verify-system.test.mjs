import assert from 'node:assert/strict';
import test from 'node:test';

// These import the SHIPPED modules, not local copies of them. An earlier
// version of this file re-declared the formulas inline, so it stayed green
// while the real points/level code drifted away from the build plan.
import {
  calculateTaskPoints,
  calculateDailyConsistencyBonus,
  getGoalCompletionBonus,
} from '@/lib/utils/points';
import { getLevelForPoints, getProgressToNextLevel, levels } from '@/lib/utils/levels';
import { BADGE_DEFINITIONS } from '@/lib/utils/badges';

// Plan section 9.1 — Points Formula
test('points: base 10 with a streak multiplier capped at 3.0x', () => {
  assert.equal(calculateTaskPoints(0), 10, 'no streak is the 10-point base');
  // The plan's own worked example: day 5 of a streak earns 15.
  assert.equal(calculateTaskPoints(5), 15);
  assert.equal(calculateTaskPoints(20), 30, 'cap is reached at a 20-day streak');
  assert.equal(calculateTaskPoints(30), 30, 'cap holds beyond 20 days');
  assert.equal(calculateTaskPoints(100), 30);
});

test('points: +5 daily consistency bonus at the 70% threshold', () => {
  assert.equal(calculateDailyConsistencyBonus(4, 5), 5, '80% clears the threshold');
  assert.equal(calculateDailyConsistencyBonus(7, 10), 5, '70% exactly clears it');
  assert.equal(calculateDailyConsistencyBonus(3, 5), 0, '60% does not');
  assert.equal(calculateDailyConsistencyBonus(0, 0), 0, 'a day with no tasks earns nothing');
});

test('points: goal completion is worth 100', () => {
  assert.equal(getGoalCompletionBonus(), 100);
});

// Plan section 9.2 — Level Thresholds
test('levels: the ten cumulative thresholds match the plan', () => {
  assert.deepEqual(
    levels.map((level) => level.cumulative),
    [0, 100, 300, 600, 1000, 1500, 2200, 3000, 4000, 5500],
  );
  assert.deepEqual(
    levels.map((level) => level.name),
    [
      'Beginner',
      'Getting Started',
      'Building Momentum',
      'On a Roll',
      'Consistent',
      'Dedicated',
      'Unstoppable',
      'Master',
      'Legend',
      'Ascended ✨',
    ],
  );
});

test('levels: points map to the right level at and around each boundary', () => {
  assert.equal(getLevelForPoints(0).level, 1);
  assert.equal(getLevelForPoints(99).level, 1);
  assert.equal(getLevelForPoints(100).level, 2, 'the boundary itself levels up');
  assert.equal(getLevelForPoints(299).level, 2);
  assert.equal(getLevelForPoints(300).level, 3);
  assert.equal(getLevelForPoints(5499).level, 9);
  assert.equal(getLevelForPoints(5500).level, 10);
  assert.equal(getLevelForPoints(999999).level, 10, 'level 10 is the ceiling');
});

test('levels: progress toward the next level stays within 0-100', () => {
  for (const points of [0, 50, 100, 299, 300, 1000, 2199, 4000, 5500, 10000]) {
    const progress = getProgressToNextLevel(points);
    assert.ok(
      progress.percentage >= 0 && progress.percentage <= 100,
      `percentage out of range at ${points} points: ${progress.percentage}`,
    );
  }
  assert.equal(getProgressToNextLevel(100).percentage, 0, 'a fresh level starts at 0%');
  assert.equal(getProgressToNextLevel(5500).percentage, 100, 'max level reads as complete');
});

// Plan section 9.3 — Badge Definitions
test('badges: the fifteen the plan defines, plus the three for college notices', () => {
  assert.equal(BADGE_DEFINITIONS.length, 18);
  assert.deepEqual(
    BADGE_DEFINITIONS.map((badge) => badge.name),
    [
      'First Step',
      'First Flame',
      'Goal Setter',
      'Week Warrior',
      'Perfect Day',
      'Perfect Week',
      'Goal Getter',
      'Comeback Kid',
      'Fortnight Fire',
      'Month Master',
      'Five-Goal Club',
      'Night Owl',
      'Early Bird',
      'Consistency King',
      'The Ascended',
      // Phase 3 (migration 014).
      'Deadline Slayer',
      'Early Filer',
      'Paperwork Pro',
    ],
  );
});

test('badges: ids are unique and usable as the database slug', () => {
  const ids = BADGE_DEFINITIONS.map((badge) => badge.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate badge id');
  for (const id of ids) {
    assert.match(id, /^[a-z0-9-]+$/, `badge id "${id}" is not a slug`);
  }
});

test('badges: every requirement uses the canonical {type, value} shape', () => {
  // The SQL seed and the TypeScript catalogue disagreed on this shape, which
  // silently made every badge check read undefined.
  for (const badge of BADGE_DEFINITIONS) {
    assert.ok(badge.requirement, `${badge.name} has no requirement`);
    assert.equal(typeof badge.requirement.type, 'string', `${badge.name} requirement.type`);
    assert.ok('value' in badge.requirement, `${badge.name} is missing requirement.value`);
  }
});

test('badges: rarity is lowercase, matching the database CHECK constraint', () => {
  const allowed = new Set(['common', 'rare', 'epic', 'legendary']);
  for (const badge of BADGE_DEFINITIONS) {
    assert.ok(allowed.has(badge.rarity), `${badge.name} has rarity "${badge.rarity}"`);
  }
});

test('badges: point values match the plan table', () => {
  const expected = {
    'first-step': 10,
    'first-flame': 25,
    'goal-setter': 10,
    'week-warrior': 50,
    'perfect-day': 30,
    'perfect-week': 100,
    'goal-getter': 75,
    'comeback-kid': 50,
    'fortnight-fire': 100,
    'month-master': 200,
    'five-goal-club': 150,
    'night-owl': 15,
    'early-bird': 15,
    'consistency-king': 250,
    'the-ascended': 500,
    'deadline-slayer': 75,
    'early-filer': 40,
    'paperwork-pro': 50,
  };
  for (const badge of BADGE_DEFINITIONS) {
    assert.equal(badge.points_value, expected[badge.id], `${badge.name} points_value`);
  }
});
