import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { checkRateLimit, type RateLimitConfig } from '@/lib/utils/rate-limit';

export const messageSchema = z.object({
  message: z.string().trim().min(1).max(4000),
});

export async function authenticatedRequest() {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data?.user) {
      return { response: NextResponse.json({ error: 'Authentication required' }, { status: 401 }) };
    }
    return { supabase, user: data.user };
  } catch (err) {
    return {
      response: NextResponse.json(
        { error: err instanceof Error ? err.message : 'Authentication service unavailable' },
        { status: 500 }
      ),
    };
  }
}

export function limited(userId: string, name: string, config: RateLimitConfig) {
  const result = checkRateLimit(`${name}:${userId}`, config);
  if (!result.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded. Please try again later.', retryAfter: Math.ceil(result.resetIn / 1000) },
      { status: 429, headers: { 'Retry-After': String(Math.ceil(result.resetIn / 1000)) } },
    );
  }
  return null;
}

export async function loadContext(supabase: Awaited<ReturnType<typeof createClient>>, userId: string) {
  try {
    const [goals, tasks, stats, profile] = await Promise.all([
      supabase.from('goals').select('*').eq('user_id', userId).eq('status', 'active'),
      supabase.from('tasks').select('*').eq('user_id', userId).gte('scheduled_date', new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)).order('scheduled_date'),
      supabase.from('user_stats').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('profiles').select('coaching_tone').eq('id', userId).maybeSingle(),
    ]);
    return {
      goals: goals.data ?? [],
      tasks: tasks.data ?? [],
      stats: stats.data ?? {},
      tone: profile.data?.coaching_tone ?? 'balanced',
    };
  } catch {
    return {
      goals: [],
      tasks: [],
      stats: {},
      tone: 'balanced',
    };
  }
}
