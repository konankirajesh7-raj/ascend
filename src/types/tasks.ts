export type TaskStatus = 'pending' | 'completed' | 'skipped' | 'missed';

export type TaskRecurrence = 'daily' | 'weekdays' | 'weekly' | 'custom' | 'once';

export interface Task {
  id: string;
  user_id: string;
  goal_id: string;
  title: string;
  description: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number;
  recurrence: TaskRecurrence;
  recurrence_config: Record<string, unknown> | null;
  status: TaskStatus;
  skip_reason: string | null;
  completed_at: string | null;
  points_earned: number;
  created_at: string;
  updated_at: string;
}
