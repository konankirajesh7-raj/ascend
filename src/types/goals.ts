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
  created_at: string;
  updated_at: string;
}
