import type { AppNotification, NotificationType } from '@/types/notifications';

export type NotificationGroupKey = 'reminders' | 'achievements' | 'coach' | 'system';

export const NOTIFICATION_GROUPS: Array<{
  key: NotificationGroupKey;
  label: string;
  types: NotificationType[];
}> = [
  {
    key: 'reminders',
    label: 'Reminders',
    types: ['task_reminder', 'gentle_nudge', 'streak_warning', 'deadline_reminder', 'daily_plan', 'new_notice'],
  },
  { key: 'achievements', label: 'Achievements', types: ['achievement'] },
  { key: 'coach', label: 'Coach', types: ['coach_check_in'] },
  { key: 'system', label: 'System', types: ['summary_ready'] },
];

/**
 * Where a notification should take the reader. Reminders deep-link to the goal
 * they came from when the payload names one, because "you dropped this block"
 * is only actionable next to the goal it belongs to.
 */
export function notificationHref(notification: AppNotification): string {
  const data = notification.data ?? {};
  const goalId = typeof data.goal_id === 'string' ? data.goal_id : null;

  switch (notification.type) {
    case 'task_reminder':
    case 'gentle_nudge':
    case 'streak_warning':
      return goalId ? `/goals/${goalId}` : '/dashboard';
    case 'deadline_reminder':
    case 'new_notice':
      // Straight to the notice the deadline came from.
      return typeof data.circular_id === 'string' ? `/inbox/${data.circular_id}` : '/inbox';
    case 'daily_plan':
      return '/dashboard';
    case 'achievement':
      return '/badges';
    case 'coach_check_in':
      return '/coach';
    case 'summary_ready':
      return '/progress';
    default:
      return '/dashboard';
  }
}

/** Splits a flat list into the plan's four dropdown sections, order preserved. */
export function groupNotifications(notifications: AppNotification[]) {
  return NOTIFICATION_GROUPS.map((group) => ({
    ...group,
    items: notifications.filter((item) => group.types.includes(item.type)),
  })).filter((group) => group.items.length > 0);
}
