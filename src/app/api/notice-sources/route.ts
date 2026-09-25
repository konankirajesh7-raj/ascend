import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { BlockedUrlError, assertPublicUrl } from '@/lib/noticeboard/guard';
import { checkSource, type NoticeSource } from '@/lib/noticeboard/check';
import { createAdminClient } from '@/lib/supabase/admin';

export const maxDuration = 30;

const ADD_LIMIT: RateLimitConfig = { maxRequests: 10, windowMs: 60 * 60 * 1000 };
const bodySchema = z.object({
  url: z.string().trim().min(4).max(500),
  label: z.string().trim().max(80).optional(),
});

/**
 * Starts watching a notice board: checks the address is a public https page,
 * saves it, and takes the first look (which only records what is already
 * there — nothing is imported yet).
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Paste the address of your college notices page.' }, { status: 400 });

    const limit = rateLimit(user.id, 'notice-sources', ADD_LIMIT);
    if (limit.blocked) return limit.blocked;

    // "college.ac.in/notices" is what people paste; the scheme is implied.
    const typed = /^[a-z]+:\/\//i.test(parsed.data.url) ? parsed.data.url : `https://${parsed.data.url}`;
    let url: URL;
    try {
      url = await assertPublicUrl(typed);
    } catch (error) {
      return NextResponse.json({ error: error instanceof BlockedUrlError ? error.message : 'That address cannot be used.' }, { status: 400 });
    }
    url.hash = '';

    const { data: source, error } = await supabase
      .from('notice_sources')
      .insert({ user_id: user.id, url: url.href, label: parsed.data.label || url.hostname.replace(/^www\./, '') })
      .select('id, user_id, url, label, enabled, baseline_done, last_checked_at, last_status, imported_count')
      .single();
    if (error || !source) {
      if (error?.code === '23505') return NextResponse.json({ error: 'You are already watching that page.' }, { status: 409 });
      if (error?.message?.includes('notice_sources_limit')) return NextResponse.json({ error: 'You can watch up to three notice boards.' }, { status: 400 });
      console.error('[notice-sources] insert failed:', error?.message);
      return NextResponse.json({ error: 'That board could not be saved. Try again.' }, { status: 500 });
    }

    // The first look is quick (no AI): it only records the notices already there.
    const result = await checkSource(supabase, source as NoticeSource, { maxImports: 0, statusDb: createAdminClient() });
    return NextResponse.json(
      { source: { ...source, last_status: result.status, baseline_done: true, last_checked_at: new Date().toISOString() }, result },
      { headers: limit.headers },
    );
  } catch (error) {
    console.error('[notice-sources]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
