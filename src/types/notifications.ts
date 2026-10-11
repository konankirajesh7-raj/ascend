export type NotificationType =
  | 'task_reminder'
  | 'gentle_nudge'
  | 'achievement'
  | 'summary_ready'
  | 'coach_check_in'
  | 'streak_warning'
  | 'deadline_reminder'
  | 'daily_plan'
  | 'new_notice'
  | 'integration_issue'
  /** The planner added a notice's tasks on its own; data carries circular_id and batch_id for Undo. */
  | 'auto_added';

export const NOTIFICATION_TYPES = [
  'task_reminder',
  'gentle_nudge',
  'achievement',
  'summary_ready',
  'coach_check_in',
  'streak_warning',
  'deadline_reminder',
  'daily_plan',
  'new_notice',
  'integration_issue',
  'auto_added',
] as const satisfies readonly NotificationType[];

export type NudgeFrequency = 'minimal' | 'normal' | 'aggressive';

/** Escalation ladder from the plan: 0 none … 4 full coaching intervention. */
export type NudgeLevel = 0 | 1 | 2 | 3 | 4;

/**
 * The shape stored in `profiles.notification_preferences`. The settings page
 * writes a subset of these keys, so every reader must tolerate missing ones —
 * use `parseNotificationPreferences` rather than casting.
 */
export interface NotificationPreferences {
  push: boolean;
  email: boolean;
  nudge_frequency: NudgeFrequency;
  /** Local wall-clock 'HH:mm'. Start may be later than end (window wraps midnight). */
  quiet_hours_start: string;
  quiet_hours_end: string;
  /** Local hour (0-23) after which the day is considered over for summaries. */
  eod_hour: number;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  push: true,
  email: false,
  nudge_frequency: 'normal',
  quiet_hours_start: '22:00',
  quiet_hours_end: '07:00',
  eod_hour: 21,
};

/**
 * Extra keys the background jobs keep inside `notifications.data`.
 *
 * `deliver_after` is the quiet-hours queue: the row is written immediately so
 * it shows up in the in-app bell, but the push is held until that instant and
 * released by /api/cron/flush-queue. It lives in the JSONB column because the
 * notifications table has no dedicated column for it yet.
 */
export interface NotificationEnvelope {
  deliver_after?: string | null;
  expires_at?: string | null;
  url?: string;
  [key: string]: unknown;
}

export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: NotificationEnvelope | null;
  read: boolean;
  push_sent: boolean;
  created_at: string;
}

/** Everything the dispatch layer needs about a user, loaded once per cron run. */
export interface NotificationRecipient {
  userId: string;
  timezone: string;
  coachingTone: string;
  preferences: NotificationPreferences;
}

export interface UserPushSubscription {
  id: string;
  user_id: string;
  subscription: Record<string, unknown>;
  created_at: string;
}
