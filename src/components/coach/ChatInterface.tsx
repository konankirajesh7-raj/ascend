'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { Bot, Send, Sparkles, AlertTriangle } from 'lucide-react';
import { useCoach } from '@/lib/hooks/useCoach';
import MessageBubble from '@/components/coach/MessageBubble';
import GlowButton from '@/components/ui/GlowButton';

interface ChatInterfaceProps {
  className?: string;
  initialPrompt?: string;
}

export function ChatInterface({ className, initialPrompt }: ChatInterfaceProps) {
  const { messages, isTyping, isLoading, error, sendMessage, fetchMessages } = useCoach();
  const [input, setInput] = useState(initialPrompt || '');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void fetchMessages();
  }, [fetchMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const content = input.trim();
    if (!content || isTyping) return;
    setInput('');
    await sendMessage(content);
  };

  const quickPrompts = [
    'How did I do today?',
    'Why am I falling behind on my fitness goal?',
    'Propose a better schedule for next week',
    'Be blunt: what is my worst habit?',
  ];

  return (
    <div
      className={`flex flex-col h-[calc(100vh-6rem)] max-w-4xl mx-auto overflow-hidden rounded-3xl border border-white/10 bg-[#0A192F]/80 backdrop-blur-xl shadow-2xl ${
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
        {isLoading && (
          <div className="flex items-center justify-center py-12 text-sm text-white/50">
            <div className="flex items-center gap-2">
              <Bot className="animate-spin text-[#64FFDA]" size={18} />
              <span>Connecting with your coach...</span>
            </div>
          </div>
        )}

        {!isLoading && messages.length === 0 && (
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
                  disabled={isTyping}
                  onClick={async () => {
                    setInput('');
                    await sendMessage(prompt);
                  }}
                  className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:border-[#64FFDA]/40 hover:bg-[#64FFDA]/10 hover:text-white transition-all disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}

        {isTyping && (
          <div className="flex items-center gap-2 text-xs text-[#64FFDA] bg-[#64FFDA]/10 border border-[#64FFDA]/20 rounded-2xl px-4 py-2.5 w-fit">
            <span className="flex gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce [animation-delay:0.2s]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#64FFDA] animate-bounce [animation-delay:0.4s]" />
            </span>
            <span>Coach is analyzing your progress...</span>
          </div>
        )}

        <div ref={endRef} />
      </main>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 border-t border-red-500/20 bg-red-500/10 px-5 py-2.5 text-xs text-red-200"
        >
          <AlertTriangle size={14} className="text-red-400" />
          <span>{error}</span>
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
        <GlowButton
          type="submit"
          disabled={!input.trim() || isTyping}
          className="px-5 py-3"
          glowColor="rgba(100, 255, 218, 0.3)"
        >
          <Send size={16} />
        </GlowButton>
      </form>
    </div>
  );
}

export default ChatInterface;
