/**
 * The coach-action vocabulary shared by the server (tools, execution) and the
 * browser (confirm cards). Kept free of server imports so the client bundle
 * does not pull in the AI SDK providers.
 */

export const ACTION_NAMES = ['createTask', 'rescheduleTask', 'createGoal'] as const;

export type CoachActionName = (typeof ACTION_NAMES)[number];

export function isActionName(name: string): name is CoachActionName {
  return (ACTION_NAMES as readonly string[]).includes(name);
}

export type ActionStatus = 'proposed' | 'running' | 'done' | 'declined' | 'failed';

/** Stored per tool call in coach_messages.context.actions. */
export interface StoredAction {
  toolCallId: string;
  name: CoachActionName;
  input: unknown;
  status: ActionStatus;
  summary?: string;
  href?: string;
}
