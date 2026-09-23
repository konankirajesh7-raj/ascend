import { NextResponse } from 'next/server';
import { detectSkipPatterns, streamCoachChat } from '@/lib/ai/coach';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import type { CoachMessage, CoachStreamEvent } from '@/types/coach';
import { authenticatedRequest, loadContext, loadHistory, messageSchema, rateLimit } from '../_utils';

const encoder = new TextEncoder();

function frame(event: CoachStreamEvent) {
  return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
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

    const parsed = messageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Message must be between 1 and 4000 characters' }, { status: 400 });
    }

    const limit = rateLimit(auth.user.id, 'chat', RATE_LIMITS.aiChat);
    if (limit.blocked) return limit.blocked;

    // History is read before the new message is stored so this turn is not duplicated.
    const [context, history] = await Promise.all([
      loadContext(auth.supabase, auth.user.id),
      loadHistory(auth.supabase, auth.user.id, 10),
    ]);
    const patterns = detectSkipPatterns(context.tasks);

    // The full goals/tasks/stats blob would bloat this table on every turn; the
    // tone is the only part of the context worth replaying for a user message.
    await auth.supabase.from('coach_messages').insert({
      user_id: auth.user.id,
      role: 'user',
      content: parsed.data.message,
      context: { tone: context.tone },
    });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(frame({ type: 'meta', patterns }));
        let full = '';
        try {
          const replies = streamCoachChat(parsed.data.message, { ...context, history });
          let step = await replies.next();
          while (!step.done) {
            full += step.value;
            controller.enqueue(frame({ type: 'delta', text: step.value }));
            step = await replies.next();
          }

          const { provider, usage } = step.value;
          const { data: assistant } = await auth.supabase
            .from('coach_messages')
            .insert({
              user_id: auth.user.id,
              role: 'assistant',
              content: full,
              context: { provider, usage: usage ?? null, patterns },
            })
            .select()
            .single();

          controller.enqueue(
            frame({
              type: 'done',
              provider,
              usage,
              message: (assistant as CoachMessage | null) ?? null,
            }),
          );
        } catch (error) {
          controller.enqueue(
            frame({
              type: 'error',
              error: error instanceof Error ? error.message : 'AI coach unavailable',
            }),
          );
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        ...limit.headers,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // Stops proxies that buffer by default from holding the tokens back.
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    );
  }
}
