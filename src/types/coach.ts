export type MessageRole = 'user' | 'assistant' | 'system';

export interface CoachMessage {
  id: string;
  user_id: string;
  role: MessageRole;
  content: string;
  context: Record<string, unknown> | null;
  created_at: string;
}

export interface Summary {
  id: string;
  user_id: string;
  type: 'daily' | 'weekly';
  period_start: string;
  period_end: string;
  content: string;
  stats: Record<string, unknown> | null;
  suggestions: Record<string, unknown> | null;
  created_at: string;
}
