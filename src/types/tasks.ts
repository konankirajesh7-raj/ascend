export type TaskStatus = 'pending' | 'completed' | 'skipped' | 'missed';

export type TaskRecurrence = 'daily' | 'weekdays' | 'weekly' | 'custom' | 'once';

/** How the task came to exist. `circular` covers every notice, whatever brought the notice in. */
export type TaskSource = 'manual' | 'ai_plan' | 'coach' | 'circular' | 'capture' | 'gmail' | 'whatsapp';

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
  /** Server-managed by complete_task(); never set by the client. */
  consistency_bonus_awarded?: boolean;
  // The notice columns (migration 0013). Optional here because older queries
  // select a fixed column list that leaves them out.
  source?: TaskSource;
  circular_id?: string | null;
  priority?: 'critical' | 'high' | 'medium' | 'low' | null;
  /** The notice's deadline — not the day the task is planned for. */
  due_date?: string | null;
  /** Set on tasks that one commit of a notice created (migration autoplan). */
  import_batch_id?: string | null;
  auto_added?: boolean;
  created_at: string;
  updated_at: string;
}
