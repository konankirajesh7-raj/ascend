// Points calculation system for ASCEND

const BASE_TASK_POINTS = 10;
const STREAK_MULTIPLIER_INCREMENT = 0.1;
const MAX_STREAK_MULTIPLIER = 3.0;
const DAILY_CONSISTENCY_BONUS = 5;
const DAILY_CONSISTENCY_THRESHOLD = 0.7; // 70%
const GOAL_COMPLETION_BONUS = 100;

export function calculateTaskPoints(currentStreak: number): number {
  const streakMultiplier = Math.min(
    1.0 + currentStreak * STREAK_MULTIPLIER_INCREMENT,
    MAX_STREAK_MULTIPLIER
  );
  return Math.round(BASE_TASK_POINTS * streakMultiplier);
}

export function calculateDailyConsistencyBonus(
  completedTasks: number,
  totalTasks: number
): number {
  if (totalTasks === 0) return 0;
  const completionRate = completedTasks / totalTasks;
  return completionRate >= DAILY_CONSISTENCY_THRESHOLD ? DAILY_CONSISTENCY_BONUS : 0;
}

export function getGoalCompletionBonus(): number {
  return GOAL_COMPLETION_BONUS;
}

export { BASE_TASK_POINTS, MAX_STREAK_MULTIPLIER, DAILY_CONSISTENCY_BONUS };
