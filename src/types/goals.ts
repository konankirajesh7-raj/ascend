export type GoalCategory =
  | 'fitness'
  | 'education'
  | 'career'
  | 'creative'
  | 'health'
  | 'finance'
  | 'social'
  | 'custom';

export type GoalStatus = 'active' | 'completed' | 'paused' | 'archived';

export interface Goal {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  category: GoalCategory;
  color: string;
  icon: string;
  target_date: string | null;
  status: GoalStatus;
  progress_pct: number;
  ai_generated_plan: Record<string, unknown> | null;
  /** Server-managed by the award_goal_completion trigger; never set by the client. */
  completion_bonus_awarded?: boolean;
  created_at: string;
  updated_at: string;
}
