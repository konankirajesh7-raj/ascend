'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Send, Sparkles, AlertTriangle, X, Square, RotateCcw } from 'lucide-react';
import { messageActions, messageText, useCoach, type CoachUIMessage } from '@/lib/hooks/useCoach';
import ActionCard from '@/components/coach/ActionCard';
import MessageBubble from '@/components/coach/MessageBubble';
import GlowButton from '@/components/ui/GlowButton';
import type { CoachMessage } from '@/types/coach';

interface ChatInterfaceProps {
  className?: string;
  initialPrompt?: string;
}

/** Enough to make the point without turning the banner into a wall. */
const VISIBLE_PATTERNS = 2;

export function ChatInterface({ className, initialPrompt }: ChatInterfaceProps) {
  const {
    messages,
    status,
    busy,
    isLoading,
    patterns,
    error,
    send,
    stop,
    retry,
    clearError,
    fetchMessages,
    fetchPatterns,
  } = useCoach();
  const [input, setInput] = useState(initialPrompt || '');
  const [patternsDismissed, setPatternsDismissed] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void fetchMessages();
    void fetchPatterns();
  }, [fetchMessages, fetchPatterns]);

  const lastText = messages.length ? messageText(messages[messages.length - 1]) : '';
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, lastText.length, status]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const content = input.trim();
    if (!content || busy) return;
    setInput('');
    send(content);
  };

  // Bubbles render stored rows; adapt the chat's messages to that shape so
  // live and stored replies share one component and one markdown path.
  const rows = useMemo(
    () =>
      messages.map((message: CoachUIMessage) => ({
        row: {
          id: message.id,
          user_id: '',
          role: message.role === 'user' ? 'user' : 'assistant',
          content: messageText(message),
          context: message.metadata?.partial ? { partial: true } : null,
          created_at: message.metadata?.createdAt ?? new Date().toISOString(),
        } satisfies CoachMessage,
        actions: message.role === 'assistant' ? messageActions(message) : [],
      })),
    [messages],
  );

  const last = rows[rows.length - 1]?.row;
  const streamingId = status === 'streaming' && last?.role === 'assistant' ? last.id : null;
  const waiting =
    status === 'submitted' ||
    (status === 'streaming' && !last?.content && !rows[rows.length - 1]?.actions.length);

  const shownPatterns = patterns.slice(0, VISIBLE_PATTERNS);
  const hiddenPatternCount = patterns.length - shownPatterns.length;
  const showPatterns = !patternsDismissed && shownPatterns.length > 0;

  const quickPrompts = [
    'How did I do today?',
    'Why am I falling behind on my fitness goal?',
    'Propose a better schedule for next week',
    'Be blunt: what is my worst habit?',
  ];

  return (
    <div
      className={`flex flex-col h-[calc(100dvh-9rem)] min-h-[26rem] md:h-[calc(100dvh-6rem)] max-w-4xl mx-auto overflow-hidden rounded-3xl border border-white/10 bg-[#0A192F]/80 backdrop-blur-xl shadow-2xl ${
        className || ''
      }`}
    >
      {/* Header */}
      <header className="flex items-center justify-between border-b border-white/10 px-6 py-4 bg-black/20">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#64FFDA]/15 p-2.5 text-[#64FFDA] ring-1 ring-[#64FFDA]/30">
            <Sparkles size={20} />
          </div>
          <div>
            <h1 className="font-semibold text-white tracking-wide">ASCEND Coach</h1>
            <p className="text-xs text-[#64FFDA]/80">
              Direct, data-grounded feedback with no sugar-coating
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/60">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>Active</span>
        </div>
      </header>

      {/* Messages list */}
      <main className="flex-1 space-y-4 overflow-y-auto p-5 md:p-6">
        {isLoading && rows.length === 0 && (
          <div className="flex items-center justify-center py-12 text-sm text-white/50">
            <div className="flex items-center gap-2">
              <Bot className="animate-spin text-[#64FFDA]" size={18} />
              <span>Connecting with your coach...</span>
            </div>
          </div>
        )}

        {!isLoading && rows.length === 0 && (
          <div className="mx-auto mt-12 max-w-md text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#64FFDA]/10 text-[#64FFDA]">
              <Bot size={32} />
            </div>
            <h2 className="text-lg font-semibold text-white">Your Personal Accountability Coach</h2>
            <p className="mt-1 text-xs text-white/60 leading-relaxed">
              I track what you planned against what you actually completed. Ask for an honest review,
              or let me analyze why certain tasks keep slipping.
            </p>

            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {quickPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setInput('');
                    send(prompt);
                  }}
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:border-[#64FFDA]/40 hover:bg-[#64FFDA]/10 hover:text-white transition-all disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {rows.map(({ row, actions }) => (
          <div key={row.id}>
            {row.content ? (
              <MessageBubble message={row} streaming={row.id === streamingId} />
            ) : null}
            {actions.map((action) => (
              <ActionCard
                key={action.toolCallId}
                messageId={row.id}
                action={action}
                disabled={row.id === streamingId}
              />
            ))}
          </div>
        ))}

        {waiting && (
          <div className="flex items-center gap-2 text-xs text-[#64FFDA] bg-[#64FFDA]/10 border border-[#64FFDA]/20 rounded-2xl px-4 py-2.5 w-fit">
            <span className="flex gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce [animation-delay:0.2s]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce [animation-delay:0.4s]" />
            </span>
            <span>Coach is reading your week...</span>
          </div>
        )}

        <div ref={endRef} />
      </main>

      {/* Repeated-skip banner: the patterns the coach is already tracking */}
      {showPatterns && (
        <div className="border-t border-amber-500/20 bg-amber-500/10 px-5 py-3 text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1 text-xs leading-relaxed">
              <p className="font-semibold text-amber-300">What keeps slipping</p>
              <ul className="mt-1 space-y-1">
                {shownPatterns.map((pattern) => (
                  <li key={`${pattern.kind}:${pattern.key}`}>{pattern.message}</li>
                ))}
              </ul>
              {hiddenPatternCount > 0 && (
                <p className="mt-1 text-amber-200/70">
                  {hiddenPatternCount} more {hiddenPatternCount === 1 ? 'pattern' : 'patterns'} in
                  your last 7 days.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPatternsDismissed(true)}
              className="rounded p-1 text-amber-300/70 hover:text-amber-100"
              aria-label="Dismiss pattern alert"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Error banner — always with a way forward */}
      {error && !busy && (
        <div
          role="alert"
          className="flex items-center gap-2 border-t border-red-500/20 bg-red-500/10 px-5 py-2.5 text-xs text-red-200"
        >
          <AlertTriangle size={14} className="flex-shrink-0 text-red-400" />
          <span className="min-w-0 flex-1">{error}</span>
          <button
            type="button"
            onClick={retry}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-300/30 px-3 font-medium text-red-100 hover:bg-red-500/20"
          >
            <RotateCcw size={12} /> Retry
          </button>
          <button
            type="button"
            onClick={clearError}
            className="rounded p-1.5 text-red-300/70 hover:text-red-100"
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Input form */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/10 bg-black/30 p-4"
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask for feedback, report a blocker, or check your streak..."
          maxLength={4000}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#64FFDA]/50 focus:ring-1 focus:ring-[#64FFDA]/30"
        />
        {busy ? (
          <button
            type="button"
            onClick={() => stop()}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-medium text-white hover:bg-white/15"
            aria-label="Stop the reply"
          >
            <Square size={14} className="fill-current" /> Stop
          </button>
        ) : (
          <GlowButton
            type="submit"
            disabled={!input.trim()}
            className="px-5 py-3"
            glowColor="rgba(100, 255, 218, 0.3)"
            aria-label="Send message"
          >
            <Send size={16} />
          </GlowButton>
        )}
      </form>
    </div>
  );
}

export default ChatInterface;
