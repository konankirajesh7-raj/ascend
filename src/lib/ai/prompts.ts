import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export const COACH_SYSTEM_PROMPT = `You are the AI coach for Ascend, a personal growth app. Compare what the user said they wanted against what they actually did, and say it straight.
Rules: no empty flattery; be honest, not harsh; name specific patterns; ground feedback in the user's data; use tough-love when appropriate. Match the requested tone (blunt, balanced, or gentle).`;

const json = (value: unknown) => JSON.stringify(value, null, 2);

export function coachPrompt(input: {
  message: string; goals: Goal[]; tasks: Task[]; stats?: unknown; tone?: string;
}) {
  return `Tone: ${input.tone ?? 'balanced'}\nActive goals:\n${json(input.goals)}\nRecent tasks:\n${json(input.tasks)}\nStats:\n${json(input.stats ?? {})}\n\nUser message: ${input.message}`;
}

export function dailySummaryPrompt(data: unknown, tone = 'balanced') {
  return `Generate a short, conversational daily summary in a ${tone} tone. Include completed vs planned task names, skipped/missed tasks and reasons, points/streak, whether goals moved forward, and one honest encouragement or pushback. Do not invent data.\nTODAY'S DATA:\n${json(data)}`;
}

export function weeklySummaryPrompt(data: unknown, tone = 'balanced') {
  return `Generate a data-grounded weekly review in a ${tone} tone. Include consistency score, per-goal progress, skip patterns/reasons, drift detection, and specific timetable adjustment suggestions when warranted. Do not invent data.\nTHIS WEEK'S DATA:\n${json(data)}`;
}

export function planPrompt(goal: unknown) {
  return `Break this goal into a practical schedule. Return valid JSON with an array named tasks; each task has title, description, scheduled_date (YYYY-MM-DD), scheduled_time (HH:mm), duration_minutes, recurrence. Goal:\n${json(goal)}`;
}

export function adjustmentPrompt(data: unknown) {
  return `Analyze this week's task outcomes and propose a revised schedule. Return valid JSON with rationale, expected_improvement, and changes (each with task_id, from, to, reason). Only suggest changes supported by the data.\n${json(data)}`;
}
