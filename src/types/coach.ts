export type MessageRole = 'user' | 'assistant' | 'system';

export interface CoachMessage {
  id: string;
  user_id: string;
  role: MessageRole;
  content: string;
  context: Record<string, unknown> | null;
  created_at: string;
}

export interface SummaryPerGoal {
  goal_id: string;
  title: string;
  planned: number;
  completed: number;
  consistency_pct: number;
  progress_pct: number;
}

export interface SummaryPerDay {
  date: string;
  planned: number;
  completed: number;
}

/**
 * Written by /api/ai/daily-summary and /api/ai/weekly-summary into
 * summaries.stats, and read back by SummaryCard. One shape, both directions.
 */
export interface SummaryStats {
  total: number;
  completed: number;
  points: number;
  streak: number;
  consistency_pct: number;
  goal_ids: string[];
  per_goal?: SummaryPerGoal[];
  per_day?: SummaryPerDay[];
}

export interface Summary {
  id: string;
  user_id: string;
  type: 'daily' | 'weekly';
  period_start: string;
  period_end: string;
  content: string;
  stats: SummaryStats | null;
  /** Plain sentences the user can act on — written by the weekly roll-up. */
  suggestions: string[] | null;
  created_at: string;
}

export interface SkipPatternAlert {
  kind: 'task' | 'time-slot' | 'reason';
  key: string;
  count: number;
  message: string;
}

/** Wire protocol for the streamed chat response (server-sent events). */
export type CoachStreamEvent =
  | { type: 'meta'; patterns: SkipPatternAlert[] }
  | { type: 'delta'; text: string }
  | {
      type: 'done';
      provider: 'gemini' | 'groq';
      usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
      message: CoachMessage | null;
    }
  | { type: 'error'; error: string };
