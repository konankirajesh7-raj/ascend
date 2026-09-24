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

/** An action's proposal plus the server's signature over it (see coachActions). */
export type SignedAction = StoredAction & { sig?: string };

const pad = (value: number) => String(value).padStart(2, '0');

/**
 * "19:00", "07:30:00", "7:30 pm", "7 PM" → "HH:mm". Anything else, including
 * a bare "7" (morning or evening?), is null. Shared by the confirm card and
 * the server so the card shows exactly the time that will be saved.
 */
export function parseClock(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value
    .trim()
    .toLowerCase()
    .replace(/\./g, '')
    .match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm)?$/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (!match[2] && !meridiem) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem === 'pm' ? 12 : 0);
  }
  if (hours > 23 || minutes > 59) return null;
  return `${pad(hours)}:${pad(minutes)}`;
}

/** A real calendar date as "YYYY-MM-DD" — 2026-09-31 and 2026-02-30 are rejected. */
export function parseIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return null;
  const candidate = `${match[1]}-${pad(Number(match[2]))}-${pad(Number(match[3]))}`;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === candidate ? candidate : null;
}
