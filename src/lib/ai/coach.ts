import { aiObject, aiText, type AICompletion, type AIObjectResult } from './run';
import {
  COACH_SYSTEM_PROMPT,
  coachPrompt,
  coachChatSystem,
  adjustmentPrompt,
  type CoachHistoryTurn,
  type CoachStats,
  type CoachingTone,
} from './prompts';
import { adjustmentProposalSchema, type AdjustmentProposal } from './adjustment';
import { COACH_ACTIONS_PROMPT } from './coachActions';
import { getLevelForPoints } from '@/lib/utils/levels';
import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export interface CoachContext {
  goals: Goal[];
  tasks: Task[];
  stats?: CoachStats;
  tone?: CoachingTone | string;
  today?: string;
  student?: string | null;
  routineToday?: string | null;
  nowNext?: string | null;
  attendance?: string[];
  notices?: string[];
  /** Prior turns, oldest first, so the coach is not amnesiac between messages. */
  history?: CoachHistoryTurn[];
}

/** Context, prior turns and the message as one prompt, for one-shot callers (nudges). */
export function buildCoachPrompt(message: string, context: CoachContext) {
  const level = getLevelForPoints(context.stats?.total_points ?? 0);
  return coachPrompt({
    message,
    goals: context.goals,
    tasks: context.tasks,
    stats: context.stats,
    tone: context.tone,
    today: context.today,
    student: context.student,
    routineToday: context.routineToday,
    nowNext: context.nowNext,
    attendance: context.attendance,
    notices: context.notices,
    streak: context.stats?.current_streak ?? 0,
    level: level.level,
    levelName: level.name,
    skipPatterns: detectSkipPatterns(context.tasks),
    history: context.history,
  });
}

/** System prompt for the streamed chat: rules, what it may propose, and this user's live data. */
export function buildCoachSystem(
  context: CoachContext,
) {
  const level = getLevelForPoints(context.stats?.total_points ?? 0);
  const system = coachChatSystem({
    goals: context.goals,
    tasks: context.tasks,
    stats: context.stats,
    tone: context.tone,
    today: context.today,
    student: context.student,
    routineToday: context.routineToday,
    nowNext: context.nowNext,
    attendance: context.attendance,
    notices: context.notices,
    withIds: true,
    streak: context.stats?.current_streak ?? 0,
    level: level.level,
    levelName: level.name,
    skipPatterns: detectSkipPatterns(context.tasks),
  });
  return `${system}\n\n${COACH_ACTIONS_PROMPT}`;
}

export function coachChat(
  message: string,
  context: CoachContext,
  options: { userId?: string | null; feature?: string } = {},
): Promise<AICompletion> {
  return aiText({
    feature: options.feature ?? 'coach.oneshot',
    userId: options.userId,
    system: COACH_SYSTEM_PROMPT,
    prompt: buildCoachPrompt(message, context),
    timeoutMs: 20_000,
    deadlineMs: 40_000,
  });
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
    const result = await aiText({
      feature: 'coach.pattern',
      countFailures: false,
      prefer: 'fast',
      system: COACH_SYSTEM_PROMPT,
      prompt: `Rewrite this detected pattern as one sentence of coach feedback in a ${tone} tone. Keep the number and the specifics. No greeting, no advice list, 30 words maximum.\nPattern: ${pattern.message}`,
      timeoutMs: 2_500,
      deadlineMs: 4_000,
      maxOutputTokens: 300,
      temperature: 0.3,
    });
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
    const result = await aiText({
      feature: 'coach.skip_followup',
      countFailures: false,
      prefer: 'fast',
      system: COACH_SYSTEM_PROMPT,
      prompt: `The user just skipped "${task.title}" (${when}, ${task.duration_minutes} min). Detected pattern: ${pattern.message}\n\nAsk ONE short question, in a ${tone} tone, that helps work out whether the schedule is wrong or the task itself is wrong. It must be answerable with yes or no. Return only the question.`,
      timeoutMs: 5_000,
      deadlineMs: 7_000,
      maxOutputTokens: 300,
      temperature: 0.4,
    });
    const question = result.text.trim().split('\n')[0]?.trim();
    return question || null;
  } catch {
    return null;
  }
}

/**
 * A schedule revision as a validated object. The caller still reconciles the
 * changes against the user's real tasks — the schema guarantees shape, not truth.
 */
export function suggestAdjustment(
  data: unknown,
  options: { userId?: string | null; feature?: string } = {},
): Promise<AIObjectResult<AdjustmentProposal>> {
  return aiObject({
    feature: options.feature ?? 'coach.adjustment',
    userId: options.userId,
    system: COACH_SYSTEM_PROMPT,
    prompt: adjustmentPrompt(data),
    schema: adjustmentProposalSchema,
    schemaName: 'schedule_adjustment',
    timeoutMs: 30_000,
    deadlineMs: 45_000,
  });
}
