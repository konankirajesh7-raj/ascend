import { generateGemini, streamGemini, type AICompletion, type AIProvider, type AIUsage } from './gemini';
import { generateGroq, streamGroq } from './groq';
import {
  COACH_SYSTEM_PROMPT,
  coachPrompt,
  adjustmentPrompt,
  type CoachHistoryTurn,
  type CoachStats,
  type CoachingTone,
} from './prompts';
import { getLevelForPoints } from '@/lib/utils/levels';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export interface CoachContext {
  goals: Goal[];
  tasks: Task[];
  stats?: CoachStats;
  tone?: CoachingTone | string;
  /** Prior turns, oldest first, so the coach is not amnesiac between messages. */
  history?: CoachHistoryTurn[];
}

function buildCoachPrompt(message: string, context: CoachContext) {
  const level = getLevelForPoints(context.stats?.total_points ?? 0);
  return coachPrompt({
    message,
    goals: context.goals,
    tasks: context.tasks,
    stats: context.stats,
    tone: context.tone,
    streak: context.stats?.current_streak ?? 0,
    level: level.level,
    levelName: level.name,
    skipPatterns: detectSkipPatterns(context.tasks),
    history: context.history,
  });
}

/**
 * Both providers failed. The details — endpoint URLs, model names, key
 * validity — go to the server log; the reader gets a sentence they can act on.
 * Returning the raw provider text put API URLs and "Invalid API Key" straight
 * into the chat transcript.
 */
function unavailable(geminiError: unknown, groqError: unknown) {
  const describe = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

  console.error(
    '[coach] both providers failed —',
    'gemini:', describe(geminiError),
    '| groq:', describe(groqError),
  );

  return new Error(
    "Your coach can't be reached right now. This is on our side, not yours — try again in a moment.",
  );
}

export async function coachChat(message: string, context: CoachContext): Promise<AICompletion> {
  const prompt = buildCoachPrompt(message, context);
  try {
    return await generateGemini(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 30_000 });
  } catch (geminiError) {
    try {
      return await generateGroq(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 10_000 });
    } catch (groqError) {
      throw unavailable(geminiError, groqError);
    }
  }
}

export interface CoachStreamResult {
  provider: AIProvider;
  usage?: AIUsage;
}

/**
 * Yields the reply token-by-token and returns which provider served it.
 * Gemini is the primary; Groq only takes over if Gemini fails before the first
 * chunk, because a half-delivered answer cannot be restarted from another model.
 */
export async function* streamCoachChat(
  message: string,
  context: CoachContext,
): AsyncGenerator<string, CoachStreamResult, void> {
  const prompt = buildCoachPrompt(message, context);
  let emitted = false;

  try {
    const gemini = streamGemini(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 60_000 });
    let step = await gemini.next();
    while (!step.done) {
      emitted = true;
      yield step.value;
      step = await gemini.next();
    }
    return { provider: 'gemini', usage: step.value };
  } catch (geminiError) {
    if (emitted) throw geminiError;
    try {
      const groq = streamGroq(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 20_000 });
      let step = await groq.next();
      while (!step.done) {
        yield step.value;
        step = await groq.next();
      }
      return { provider: 'groq', usage: step.value };
    } catch (groqError) {
      throw unavailable(geminiError, groqError);
    }
  }
}

export interface SkipPattern {
  kind: 'task' | 'time-slot' | 'reason';
  key: string;
  count: number;
  message: string;
}

const PATTERN_THRESHOLD = 3;

/**
 * Aggregates skipped/missed tasks into repeated patterns. Tasks with no
 * scheduled time or no stated reason are counted only against their title —
 * bucketing them together would report "you keep skipping unscheduled tasks",
 * which is an artefact of the grouping rather than a pattern in the user's week.
 */
export function detectSkipPatterns(tasks: Task[]): SkipPattern[] {
  const skipped = tasks.filter((task) => task.status === 'skipped' || task.status === 'missed');
  const groups = new Map<string, { kind: SkipPattern['kind']; key: string; count: number }>();

  for (const task of skipped) {
    const buckets: [SkipPattern['kind'], string][] = [['task', task.title]];
    if (task.scheduled_time) buckets.push(['time-slot', task.scheduled_time.slice(0, 5)]);
    const reason = task.skip_reason?.trim().toLowerCase();
    if (reason) buckets.push(['reason', reason]);

    for (const [kind, key] of buckets) {
      const id = `${kind}:${key}`;
      const item = groups.get(id) ?? { kind, key, count: 0 };
      item.count += 1;
      groups.set(id, item);
    }
  }

  return [...groups.values()]
    .filter((value) => value.count >= PATTERN_THRESHOLD)
    .sort((a, b) => b.count - a.count)
    .map(({ kind, key, count }) => ({
      kind,
      key,
      count,
      message:
        kind === 'task'
          ? `"${key}" has been skipped ${count} times in the last 7 days.`
          : kind === 'time-slot'
            ? `The ${key} slot has been skipped ${count} times in the last 7 days.`
            : `"${key}" was the reason given ${count} times in the last 7 days.`,
    }));
}

/**
 * Turns a detected pattern into one line of coach speech. Groq is capped hard
 * because this runs inline with UI; the raw pattern sentence is already true
 * and data-grounded, so it is a safe fallback when the model is slow or absent.
 */
export async function phraseSkipPattern(
  pattern: SkipPattern,
  tone: CoachingTone | string = 'balanced',
): Promise<string> {
  try {
    const result = await generateGroq(
      `Rewrite this detected pattern as one sentence of coach feedback in a ${tone} tone. Keep the number and the specifics. No greeting, no advice list, 30 words maximum.\nPattern: ${pattern.message}`,
      { system: COACH_SYSTEM_PROMPT, timeoutMs: 1_800, maxTokens: 90, temperature: 0.3 },
    );
    return result.text.trim() || pattern.message;
  } catch {
    return pattern.message;
  }
}

/**
 * One contextual question to ask right after a skip, only when the skip is part
 * of a real pattern. Returns null when the model gives nothing usable.
 */
export async function skipFollowUpQuestion(
  pattern: SkipPattern,
  task: Pick<Task, 'title' | 'scheduled_time' | 'duration_minutes'>,
  tone: CoachingTone | string = 'balanced',
): Promise<string | null> {
  const when = task.scheduled_time ? `scheduled at ${task.scheduled_time.slice(0, 5)}` : 'with no fixed time';
  try {
    const result = await generateGroq(
      `The user just skipped "${task.title}" (${when}, ${task.duration_minutes} min). Detected pattern: ${pattern.message}\n\nAsk ONE short question, in a ${tone} tone, that helps work out whether the schedule is wrong or the task itself is wrong. It must be answerable with yes or no. Return only the question.`,
      { system: COACH_SYSTEM_PROMPT, timeoutMs: 5_000, maxTokens: 80, temperature: 0.4 },
    );
    const question = result.text.trim().split('\n')[0]?.trim();
    return question || null;
  } catch {
    return null;
  }
}

export async function suggestAdjustment(data: unknown): Promise<AICompletion> {
  const prompt = adjustmentPrompt(data);
  try {
    return await generateGemini(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 30_000 });
  } catch {
    return generateGroq(prompt, { system: COACH_SYSTEM_PROMPT, timeoutMs: 10_000 });
  }
}
