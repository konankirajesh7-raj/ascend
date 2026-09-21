import { generateGemini } from './gemini';
import { generateGroq } from './groq';
import { COACH_SYSTEM_PROMPT, coachPrompt, adjustmentPrompt } from './prompts';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export interface CoachContext { goals: Goal[]; tasks: Task[]; stats?: unknown; tone?: string }

export async function coachChat(message: string, context: CoachContext) {
  try {
    return await generateGemini(coachPrompt({ message, ...context }), {
      system: COACH_SYSTEM_PROMPT, timeoutMs: 30_000,
    });
  } catch (geminiError) {
    try {
      return await generateGroq(coachPrompt({ message, ...context }), {
        system: COACH_SYSTEM_PROMPT, timeoutMs: 10_000,
      });
    } catch (groqError) {
      throw new Error(`AI coach unavailable. Gemini: ${geminiError instanceof Error ? geminiError.message : 'failed'}; Groq: ${groqError instanceof Error ? groqError.message : 'failed'}`);
    }
  }
}

export interface SkipPattern {
  kind: 'task' | 'time-slot' | 'reason';
  key: string;
  count: number;
  message: string;
}

export function detectSkipPatterns(tasks: Task[]): SkipPattern[] {
  const skipped = tasks.filter((task) => task.status === 'skipped' || task.status === 'missed');
  const groups = new Map<string, { kind: SkipPattern['kind']; count: number }>();
  for (const task of skipped) {
    for (const [kind, key] of [
      ['task', task.title],
      ['time-slot', task.scheduled_time?.slice(0, 5) ?? 'unscheduled'],
      ['reason', task.skip_reason?.trim().toLowerCase() ?? 'no reason given'],
    ] as const) {
      const id = `${kind}:${key}`;
      const item = groups.get(id) ?? { kind, count: 0 };
      item.count += 1;
      groups.set(id, item);
    }
  }
  return [...groups.entries()]
    .filter(([, value]) => value.count >= 3)
    .map(([id, value]) => {
      const key = id.slice(id.indexOf(':') + 1);
      return {
        kind: value.kind, key, count: value.count,
        message: value.kind === 'task'
          ? `"${key}" has been skipped ${value.count} times.`
          : value.kind === 'time-slot'
            ? `The ${key} time slot has been skipped ${value.count} times.`
            : `The reason "${key}" was used ${value.count} times.`,
      };
    });
}

export async function suggestAdjustment(data: unknown) {
  const prompt = adjustmentPrompt(data);
  try {
    return await generateGemini(prompt, { timeoutMs: 30_000 });
  } catch {
    return generateGroq(prompt, { timeoutMs: 10_000 });
  }
}
