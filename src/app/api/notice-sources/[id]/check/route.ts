import { NextResponse } from 'next/server';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { autoPlanMany } from '@/lib/autoplan/run';
import { checkSource, type NoticeSource } from '@/lib/noticeboard/check';
import { createAdminClient } from '@/lib/supabase/admin';

// Up to two new notices are read with AI in this request.
export const maxDuration = 120;

const CHECK_LIMIT: RateLimitConfig = { maxRequests: 6, windowMs: 60 * 60 * 1000 };

/** "Check now": one visit to the board, importing up to two new notices. */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    const { data: source } = await supabase
      .from('notice_sources')
      .select('id, user_id, url, baseline_done, imported_count')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!source) return NextResponse.json({ error: 'That notice board was not found.' }, { status: 404 });

    const limit = rateLimit(user.id, 'notice-check', CHECK_LIMIT);
    if (limit.blocked) return limit.blocked;

    // 80 s of work, then the AI read is aborted: with the last fetch still in
    // flight that stays well inside maxDuration.
    const admin = createAdminClient();
    const result = await checkSource(supabase, source as NoticeSource, {
      maxImports: 2,
      deadline: Date.now() + 80_000,
      statusDb: admin,
    });

    // The same planner the cron uses (it needs the service role to commit).
    let status = result.status;
    if (result.imported.length) {
      const plan = await autoPlanMany(
        admin,
        user.id,
        result.imported.map((notice) => notice.circularId),
        { trusted: true, via: 'your college notice board' },
      );
      const tasks = plan.added.reduce((sum, notice) => sum + notice.tasks, 0);
      if (tasks) status = `${status} ${tasks} ${tasks === 1 ? 'task was' : 'tasks were'} added to your plan — open the notice to undo.`;
    }
    return NextResponse.json({ ...result, status }, { headers: limit.headers });
  } catch (error) {
    console.error('[notice-sources.check]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
