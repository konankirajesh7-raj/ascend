export type NotificationType =
  | 'task_reminder'
  | 'gentle_nudge'
  | 'achievement'
  | 'summary_ready'
  | 'coach_check_in'
  | 'streak_warning';

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  read: boolean;
  push_sent: boolean;
  created_at: string;
}

export interface UserPushSubscription {
  id: string;
  user_id: string;
  subscription: Record<string, unknown>;
  created_at: string;
}
