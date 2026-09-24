import { NextResponse } from 'next/server';
import {
  createUIMessageStreamResponse,
  getToolName,
  isStepCount,
  isToolUIPart,
  toUIMessageStream,
  type ModelMessage,
  type UIMessage,
} from 'ai';
import { z } from 'zod';
import { buildCoachSystem } from '@/lib/ai/coach';
import { coachTools, isActionName, type StoredAction } from '@/lib/ai/coachActions';
import { aiFailure, openStream, type StreamSettled } from '@/lib/ai/run';
import { getLocalTime } from '@/lib/notifications/time';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, bounded, loadContext, loadHistory, rateLimit, type AIContext } from '../_utils';

// Generous ceiling: the reply itself is capped at 90s inside openStream.
export const maxDuration = 120;

/**
 * The client sends only the newest message — history is read from the
 * database, so a tampered client cannot put words in the coach's mouth.
 */
const bodySchema = z.object({
  text: z.string().trim().min(1).max(4000),
  messageId: z.string().max(100).optional(),
  trigger: z.enum(['submit-message', 'regenerate-message']).default('submit-message'),
});

const HISTORY_TURNS = 12;

const emptyContext: AIContext = { goals: [], tasks: [], stats: {}, tone: 'balanced', timezone: 'UTC' };

function textOf(message: UIMessage) {
  return message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join('')
    .trim();
}

/** Write proposals in this reply, stored so the confirm cards survive a reload. */
function proposedActions(message: UIMessage): StoredAction[] {
  const actions: StoredAction[] = [];
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue;
    const name = getToolName(part);
    if (!isActionName(name) || part.state !== 'input-available') continue;
    actions.push({ toolCallId: part.toolCallId, name, input: part.input, status: 'proposed' });
  }
  return actions;
}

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
    if (!parsed.success) {
      return NextResponse.json({ error: 'Message must be between 1 and 4000 characters' }, { status: 400 });
    }
    const { text, trigger } = parsed.data;

    const limit = rateLimit(user.id, 'chat', RATE_LIMITS.aiChat);
    if (limit.blocked) return limit.blocked;

    // Context only enriches the reply — a slow database costs detail, not the answer.
    const [context, stored] = await Promise.all([
      bounded(loadContext(supabase, user.id), 4_000, emptyContext),
      bounded(loadHistory(supabase, user.id, HISTORY_TURNS), 3_000, []),
    ]);

    // A retry answers the same question again: drop the old attempt (and the
    // question itself, re-added below) so the model does not see it twice.
    const history = [...stored];
    if (trigger === 'regenerate-message') {
      while (history.length && history[history.length - 1].role !== 'user') history.pop();
      if (history.length && history[history.length - 1].content.trim() === text) history.pop();
      await bounded(supabase.rpc('discard_last_coach_reply'), 3_000, null);
    } else {
      // Kept short and awaited so the question survives even if the reply fails.
      await bounded(
        supabase.from('coach_messages').insert({
          user_id: user.id,
          role: 'user',
          content: text,
          context: { tone: context.tone },
        }),
        3_000,
        null,
      );
    }

    const messages: ModelMessage[] = [
      ...history
        .filter((turn) => turn.content.trim())
        .map((turn): ModelMessage =>
          turn.role === 'user'
            ? { role: 'user', content: turn.content }
            : { role: 'assistant', content: turn.content },
        ),
      { role: 'user', content: text },
    ];

    let settled: StreamSettled | null = null;
    let opened;
    try {
      opened = await openStream({
        feature: 'coach.chat',
        userId: user.id,
        system: buildCoachSystem({
          ...context,
          today: getLocalTime(new Date(), context.timezone).date,
        }),
        messages,
        tools: coachTools(supabase, user.id),
        // Room for a lookup (findTasks) before the answer; proposals end the turn.
        stopWhen: isStepCount(4),
        abortSignal: request.signal,
        onSettled: (info) => {
          settled = info;
        },
      });
    } catch (error) {
      limit.refund();
      const failure = aiFailure(error);
      return NextResponse.json({ error: failure.message }, { status: failure.status });
    }

    const replyId = crypto.randomUUID();
    const userMessage: UIMessage = {
      id: parsed.data.messageId ?? crypto.randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text }],
    };

    const stream = toUIMessageStream({
      stream: opened.stream,
      originalMessages: [userMessage],
      generateMessageId: () => replyId,
      sendReasoning: false,
      onError: (error) => {
        console.error('[coach] stream failed mid-reply:', error);
        return 'The reply was cut off. Tap Retry to ask again.';
      },
      onEnd: async ({ responseMessage, isAborted }) => {
        const reply = textOf(responseMessage);
        const actions = proposedActions(responseMessage);
        if (!reply && !actions.length) return;
        const info = settled as StreamSettled | null;
        const { error } = await supabase.from('coach_messages').insert({
          id: replyId,
          user_id: user.id,
          role: 'assistant',
          content: reply,
          context: {
            provider: opened.provider,
            model: opened.model,
            usage: info?.usage ?? null,
            partial: isAborted || info?.ok === false,
            actions,
          },
        });
        if (error) console.error('[coach] could not save reply:', error.message);
      },
    });

    return createUIMessageStreamResponse({ stream, headers: limit.headers });
  } catch (error) {
    console.error('[coach] chat route failed:', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
