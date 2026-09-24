import { z } from 'zod';
import { aiObject } from './run';
import { normaliseTime } from './adjustment';
import { calendarLines } from './prompts';
import { parseIsoDate } from './actionTypes';

/**
 * Goal → starting schedule. The model's output is schema-checked, then every
 * field is normalised against today's date in the user's timezone, so a plan
 * can never land in the past, carry a malformed time, or arrive with no tasks.
 */

const RECURRENCES = ['once', 'daily', 'weekdays', 'weekly'] as const;

// Loose on formats on purpose: providers differ in how much of JSON Schema
// they enforce, and a date written as 2026-9-1 should be repaired, not cost
// a whole failover. normalisePlan() below does the strict checking.
export const planSchema = z.object({
  summary: z.string().describe('One or two sentences on how the schedule reaches the goal.'),
  tasks: z
    .array(
      z.object({
        title: z.string().describe('Short, concrete action, e.g. "Solve 3 DP problems".'),
        description: z.string().nullable().describe('One sentence on what done looks like, or null.'),
        scheduled_date: z.string().describe('First occurrence, YYYY-MM-DD, on or after today.'),
        scheduled_time: z.string().nullable().describe('24-hour HH:mm, or null if any time works.'),
        duration_minutes: z.number().describe('Between 10 and 240.'),
        recurrence: z.enum(RECURRENCES),
      }),
    )
    .min(1)
    .max(12),
});

export type GeneratedPlan = z.infer<typeof planSchema>;
export type PlanTask = GeneratedPlan['tasks'][number];

export interface PlanRequest {
  title: string;
  description?: string;
  target_date?: string;
}

function planPrompt(goal: PlanRequest, today: string) {
  return `Break this goal into a practical starting schedule of 3 to 8 tasks.

${calendarLines(today)}
Every scheduled_date must be on or after today${goal.target_date ? ` and on or before the target date ${goal.target_date}` : ''}.
Prefer small recurring habits over one-off marathons. Use "weekdays" or "daily" for habits, "weekly" for reviews, "once" for one-time steps.
Titles are imperative and specific. Durations are realistic for a student.

Goal title: ${goal.title}
${goal.description ? `Details: ${goal.description}` : ''}`;
}

export function clampDate(value: string, today: string, latest: string | null) {
  // Only real calendar dates: Date.parse accepts 2026-09-31 (rolling it into
  // October), but Postgres rejects it and the whole plan insert would fail.
  const prefix = value.trim().match(/^\d{4}-\d{1,2}-\d{1,2}/)?.[0];
  let date = parseIsoDate(prefix ?? '') ?? today;
  if (date < today) date = today;
  if (latest && date > latest) date = latest < today ? today : latest;
  return date;
}

export function normalisePlan(plan: GeneratedPlan, today: string, targetDate?: string): GeneratedPlan {
  const latest = targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate) ? targetDate : null;
  const seen = new Set<string>();

  const tasks = plan.tasks
    .map((task) => ({
      title: task.title.trim().slice(0, 120),
      description: task.description?.trim().slice(0, 500) || null,
      scheduled_date: clampDate(task.scheduled_date, today, latest),
      scheduled_time: normaliseTime(task.scheduled_time),
      duration_minutes: Math.min(240, Math.max(10, Math.round(task.duration_minutes) || 30)),
      recurrence: task.recurrence,
    }))
    .filter((task) => {
      const key = task.title.toLowerCase();
      if (!task.title || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  return { summary: plan.summary.trim(), tasks };
}

export async function generatePlan(
  goal: PlanRequest,
  options: { today: string; userId?: string | null; deadlineMs?: number },
) {
  const result = await aiObject({
    feature: 'plan.generate',
    userId: options.userId,
    prompt: planPrompt(goal, options.today),
    schema: planSchema,
    schemaName: 'goal_plan',
    timeoutMs: 30_000,
    deadlineMs: options.deadlineMs ?? 50_000,
  });
  const plan = normalisePlan(result.object, options.today, goal.target_date);
  if (!plan.tasks.length) {
    // Every task was a duplicate or blank — same outcome as no plan at all.
    throw new Error('bad_output: plan had no usable tasks');
  }
  return { ...result, object: plan };
}

