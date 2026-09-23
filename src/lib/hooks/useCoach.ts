'use client';

import { useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type { CoachMessage, CoachStreamEvent, SkipPatternAlert } from '@/types/coach';

/** Pulls complete `data: {...}\n\n` frames out of a rolling SSE buffer. */
function drainFrames(buffer: string): { events: CoachStreamEvent[]; rest: string } {
  const events: CoachStreamEvent[] = [];
  let rest = buffer;
  let boundary = rest.indexOf('\n\n');

  while (boundary !== -1) {
    const line = rest
      .slice(0, boundary)
      .split('\n')
      .find((candidate) => candidate.startsWith('data: '));
    rest = rest.slice(boundary + 2);
    if (line) {
      try {
        events.push(JSON.parse(line.slice(6)) as CoachStreamEvent);
      } catch {
        // A truncated frame is not worth failing the whole reply over.
      }
    }
    boundary = rest.indexOf('\n\n');
  }

  return { events, rest };
}

export function useCoach() {
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [patterns, setPatterns] = useState<SkipPatternAlert[]>([]);
  const [error, setError] = useState<string | null>(null);
  const supabase = createClient();
  const { user, setUser } = useAuthStore();

  // Bounded: a stuck Web Lock in supabase-js used to leave this awaiting
  // forever, stranding the caller's loading flag. See resolveUserFast.
  const getEffectiveUser = useCallback(async () => {
    if (user) return user;
    const authUser = await resolveUserFast(supabase);
    if (authUser) setUser(authUser);
    return authUser;
  }, [supabase, user, setUser]);

  const fetchMessages = useCallback(async () => {
    const currentUser = await getEffectiveUser();
    if (!currentUser) return;
    setIsLoading(true);
    try {
      const { data, error: queryError } = await supabase
        .from('coach_messages')
        .select('*')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: true });

      if (queryError) throw queryError;
      setMessages(data as CoachMessage[]);
    } catch (err) {
      console.error('Error fetching coach messages:', err);
    } finally {
      setIsLoading(false);
    }
  }, [getEffectiveUser, supabase]);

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

  const sendMessage = useCallback(
    async (content: string) => {
      const currentUser = await getEffectiveUser();
      if (!currentUser) return;

      const tempUserMsg: CoachMessage = {
        id: `temp-${Date.now()}`,
        user_id: currentUser.id,
        role: 'user',
        content,
        context: null,
        created_at: new Date().toISOString(),
      };

      setMessages((prev) => [...prev, tempUserMsg]);
      setIsTyping(true);
      setError(null);
      setStreamingText('');

      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: content }),
        });

        if (!res.ok || !res.body) {
          const payload = await res.json().catch(() => ({}));
          throw new Error(payload.error ?? 'Failed to send message');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';
        let streamError: string | null = null;

        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { events, rest } = drainFrames(buffer);
          buffer = rest;

          for (const event of events) {
            if (event.type === 'meta') {
              setPatterns(event.patterns);
            } else if (event.type === 'delta') {
              accumulated += event.text;
              setStreamingText(accumulated);
            } else if (event.type === 'error') {
              streamError = event.error;
            }
          }
        }

        if (streamError) throw new Error(streamError);

        // The stored rows replace both the optimistic user message and the
        // streamed text, so ids and timestamps come from the database.
        await fetchMessages();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to reach the coach';
        setError(message);
        console.error('Error sending message:', err);
      } finally {
        setIsTyping(false);
        setStreamingText('');
      }
    },
    [fetchMessages, getEffectiveUser],
  );

  return {
    messages,
    isTyping,
    isLoading,
    streamingText,
    patterns,
    error,
    sendMessage,
    fetchMessages,
    fetchPatterns,
  };
}
