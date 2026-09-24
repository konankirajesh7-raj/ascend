'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type { CoachMessage, SkipPatternAlert } from '@/types/coach';
import { isActionName, type StoredAction } from '@/lib/ai/actionTypes';

export type CoachUIMessage = UIMessage<{
  createdAt?: string;
  partial?: boolean;
  /** Stored proposals and their outcomes, for replies loaded from history. */
  actions?: StoredAction[];
}>;

/** Enough scroll-back to be useful without loading a year of chat on every visit. */
const HISTORY_LIMIT = 100;

export function messageText(message: UIMessage) {
  return message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
}

function toUIMessage(row: CoachMessage): CoachUIMessage {
  const stored = row.context?.actions;
  return {
    id: row.id,
    role: row.role === 'user' ? 'user' : 'assistant',
    parts: [{ type: 'text', text: row.content }],
    metadata: {
      createdAt: row.created_at,
      partial: row.context?.partial === true,
      actions: Array.isArray(stored) ? (stored as StoredAction[]) : undefined,
    },
  };
}

/**
 * The proposals in a reply: from the stored outcome for history, or from the
 * live tool-call parts while the reply is new.
 */
export function messageActions(message: CoachUIMessage): StoredAction[] {
  if (message.metadata?.actions) return message.metadata.actions;
  const actions: StoredAction[] = [];
  for (const part of message.parts) {
    if (!isToolUIPart(part)) continue;
    const name = getToolName(part);
    if (!isActionName(name) || part.state !== 'input-available') continue;
    actions.push({ toolCallId: part.toolCallId, name, input: part.input, status: 'proposed' });
  }
  return actions;
}

/**
 * One sentence for the error banner. The transport surfaces a failed response
 * as an Error whose message is the response body (with its status on
 * `statusCode`); a reply cut off mid-stream arrives with the server's own
 * sentence. Raw platform pages, JSON and stack text never reach the user.
 */
function parseBody(text: string): { error?: unknown; retryAfter?: unknown } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as { error?: unknown; retryAfter?: unknown }) : null;
  } catch {
    return null;
  }
}

export function readableError(error: Error | undefined): string | null {
  if (!error) return null;
  const status = (error as { statusCode?: unknown }).statusCode;
  const body = parseBody(error.message);

  if (status === 429) {
    const seconds = Number(body?.retryAfter);
    return seconds > 0
      ? `You've reached the limit for now. Try again in about ${Math.max(1, Math.ceil(seconds / 60))} min.`
      : "You've reached the limit for now. Try again a little later.";
  }
  if (body && typeof body.error === 'string') return body.error;
  if (typeof status === 'number') {
    return status >= 500 ? 'The coach hit a server problem. Tap Retry.' : 'The coach could not answer that. Tap Retry.';
  }
  if (/failed to fetch|networkerror|load failed/i.test(error.message)) {
    return 'You seem to be offline. Check your connection, then tap Retry.';
  }
  return error.message || 'The coach could not answer. Tap Retry.';
}

export function useCoach() {
  const supabase = useMemo(() => createClient(), []);
  const { user, setUser } = useAuthStore();
  const [isLoading, setIsLoading] = useState(true);
  const [patterns, setPatterns] = useState<SkipPatternAlert[]>([]);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<CoachUIMessage>({
        api: '/api/ai/chat',
        // Only the newest question goes up; the server replays history from the
        // database, so the request stays small however long the chat gets.
        prepareSendMessagesRequest: ({ messages, trigger }) => {
          const lastUser = [...messages].reverse().find((message) => message.role === 'user');
          return {
            body: {
              text: lastUser ? messageText(lastUser) : '',
              messageId: lastUser?.id,
              trigger,
            },
          };
        },
      }),
    [],
  );

  const chat = useChat<CoachUIMessage>({
    transport,
    experimental_throttle: 50,
    // UUIDs, so the server can store the question under the same id and a
    // later history load recognises it instead of showing it twice.
    generateId: () => crypto.randomUUID(),
  });
  const { setMessages, stop, sendMessage, regenerate } = chat;

  // Leaving the page must not leave a reply streaming into nowhere.
  const stopRef = useRef(stop);
  useEffect(() => {
    stopRef.current = stop;
  }, [stop]);
  useEffect(() => () => void stopRef.current(), []);

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  // History is loaded once per user. Re-running it later (e.g. when the auth
  // store fills in) would overwrite a conversation that is already under way.
  const loadedFor = useRef<string | null>(null);

  const fetchMessages = useCallback(async () => {
    setIsLoading(true);
    try {
      const currentUser = await getEffectiveUser();
      if (!currentUser || loadedFor.current === currentUser.id) return;
      loadedFor.current = currentUser.id;
      const { data, error } = await supabase
        .from('coach_messages')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false })
        .limit(HISTORY_LIMIT);
      if (error) throw error;
      const history = ((data ?? []) as CoachMessage[]).reverse().map(toUIMessage);
      // Anything typed while history was loading stays after it.
      setMessages((current) => [...history, ...current.filter((m) => !history.some((h) => h.id === m.id))]);
    } catch (err) {
      loadedFor.current = null;
      console.error('Error fetching coach messages:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getEffectiveUser, setMessages, supabase]);

  /** Reads skip patterns without spending one of the user's chat messages. */
  const fetchPatterns = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/patterns');
      if (!res.ok) return;
      const payload = (await res.json()) as { patterns?: SkipPatternAlert[] };
      setPatterns(payload.patterns ?? []);
    } catch {
      // The banner is supplementary; a failure here must stay silent.
    }
  }, []);

  const send = useCallback(
    (text: string) => {
      const content = text.trim();
      if (!content) return;
      void sendMessage({
        text: content,
        metadata: { createdAt: new Date().toISOString() },
      });
    },
    [sendMessage],
  );

  const retry = useCallback(() => void regenerate(), [regenerate]);

  const busy = chat.status === 'submitted' || chat.status === 'streaming';

  return {
    messages: chat.messages,
    status: chat.status,
    busy,
    isLoading,
    patterns,
    error: readableError(chat.error),
    send,
    stop,
    retry,
    clearError: chat.clearError,
    fetchMessages,
    fetchPatterns,
  };
}
