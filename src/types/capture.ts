import type { Priority } from '@/lib/circulars/schema';
import type { Recurrence } from '@/lib/capture/parse';

/** One task read from a capture, placed in the student's week, not yet saved. */
export interface CaptureDraft {
  key: string;
  title: string;
  /** When to do it. */
  date: string;
  time: string | null;
  /** When it is due, if the input gave a deadline ("by Friday 5pm"). */
  due_date: string | null;
  due_time: string | null;
  minutes: number;
  priority: Priority;
  recurrence: Recurrence;
  goal_id: string | null;
  /** The words that gave the date, shown as a chip. */
  when_text: string | null;
  /** Why it was put there ("In free time, 2 day(s) before the deadline."). */
  note: string;
  /** No free slot fitted before the deadline. */
  tight: boolean;
}

export interface CapturePlan {
  drafts: CaptureDraft[];
  /** What was read from a photo. */
  transcript: string | null;
  /** 'rules' when no AI was needed. */
  reader: string;
  /** The student's today, for date pickers. */
  today: string;
}
