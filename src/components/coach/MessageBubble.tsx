'use client';

import { Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import Markdown from '@/components/coach/Markdown';
import type { CoachMessage } from '@/types/coach';

interface MessageBubbleProps {
  message: CoachMessage;
  /** True while tokens are still arriving — shows a caret, hides the copy action. */
  streaming?: boolean;
}

export function MessageBubble({ message, streaming = false }: MessageBubbleProps) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Failed to copy');
    }
  };

  const formattedTime = new Date(message.created_at).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <div className={`flex w-full ${isUser ? 'justify-end' : 'justify-start'} mb-3`}>
      <div
        className={`group relative max-w-[85%] md:max-w-[75%] rounded-2xl px-4 py-3 text-sm transition-all duration-200 ${
          isUser
            ? 'bg-[#6C63FF]/20 border border-[#6C63FF]/30 text-white rounded-br-none shadow-[0_4px_20px_rgba(108,99,255,0.15)]'
            : 'bg-[#64FFDA]/10 border border-[#64FFDA]/25 text-[#d7fff6] rounded-bl-none shadow-[0_4px_20px_rgba(100,255,218,0.1)]'
        }`}
      >
        {/* Role indicator label */}
        <div className="flex items-center justify-between gap-4 mb-1 text-[11px] font-medium opacity-60">
          <span>{isUser ? 'You' : 'Ascend Coach'}</span>
          <span>{streaming ? 'now' : formattedTime}</span>
        </div>

        {/* Message content — user text stays literal so it can never inject markup */}
        {isUser ? (
          <div className="whitespace-pre-wrap leading-relaxed break-words font-sans">
            {message.content}
          </div>
        ) : (
          <div className="break-words font-sans">
            <Markdown content={message.content} />
            {streaming && (
              <span className="ml-0.5 inline-block h-3.5 w-[2px] animate-pulse bg-[#64FFDA] align-middle" />
            )}
          </div>
        )}

        {/* Copy action on hover / touch */}
        {!streaming && (
          <div className="mt-2 flex items-center justify-end gap-2 text-[10px] transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 rounded bg-black/30 px-2 py-0.5 text-white/70 hover:text-white"
              aria-label="Copy message"
            >
              {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default MessageBubble;
