import {
  COACH_SYSTEM_PROMPT,
  dailySummaryPrompt,
  weeklySummaryPrompt,
  type CoachingTone,
} from './prompts';
import { aiText, type AICompletion } from './run';
import type { TaskStatus } from '@/types/tasks';

/** One task as the summary models see it — no ids, no noise, just what happened. */
export interface SummaryTaskLine {
  title: string;
  goal: string | null;
  scheduled_time: string | null;
  status: TaskStatus;
  skip_reason: string | null;
  points_earned: number;
}

export interface PerGoalRollup {
  goal_id: string;
  title: string;
  planned: number;
  completed: number;
  /** Share of this goal's planned tasks that were completed in the period. */
  consistency_pct: number;
  /** The goal's own progress figure, used for drift detection. */
  progress_pct: number;
}

export interface DailySummaryData {
  date: string;
  tasks: SummaryTaskLine[];
  planned: number;
  completed: number;
  points_today: number;
  current_streak: number;
  total_points: number;
  per_goal: PerGoalRollup[];
}

export interface WeeklySummaryData {
  period_start: string;
  period_end: string;
  planned: number;
  completed: number;
  consistency_pct: number;
  points_this_week: number;
  current_streak: number;
  longest_streak: number;
  per_goal: PerGoalRollup[];
  per_day: { date: string; planned: number; completed: number }[];
  skip_patterns: string[];
  daily_summaries: { date: string; content: string }[];
  previous_week?: {
    period_start: string;
    consistency_pct: number;
    per_goal: { goal_id: string; title: string; progress_pct: number }[];
  } | null;
  /** Goals whose tasks were completed without the goal's own progress moving. */
  drift: { goal_id: string; title: string; completed: number; progress_change_pct: number }[];
}

function generate(feature: string, prompt: string, userId?: string | null): Promise<AICompletion> {
  return aiText({
    feature,
    userId,
    system: COACH_SYSTEM_PROMPT,
    prompt,
    timeoutMs: 30_000,
    deadlineMs: 50_000,
    maxOutputTokens: 1600,
  });
}

/**
 * The typed payloads above are what /api/ai/* builds. The looser branch exists
 * for the cron routes, which assemble their own day/week shape.
 */
export function generateDailySummary(
  data: DailySummaryData | Record<string, unknown>,
  tone: CoachingTone | string = 'balanced',
  userId?: string | null,
) {
  return generate('summary.daily', dailySummaryPrompt(data, tone), userId);
}

export function generateWeeklySummary(
  data: WeeklySummaryData | Record<string, unknown>,
  tone: CoachingTone | string = 'balanced',
  userId?: string | null,
) {
  return generate('summary.weekly', weeklySummaryPrompt(data, tone), userId);
}
