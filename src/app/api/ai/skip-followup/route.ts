import { NextResponse } from 'next/server';
import { z } from 'zod';
import { detectSkipPatterns, skipFollowUpQuestion, type SkipPattern } from '@/lib/ai/coach';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import type { Task } from '@/types/tasks';
import { aiErrorResponse, authenticatedRequest, loadContext, rateLimit } from '../_utils';

const FOLLOWUP_LIMIT: RateLimitConfig = { maxRequests: 20, windowMs: 60 * 60 * 1000 };

const schema = z.object({
  taskId: z.string().uuid(),
  reason: z.string().trim().min(1).max(250),
});

/** The pattern this particular skip belongs to, strongest signal first. */
function matchPattern(patterns: SkipPattern[], task: Task, reason: string): SkipPattern | null {
  const slot = task.scheduled_time?.slice(0, 5);
  const normalised = reason.trim().toLowerCase();
  return (
    patterns.find((pattern) => pattern.kind === 'task' && pattern.key === task.title) ??
    patterns.find((pattern) => pattern.kind === 'time-slot' && slot && pattern.key === slot) ??
    patterns.find((pattern) => pattern.kind === 'reason' && pattern.key === normalised) ??
    null
  );
}

export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'A task id and a skip reason are required' }, { status: 400 });
    }

    const limit = rateLimit(auth.user.id, 'skip-followup', FOLLOWUP_LIMIT);
    if (limit.blocked) return limit.blocked;

    const context = await loadContext(auth.supabase, auth.user.id);
    let task = context.tasks.find((candidate) => candidate.id === parsed.data.taskId) ?? null;
    if (!task) {
      const { data } = await auth.supabase
        .from('tasks')
        .select('*')
        .eq('id', parsed.data.taskId)
        .eq('user_id', auth.user.id)
        .maybeSingle();
      task = (data as Task | null) ?? null;
    }
    if (!task) {
      return NextResponse.json({ error: 'Task not found' }, { status: 404 });
    }

    const pattern = matchPattern(detectSkipPatterns(context.tasks), task, parsed.data.reason);
    if (!pattern) {
      // One-off skips do not need a follow-up — that is just nagging.
      return NextResponse.json({ question: null, pattern: null }, { headers: limit.headers });
    }

    const question = await skipFollowUpQuestion(pattern, task, context.tone);
    return NextResponse.json({ question, pattern }, { headers: limit.headers });
  } catch (error) {
    return aiErrorResponse(error, 'Could not check this skip for a pattern');
  }
}
