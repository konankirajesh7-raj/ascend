import { tool } from 'ai';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { normaliseTime } from './adjustment';
import { clampDate, generatePlan } from './plan';
import type { CoachActionName, StoredAction } from './actionTypes';

export { ACTION_NAMES, isActionName } from './actionTypes';
export type { ActionStatus, CoachActionName, StoredAction } from './actionTypes';

/**
 * What the coach may *do*, as opposed to say. Every write is a proposal: the
 * tool has no execute function, so the model can only suggest it, the chat
 * shows a confirm card, and only the user's tap on that card runs it — through
 * /api/ai/actions, which validates the input again with these same schemas.
 *
 * findTasks is the one tool the model runs itself, and it only reads.
 */

const RECURRENCES = ['once', 'daily', 'weekdays', 'weekly'] as const;
const CATEGORIES = ['fitness', 'education', 'career', 'creative', 'health', 'finance', 'social', 'custom'] as const;

export const createTaskInput = z.object({
  title: z.string().min(1).max(120).describe('Short imperative action, e.g. "Submit lab record".'),
  date: z.string().describe('First date, YYYY-MM-DD, today or later.'),
  time: z.string().nullable().describe('24-hour HH:mm, or null for any time that day.'),
  duration_minutes: z.number().describe('5 to 480.'),
  recurrence: z.enum(RECURRENCES),
  goal_id: z
    .string()
    .nullable()
    .describe("Id of one of the user's active goals from the context, or null for an everyday task."),
});

export const rescheduleTaskInput = z.object({
  task_id: z.string().describe('Id of a pending task from the context or from findTasks.'),
  task_title: z.string().describe("That task's exact title, shown to the user on the card."),
  date: z.string().nullable().describe('New date YYYY-MM-DD, or null to keep the date.'),
  time: z.string().nullable().describe('New 24-hour HH:mm, or null to keep the time.'),
  reason: z.string().describe("One sentence tying the move to the user's own data."),
});

export const createGoalInput = z.object({
  title: z.string().min(1).max(200),
  description: z.string().nullable(),
  category: z.enum(CATEGORIES),
  target_date: z.string().nullable().describe('YYYY-MM-DD, or null.'),
  with_plan: z.boolean().describe('True to also generate a starting schedule of tasks.'),
});

export const ACTION_SCHEMAS = {
  createTask: createTaskInput,
  rescheduleTask: rescheduleTaskInput,
  createGoal: createGoalInput,
} as const satisfies Record<CoachActionName, z.ZodType>;

export type ActionResult =
  | { ok: true; summary: string; href?: string }
  | { ok: false; error: string };

type Db = SupabaseClient;

export const COACH_ACTIONS_PROMPT = `ACTIONS
You can propose changes with these tools: createTask, rescheduleTask, createGoal. Each one only shows the user a card with Confirm / Not now — nothing is saved unless they confirm.
- Propose an action only when the user asks for it or clearly agrees to your suggestion. Never propose more than three at once.
- Use ids exactly as they appear in the context (or from findTasks). Never invent an id.
- For dates like "tomorrow", "Friday" or "next Monday", find that weekday in the Today / Next 7 days lines and copy its date exactly. Never work a date out yourself.
- After proposing, say in one short sentence what the card will do. Never claim it is already done.
- findTasks looks up the user's tasks outside the last 7 days; use it before answering questions about other dates.`;

/** Tool definitions for the chat. Only findTasks has execute — it reads, never writes. */
export function coachTools(db: Db, userId: string) {
  return {
    createTask: tool({
      description: 'Propose adding a task to the user’s schedule. The user must confirm before it is saved.',
      inputSchema: createTaskInput,
    }),
    rescheduleTask: tool({
      description: 'Propose moving one pending task to a new date and/or time. The user must confirm.',
      inputSchema: rescheduleTaskInput,
    }),
    createGoal: tool({
      description: 'Propose a new goal, optionally with an AI-generated starting schedule. The user must confirm.',
      inputSchema: createGoalInput,
    }),
    findTasks: tool({
      description: "Read the user's tasks between two dates (inclusive), at most 60 days apart. Read-only.",
      inputSchema: z.object({
        from: z.string().describe('YYYY-MM-DD'),
        to: z.string().describe('YYYY-MM-DD'),
        status: z.enum(['pending', 'completed', 'skipped', 'missed']).nullable(),
      }),
      execute: async ({ from, to, status }) => {
        const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
        if (!isDate(from) || !isDate(to)) return { error: 'Dates must be YYYY-MM-DD.' };
        const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
        if (!(span >= 0 && span <= 60)) return { error: 'The range must be 0 to 60 days.' };

        let query = db
          .from('tasks')
          .select('id, title, scheduled_date, scheduled_time, duration_minutes, status, skip_reason, goal_id')
          .eq('user_id', userId)
          .gte('scheduled_date', from)
          .lte('scheduled_date', to)
          .order('scheduled_date')
          .limit(80);
        if (status) query = query.eq('status', status);
        const { data, error } = await query;
        if (error) return { error: 'Could not read tasks right now.' };
        return { tasks: data ?? [] };
      },
    }),
  };
}

/* -------------------------------------------------------------------------- */
/* Execution — only ever reached from a user's confirm tap                     */
/* -------------------------------------------------------------------------- */

const EVERYDAY_GOAL = 'Everyday tasks';

/**
 * Tasks must belong to a goal. One-off tasks with no goal ("return library
 * book") go under a single per-user "Everyday tasks" goal, made on first use.
 */
async function everydayGoalId(db: Db, userId: string): Promise<string> {
  const { data: existing } = await db
    .from('goals')
    .select('id')
    .eq('user_id', userId)
    .eq('title', EVERYDAY_GOAL)
    .in('status', ['active', 'paused'])
    .limit(1)
    .maybeSingle();
  if (existing?.id) return existing.id as string;

  const { data, error } = await db
    .from('goals')
    .insert({
      user_id: userId,
      title: EVERYDAY_GOAL,
      description: 'One-off tasks that do not belong to a bigger goal.',
      category: 'custom',
      color: '#64FFDA',
      icon: 'target',
      status: 'active',
      progress_pct: 0,
    })
    .select('id')
    .single();
  if (error || !data) throw new Error('Could not create the Everyday tasks goal.');
  return data.id as string;
}

function friendlyDate(date: string, today: string) {
  if (date === today) return 'today';
  const parsed = new Date(`${date}T00:00:00Z`);
  return parsed.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

const clampDuration = (minutes: number) => Math.min(480, Math.max(5, Math.round(minutes) || 30));

async function runCreateTask(db: Db, userId: string, today: string, input: z.infer<typeof createTaskInput>): Promise<ActionResult> {
  let goalId: string;
  if (input.goal_id) {
    const { data } = await db
      .from('goals')
      .select('id')
      .eq('id', input.goal_id)
      .eq('user_id', userId)
      .maybeSingle();
    if (!data) return { ok: false, error: 'That goal no longer exists.' };
    goalId = data.id as string;
  } else {
    goalId = await everydayGoalId(db, userId);
  }

  const date = clampDate(input.date, today, null);
  const time = normaliseTime(input.time);
  const { data, error } = await db
    .from('tasks')
    .insert({
      user_id: userId,
      goal_id: goalId,
      title: input.title.trim().slice(0, 120),
      scheduled_date: date,
      scheduled_time: time,
      duration_minutes: clampDuration(input.duration_minutes),
      recurrence: input.recurrence,
      status: 'pending',
      points_earned: 0,
    })
    .select('id')
    .single();
  if (error || !data) return { ok: false, error: 'The task could not be saved.' };

  return {
    ok: true,
    summary: `Added “${input.title.trim()}” for ${friendlyDate(date, today)}${time ? ` at ${time}` : ''}.`,
    href: `/goals/${goalId}`,
  };
}

async function runRescheduleTask(db: Db, userId: string, today: string, input: z.infer<typeof rescheduleTaskInput>): Promise<ActionResult> {
  const { data: task } = await db
    .from('tasks')
    .select('id, title, status, scheduled_date, scheduled_time, goal_id')
    .eq('id', input.task_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (!task) return { ok: false, error: 'That task no longer exists.' };
  if (task.status !== 'pending') return { ok: false, error: 'Only tasks that are still pending can be moved.' };

  const date = input.date ? clampDate(input.date, today, null) : (task.scheduled_date as string);
  const time = input.time ? normaliseTime(input.time) : normaliseTime(task.scheduled_time as string | null);
  if (input.time && !time) return { ok: false, error: 'The new time was not a valid time of day.' };

  const { error } = await db
    .from('tasks')
    .update({ scheduled_date: date, scheduled_time: time })
    .eq('id', task.id)
    .eq('user_id', userId);
  if (error) return { ok: false, error: 'The task could not be moved.' };

  return {
    ok: true,
    summary: `Moved “${task.title}” to ${friendlyDate(date, today)}${time ? ` at ${time}` : ''}.`,
    href: `/goals/${task.goal_id}`,
  };
}

const CATEGORY_COLOURS: Record<(typeof CATEGORIES)[number], string> = {
  fitness: '#FF6B6B',
  education: '#6C63FF',
  career: '#00D4FF',
  creative: '#A855F7',
  health: '#10B981',
  finance: '#FFD93D',
  social: '#EC4899',
  custom: '#8B5CF6',
};

async function runCreateGoal(db: Db, userId: string, today: string, input: z.infer<typeof createGoalInput>): Promise<ActionResult> {
  const target =
    input.target_date && /^\d{4}-\d{2}-\d{2}$/.test(input.target_date) && input.target_date >= today
      ? input.target_date
      : null;

  const { data: goal, error } = await db
    .from('goals')
    .insert({
      user_id: userId,
      title: input.title.trim().slice(0, 200),
      description: input.description?.trim() || null,
      category: input.category,
      color: CATEGORY_COLOURS[input.category],
      icon: 'target',
      target_date: target,
      status: 'active',
      progress_pct: 0,
    })
    .select('id')
    .single();
  if (error || !goal) return { ok: false, error: 'The goal could not be saved.' };

  const href = `/goals/${goal.id}`;
  if (!input.with_plan) return { ok: true, summary: `Created the goal “${input.title.trim()}”.`, href };

  try {
    const plan = await generatePlan(
      { title: input.title, description: input.description ?? undefined, target_date: target ?? undefined },
      { today, userId },
    );
    const { error: taskError } = await db.from('tasks').insert(
      plan.object.tasks.map((task) => ({
        user_id: userId,
        goal_id: goal.id,
        title: task.title,
        description: task.description,
        scheduled_date: task.scheduled_date,
        scheduled_time: task.scheduled_time,
        duration_minutes: task.duration_minutes,
        recurrence: task.recurrence,
        status: 'pending',
        points_earned: 0,
      })),
    );
    if (taskError) throw taskError;
    await db.from('goals').update({ ai_generated_plan: plan.object }).eq('id', goal.id).eq('user_id', userId);
    const count = plan.object.tasks.length;
    return {
      ok: true,
      summary: `Created “${input.title.trim()}” with ${count} starting ${count === 1 ? 'task' : 'tasks'}.`,
      href,
    };
  } catch {
    return {
      ok: true,
      summary: `Created “${input.title.trim()}”. The schedule could not be generated — add tasks from the goal page.`,
      href,
    };
  }
}

export async function executeAction(
  db: Db,
  userId: string,
  today: string,
  name: CoachActionName,
  rawInput: unknown,
): Promise<ActionResult> {
  const parsed = ACTION_SCHEMAS[name].safeParse(rawInput);
  if (!parsed.success) return { ok: false, error: 'This suggestion was malformed, so nothing was changed.' };

  switch (name) {
    case 'createTask':
      return runCreateTask(db, userId, today, parsed.data as z.infer<typeof createTaskInput>);
    case 'rescheduleTask':
      return runRescheduleTask(db, userId, today, parsed.data as z.infer<typeof rescheduleTaskInput>);
    case 'createGoal':
      return runCreateGoal(db, userId, today, parsed.data as z.infer<typeof createGoalInput>);
  }
}

/** One line per action for replaying history to the model. */
export function describeStoredAction(action: StoredAction) {
  const input = JSON.stringify(action.input);
  const outcome =
    action.status === 'done'
      ? `confirmed — ${action.summary ?? 'done'}`
      : action.status === 'declined'
        ? 'declined by the user'
        : action.status === 'failed'
          ? `failed — ${action.summary ?? 'not applied'}`
          : action.status === 'running'
            ? 'being applied'
            : 'not answered yet';
  return `[proposed ${action.name} ${input}: ${outcome}]`;
}
