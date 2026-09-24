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
import { coachTools, isActionName, signAction, type StoredAction } from '@/lib/ai/coachActions';
import { aiFailure, openStream, type StreamSettled } from '@/lib/ai/run';
import { getLocalTime } from '@/lib/notifications/time';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import {
  authenticatedRequest,
  bounded,
  loadContext,
  loadHistory,
  rateLimit,
  shouldRefund,
  type AIContext,
} from '../_utils';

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

/** The prompt asks for at most three; anything beyond that is not stored. */
const MAX_ACTIONS_PER_REPLY = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Write proposals in this reply, stored so the confirm cards survive a reload. */
function proposedActions(message: UIMessage): StoredAction[] {
  const actions: StoredAction[] = [];
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue;
    const name = getToolName(part);
    if (!isActionName(name) || part.state !== 'input-available') continue;
    actions.push({ toolCallId: part.toolCallId, name, input: part.input, status: 'proposed' });
  }
  return actions.slice(0, MAX_ACTIONS_PER_REPLY);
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

    // A retry answers the same question again — but only if that question is
    // the one on record. A question that never reached the database (sent
    // offline, or rate limited) is new: it is stored, and nothing is discarded.
    const history = [...stored];
    let retrying = false;
    if (trigger === 'regenerate-message') {
      retrying = await bounded(
        supabase.rpc('discard_last_coach_reply', { p_question: text }).then(({ data }) => data === true),
        3_000,
        false,
      );
    }
    if (retrying) {
      // Drop the old attempt and the question itself (re-added below).
      while (history.length && history[history.length - 1].role !== 'user') history.pop();
      if (history.length && history[history.length - 1].content.trim() === text) history.pop();
    } else {
      // Awaited (briefly) so the question survives even if the reply fails.
      // The client's id is reused so the chat can match the stored row.
      const messageId = parsed.data.messageId;
      await bounded(
        supabase.from('coach_messages').insert({
          ...(messageId && UUID.test(messageId) ? { id: messageId } : {}),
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
        silentTools: ['findTasks'],
        // Probing the whole chain must finish well inside maxDuration.
        deadlineMs: 50_000,
        abortSignal: request.signal,
        onSettled: (info) => {
          settled = info;
        },
      });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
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
        const actions = proposedActions(responseMessage).map((action) => signAction(replyId, action));
        if (!reply && !actions.length) return;
        const info = settled as StreamSettled | null;
        // Bounded: the stream does not close until this settles, and a slow
        // database must not leave the chat showing Stop after the reply ended.
        const saveError = await bounded(
          supabase.from('coach_messages').insert({
            id: replyId,
            user_id: user.id,
            role: 'assistant',
            content: reply,
            context: {
              provider: opened.provider,
              model: opened.model,
              usage: info?.usage ?? null,
              // A reply cut off before the model finished (Stop, a dropped
              // connection) never settles as ok — don't replay it as complete.
              partial: isAborted || info?.ok !== true,
              actions,
            },
          }).then(({ error }) => error?.message ?? null),
          5_000,
          'timed out after 5s',
        );
        if (saveError) console.error('[coach] could not save reply:', saveError);
      },
    });

    return createUIMessageStreamResponse({ stream, headers: limit.headers });
  } catch (error) {
    console.error('[coach] chat route failed:', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
