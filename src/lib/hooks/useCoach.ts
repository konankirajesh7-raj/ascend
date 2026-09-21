'use client';

import { useState, useCallback } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuthStore } from '@/stores/authStore';
import type { CoachMessage } from '@/types/coach';

export function useCoach() {
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supabase = createClient();
  const { user } = useAuthStore();

  const fetchMessages = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('coach_messages')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true });

      if (error) throw error;
      setMessages(data as CoachMessage[]);
    } catch (err) {
      console.error('Error fetching coach messages:', err);
    } finally {
      setIsLoading(false);
    }
  }, [user, supabase]);

  const sendMessage = async (content: string) => {
    if (!user) return;
    
    const tempUserMsg: CoachMessage = {
      id: `temp-${Date.now()}`,
      user_id: user.id,
      role: 'user',
      content,
      context: null,
      created_at: new Date().toISOString()
    };
    
    setMessages(prev => [...prev, tempUserMsg]);
    setIsTyping(true);
    setError(null);
    
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: content })
      });
      
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error ?? 'Failed to send message');
      
      // Assume API handled DB insertion for both or we re-fetch
      await fetchMessages();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach the coach';
      setError(message);
      console.error('Error sending message:', err);
      setIsTyping(false);
    } finally {
      setIsTyping(false);
    }
  };

  return { messages, isTyping, isLoading, error, sendMessage, fetchMessages };
}
