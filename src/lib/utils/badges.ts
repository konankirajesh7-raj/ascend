// Badge evaluation logic for ASCEND

export interface BadgeDefinition {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: 'streak' | 'completion' | 'consistency' | 'milestone' | 'comeback' | 'special';
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  points_value: number;
  requirement: Record<string, unknown>;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  { id: 'first-step', name: 'First Step', description: 'Complete your first task', icon: '👣', category: 'milestone', rarity: 'common', points_value: 10, requirement: { type: 'tasks_completed', value: 1 } },
  { id: 'first-flame', name: 'First Flame', description: '3-day streak', icon: '🔥', category: 'streak', rarity: 'common', points_value: 25, requirement: { type: 'streak', value: 3 } },
  { id: 'goal-setter', name: 'Goal Setter', description: 'Create your first goal', icon: '🎯', category: 'milestone', rarity: 'common', points_value: 10, requirement: { type: 'goals_created', value: 1 } },
  { id: 'week-warrior', name: 'Week Warrior', description: '7-day streak', icon: '⚡', category: 'streak', rarity: 'rare', points_value: 50, requirement: { type: 'streak', value: 7 } },
  { id: 'perfect-day', name: 'Perfect Day', description: '100% of tasks in a day', icon: '⭐', category: 'consistency', rarity: 'common', points_value: 30, requirement: { type: 'perfect_day', value: 1 } },
  { id: 'perfect-week', name: 'Perfect Week', description: '100% of tasks for a full week', icon: '🌟', category: 'consistency', rarity: 'epic', points_value: 100, requirement: { type: 'perfect_week', value: 1 } },
  { id: 'goal-getter', name: 'Goal Getter', description: 'Complete your first goal', icon: '🏆', category: 'completion', rarity: 'rare', points_value: 75, requirement: { type: 'goals_completed', value: 1 } },
  { id: 'comeback-kid', name: 'Comeback Kid', description: 'Resume after 3+ day break', icon: '💪', category: 'comeback', rarity: 'rare', points_value: 50, requirement: { type: 'comeback', value: 3 } },
  { id: 'fortnight-fire', name: 'Fortnight Fire', description: '14-day streak', icon: '🔥🔥', category: 'streak', rarity: 'epic', points_value: 100, requirement: { type: 'streak', value: 14 } },
  { id: 'month-master', name: 'Month Master', description: '30-day streak', icon: '👑', category: 'streak', rarity: 'legendary', points_value: 200, requirement: { type: 'streak', value: 30 } },
  { id: 'five-goal-club', name: 'Five-Goal Club', description: '5 goals completed', icon: '🖐️', category: 'milestone', rarity: 'epic', points_value: 150, requirement: { type: 'goals_completed', value: 5 } },
  { id: 'night-owl', name: 'Night Owl', description: 'Complete a task after 10 PM', icon: '🦉', category: 'special', rarity: 'common', points_value: 15, requirement: { type: 'time_of_day', value: 'after_22' } },
  { id: 'early-bird', name: 'Early Bird', description: 'Complete a task before 7 AM', icon: '🐦', category: 'special', rarity: 'common', points_value: 15, requirement: { type: 'time_of_day', value: 'before_7' } },
  { id: 'consistency-king', name: 'Consistency King', description: '70%+ completion rate for 4 weeks straight', icon: '📈', category: 'consistency', rarity: 'legendary', points_value: 250, requirement: { type: 'weekly_consistency', value: 4 } },
  { id: 'the-ascended', name: 'The Ascended', description: 'Reach Level 10', icon: '✨', category: 'milestone', rarity: 'legendary', points_value: 500, requirement: { type: 'level', value: 10 } },
];

export function getBadgesByCategory(category: BadgeDefinition['category']) {
  return BADGE_DEFINITIONS.filter((b) => b.category === category);
}

export function getBadgesByRarity(rarity: BadgeDefinition['rarity']) {
  return BADGE_DEFINITIONS.filter((b) => b.rarity === rarity);
}
