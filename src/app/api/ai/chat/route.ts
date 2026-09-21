import { NextResponse } from 'next/server';
import { coachChat, detectSkipPatterns } from '@/lib/ai/coach';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited, loadContext, messageSchema } from '../_utils';

export async function POST(request: Request) {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const body = await request.json().catch(() => null);
  const parsed = messageSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'message must be 1–4000 characters' }, { status: 400 });
  const rateError = limited(auth.user.id, 'chat', RATE_LIMITS.aiChat);
  if (rateError) return rateError;
  const context = await loadContext(auth.supabase, auth.user.id);
  try {
    await auth.supabase.from('coach_messages').insert({ user_id: auth.user.id, role: 'user', content: parsed.data.message, context });
    const result = await coachChat(parsed.data.message, context);
    const patterns = detectSkipPatterns(context.tasks);
    const { data: assistant } = await auth.supabase.from('coach_messages').insert({
      user_id: auth.user.id, role: 'assistant', content: result.text,
      context: { provider: result.provider, patterns },
    }).select().single();
    return NextResponse.json({ message: assistant ?? { role: 'assistant', content: result.text }, provider: result.provider, patterns });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'AI coach unavailable' }, { status: 503 });
  }
}