import { z } from 'zod';
import type { Task } from '@/types/tasks';

/**
 * Mirrors ScheduleChange / AdjustmentProposalData in
 * src/components/coach/AdjustmentProposal.tsx and the JSON shape requested by
 * adjustmentPrompt(). All three must stay identical.
 */
export const scheduleChangeSchema = z.object({
  task_id: z.string().min(1),
  task_title: z.string().min(1),
  from_time: z.string(),
  to_time: z.string().min(1),
  reason: z.string().min(1),
});

export const adjustmentProposalSchema = z.object({
  rationale: z.string().min(1),
  expected_improvement: z.string(),
  changes: z.array(scheduleChangeSchema),
});

export type ScheduleChange = z.infer<typeof scheduleChangeSchema>;
export type AdjustmentProposal = z.infer<typeof adjustmentProposalSchema>;

/** Models wrap JSON in fences often enough that stripping them is not optional. */
export function parseJsonResponse(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    // A model that added prose around the object still gave us the object.
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

/** Accepts "7:30", "07:30" and "07:30:00"; rejects anything that is not a time. */
export function normaliseTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/**
 * Keeps only changes that point at a task the user actually owns, and rewrites
 * the title and current time from the database rather than trusting the model.
 */
export function reconcileChanges(changes: ScheduleChange[], tasks: Task[]): ScheduleChange[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const result: ScheduleChange[] = [];

  for (const change of changes) {
    const task = byId.get(change.task_id);
    if (!task || seen.has(task.id)) continue;

    const to = normaliseTime(change.to_time);
    const from = normaliseTime(task.scheduled_time);
    if (!to || to === from) continue; // a "change" that changes nothing is noise

    seen.add(task.id);
    result.push({
      task_id: task.id,
      task_title: task.title,
      from_time: from ?? 'Unscheduled',
      to_time: to,
      reason: change.reason.trim(),
    });
  }

  return result;
}

export function describeChange(change: ScheduleChange) {
  return `Move "${change.task_title}" from ${change.from_time} to ${change.to_time} — ${change.reason}`;
}
