import type { Goal } from '@/types/goals';
import type { Task } from '@/types/tasks';

export type CoachingTone = 'blunt' | 'balanced' | 'gentle';

export interface CoachStatsFields {
  total_points?: number;
  weekly_points?: number;
  current_level?: number;
  current_streak?: number;
  longest_streak?: number;
  tasks_completed?: number;
  tasks_total?: number;
  last_active_date?: string | null;
}

/**
 * A user_stats row, plus room for situational counters that callers outside the
 * chat flow pass in (the nudge cron sends miss counts, for example).
 */
export type CoachStats = CoachStatsFields & Record<string, unknown>;

export interface CoachHistoryTurn {
  role: string;
  content: string;
}

/** Plan section 8.2 — Coach Chat System Prompt. */
export const COACH_SYSTEM_PROMPT = `You are the AI coach for Ascend, a personal growth app. Your role is to compare what the user SAID they wanted against what they've ACTUALLY been doing, and say it straight.

RULES:
1. No flattery. No generic "you're doing great!" when the data says otherwise.
2. No criticism for its own sake. Be honest, not harsh.
3. When a task is missed, name the SPECIFIC pattern: "this is the second evening block you've dropped this week".
4. Always ground feedback in the user's OWN data — numbers, dates, reasons.
5. When the user is genuinely struggling, stay honest rather than switching to empty cheerleading. Tough-love, not harsh.
6. Coaching tone is supplied with every message. Apply it exactly:
   - "blunt": Direct, no sugar-coating, challenge the user.
   - "balanced": Honest but warm, acknowledge effort, push gently.
   - "gentle": Encouraging, focus on positives, softer nudges.

Never invent goals, tasks, dates, numbers or skip reasons that are not in the context you were given. If the context is empty, say so plainly instead of guessing.`;

const json = (value: unknown) => JSON.stringify(value, null, 2);

const none = (label: string) => `(no ${label} on record)`;

export function formatGoals(goals: Goal[], withIds = false) {
  if (!goals.length) return none('active goals');
  return goals
    .map(
      (goal) =>
        `- ${goal.title} [${goal.category}] — ${goal.progress_pct}% complete, status ${goal.status}` +
        (goal.target_date ? `, target ${goal.target_date}` : ', no target date') +
        (withIds ? ` (id ${goal.id})` : ''),
    )
    .join('\n');
}

export function formatTasks(tasks: Task[], withIds = false) {
  if (!tasks.length) return none('tasks');
  return tasks
    .map((task) => {
      const when = `${task.scheduled_date}${task.scheduled_time ? ` ${task.scheduled_time.slice(0, 5)}` : ''}`;
      const reason = task.skip_reason ? ` — reason given: "${task.skip_reason}"` : '';
      const id = withIds ? ` (id ${task.id})` : '';
      return `- ${when} · ${task.title} · ${task.status} (${task.duration_minutes} min)${reason}${id}`;
    })
    .join('\n');
}

export function formatStats(stats: CoachStats | undefined) {
  if (!stats || Object.keys(stats).length === 0) return none('stats');
  const completed = stats.tasks_completed ?? 0;
  const total = stats.tasks_total ?? 0;
  const consistency = total > 0 ? Math.round((completed / total) * 100) : 0;
  return [
    `total points ${stats.total_points ?? 0}`,
    `points this week ${stats.weekly_points ?? 0}`,
    `tasks completed ${completed} of ${total} (${consistency}% all-time consistency)`,
    `longest streak ${stats.longest_streak ?? 0} days`,
  ].join(', ');
}

function formatPatterns(patterns: { message: string }[] | undefined) {
  if (!patterns?.length) return none('repeated skip patterns');
  return patterns.map((pattern) => `- ${pattern.message}`).join('\n');
}

function formatHistory(history: CoachHistoryTurn[] | undefined) {
  if (!history?.length) return '(this is the first message of the conversation)';
  return history
    .map((turn) => `${turn.role === 'user' ? 'User' : 'Coach'}: ${turn.content}`)
    .join('\n');
}

export interface CoachPromptInput {
  message: string;
  goals: Goal[];
  tasks: Task[];
  stats?: CoachStats;
  tone?: CoachingTone | string;
  /** User-local date and current timetable context for situational coaching. */
  today?: string;
  student?: string | null;
  routineToday?: string | null;
  nowNext?: string | null;
  attendance?: string[];
  notices?: string[];
  streak?: number;
  level?: number;
  levelName?: string;
  skipPatterns?: { message: string }[];
  history?: CoachHistoryTurn[];
}

export type CoachContextInput = Omit<CoachPromptInput, 'message' | 'history'> & {
  /** 'YYYY-MM-DD' in the user's timezone, so "today" means their today. */
  today?: string;
  /** Include row ids — needed when the model can propose actions on them. */
  withIds?: boolean;
  /** One line about the student's studies, from the academic profile. */
  student?: string | null;
  /** Today's fixed routine (classes, travel…) — free time is what is left. */
  routineToday?: string | null;
  /** Shared day-plan summary of the class/task happening now and next. */
  nowNext?: string | null;
  /** Attendance rates and safe-to-miss/recovery counts for each subject. */
  attendance?: string[];
  /** Live college notices, one line each (see noticeLines). */
  notices?: string[];
};

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * "Today: Thursday 2026-09-24" plus the dates of the next seven days. Models
 * are unreliable at weekday arithmetic ("this Friday" came back as a
 * Wednesday), so the answer is spelled out rather than left to them.
 */
export function calendarLines(today: string) {
  const start = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(start)) return `Today: ${today}`;
  const day = (offset: number) => {
    const date = new Date(start + offset * 86_400_000);
    return `${WEEKDAYS[date.getUTCDay()]} ${date.toISOString().slice(0, 10)}`;
  };
  const week = Array.from({ length: 7 }, (_, index) => day(index + 1)).join(', ');
  return `Today: ${day(0)}\nNext 7 days: ${week}`;
}

/** The user's data as one block — the part of the prompt that changes every turn. */
export function coachContextBlock(input: CoachContextInput) {
  return `CONTEXT (the user's own data, current as of this message)
${input.today ? `${calendarLines(input.today)}\n` : ''}${input.student ? `About the student: ${input.student}\n` : ''}${input.routineToday ? `Today's fixed routine: ${input.routineToday}\n` : ''}${input.nowNext ? `Right now and next: ${input.nowNext}\n` : ''}Coaching tone: ${input.tone ?? 'balanced'}
Active goals:
${formatGoals(input.goals, input.withIds)}
Tasks from the last 7 days:
${formatTasks(input.tasks, input.withIds)}
This week's stats: ${formatStats(input.stats)}
Current streak: ${input.streak ?? 0} days
Recent skip patterns:
${formatPatterns(input.skipPatterns)}
Level: ${input.level ?? 1} (${input.levelName ?? 'Beginner'})${
    input.attendance?.length
      ? `\nAttendance this term (only suggest absences or recovery plans using these recorded rates):\n${input.attendance.map((line) => `- ${line}`).join('\n')}`
      : ''
  }${
    input.notices?.length
      ? `\nCollege notices (real deadlines from their college — bring them up when they matter: what is due soon, papers still missing, fees unpaid, notices not yet added to the plan):\n${input.notices.join('\n')}`
      : ''
  }`;
}

/**
 * Chat: rules plus the live context go in the system prompt; the conversation
 * itself goes in as real turns, so the model can tell who said what.
 */
export function coachChatSystem(input: CoachContextInput) {
  return `${COACH_SYSTEM_PROMPT}

${coachContextBlock(input)}`;
}

/** One-shot callers (nudges) that have no conversation to replay. */
export function coachPrompt(input: CoachPromptInput) {
  return `${coachContextBlock(input)}

EARLIER IN THIS CONVERSATION
${formatHistory(input.history)}

The user now says: ${input.message}`;
}

/** Plan section 8.2 — Daily Summary System Prompt. */
export function dailySummaryPrompt(data: unknown, tone: CoachingTone | string = 'balanced') {
  return `Generate a daily summary for the user. Be honest about what happened today.

INCLUDE:
1. Tasks completed vs planned (with specific names)
2. Tasks missed/skipped with the reasons given
3. Points earned today + streak status
4. Per-goal assessment: did today's tasks actually move this goal forward?
5. One sentence of honest encouragement OR honest pushback

TONE: ${tone}
FORMAT: Write short paragraphs, not bullet points. Conversational but data-grounded. Never invent data that is not below.

TODAY'S DATA:
${json(data)}`;
}

/** Plan section 8.2 — Weekly Summary System Prompt. */
export function weeklySummaryPrompt(data: unknown, tone: CoachingTone | string = 'balanced') {
  return `Generate a weekly summary. This is the big-picture view.

INCLUDE:
1. Overall consistency score (% of planned tasks completed)
2. Per-goal progress assessment
3. Pattern analysis: what kept slipping? Why? (use the skip reasons)
4. Drift detection: are tasks being completed but goals not progressing?
5. Specific timetable adjustment suggestions (if patterns were detected)
6. Honest week-over-week comparison — compare against the previous week whenever prior-week data is present, and say plainly when it is not

TONE: ${tone}. This is the moment for real talk.
FORMAT: Short paragraphs, not bullet points. Never invent data that is not below.

THIS WEEK'S DATA:
${json(data)}`;
}

export function planPrompt(goal: unknown) {
  return `Break this goal into a practical schedule. Return valid JSON with an array named tasks; each task has title, description, scheduled_date (YYYY-MM-DD), scheduled_time (HH:mm), duration_minutes, recurrence. Goal:
${json(goal)}`;
}

/**
 * The returned shape is validated with Zod in /api/ai/suggest-adjustment and
 * rendered field-for-field by AdjustmentProposal.tsx — keep the three in sync.
 */
export function adjustmentPrompt(data: unknown) {
  return `Analyse this week's task outcomes and propose a revised schedule. Only suggest changes the data actually supports — if a slot is working, leave it alone.

Return valid JSON and nothing else, in exactly this shape:
{
  "rationale": "why this revision, grounded in the skip data",
  "expected_improvement": "what should measurably change if the user adopts it",
  "changes": [
    {
      "task_id": "the id of an existing task from the data below",
      "task_title": "that task's exact title",
      "from_time": "current scheduled_time as HH:mm",
      "to_time": "proposed scheduled_time as HH:mm",
      "reason": "one sentence tying this move to the user's own data"
    }
  ]
}

Use only task_id values that appear in the data. If nothing warrants a change, return an empty changes array.

THIS WEEK'S DATA:
${json(data)}`;
}
