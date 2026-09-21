import { levels } from '@/styles/theme';

export function getLevelForPoints(totalPoints: number) {
  let currentLevel: (typeof levels)[number] = levels[0];
  for (const level of levels) {
    if (totalPoints >= level.cumulative) {
      currentLevel = level;
    } else {
      break;
    }
  }
  return currentLevel;
}

export function getProgressToNextLevel(totalPoints: number) {
  const currentLevel = getLevelForPoints(totalPoints);
  const currentIndex = levels.findIndex((l) => l.level === currentLevel.level);
  const nextLevel = levels[currentIndex + 1];

  if (!nextLevel) {
    return { current: totalPoints, needed: 0, percentage: 100 };
  }

  const pointsIntoCurrentLevel = totalPoints - currentLevel.cumulative;
  const pointsNeededForNextLevel = nextLevel.points;
  const percentage = Math.min(
    Math.round((pointsIntoCurrentLevel / pointsNeededForNextLevel) * 100),
    100
  );

  return {
    current: pointsIntoCurrentLevel,
    needed: pointsNeededForNextLevel,
    percentage,
  };
}

export { levels };
