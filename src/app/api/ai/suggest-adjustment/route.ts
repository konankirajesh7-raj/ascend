import { NextResponse } from 'next/server';
import { detectSkipPatterns, suggestAdjustment } from '@/lib/ai/coach';
import { adjustmentProposalSchema, parseJsonResponse, reconcileChanges } from '@/lib/ai/adjustment';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import {
  aiErrorResponse,
  authenticatedRequest,
  consistencyPct,
  loadContext,
  rateLimit,
  rollupGoals,
  toTaskLines,
} from '../_utils';

export async function POST() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const limit = rateLimit(auth.user.id, 'adjustment', RATE_LIMITS.aiAdjustment);
    if (limit.blocked) return limit.blocked;

    const context = await loadContext(auth.supabase, auth.user.id);
    const patterns = detectSkipPatterns(context.tasks);

    try {
      const result = await suggestAdjustment({
        // Ids are included because the model has to reference real tasks.
        tasks: context.tasks.map((task) => ({
          task_id: task.id,
          title: task.title,
          goal: context.goals.find((goal) => goal.id === task.goal_id)?.title ?? null,
          scheduled_date: task.scheduled_date,
          scheduled_time: task.scheduled_time,
          duration_minutes: task.duration_minutes,
          status: task.status,
          skip_reason: task.skip_reason,
        })),
        task_summary: toTaskLines(context.tasks, context.goals),
        per_goal: rollupGoals(context.goals, context.tasks),
        consistency_pct: consistencyPct(context.tasks),
        skip_patterns: patterns.map((pattern) => pattern.message),
      });

      const parsed = adjustmentProposalSchema.safeParse(parseJsonResponse(result.text));
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: 'The coach returned a proposal that could not be read.',
            raw: result.text,
            provider: result.provider,
          },
          { status: 502 },
        );
      }

      const changes = reconcileChanges(parsed.data.changes, context.tasks);
      return NextResponse.json(
        {
          proposal: { ...parsed.data, changes },
          patterns,
          provider: result.provider,
          usage: result.usage,
        },
        { headers: limit.headers },
      );
    } catch (error) {
      return aiErrorResponse(error, 'Adjustment proposal unavailable');
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    );
  }
}
