'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Send, Sparkles, AlertTriangle, X, Square, RotateCcw, Camera, Mic, Loader2 } from 'lucide-react';
import { messageActions, messageText, useCoach, type CoachUIMessage } from '@/lib/hooks/useCoach';
import ActionCard from '@/components/coach/ActionCard';
import MessageBubble from '@/components/coach/MessageBubble';
import GlowButton from '@/components/ui/GlowButton';
import { useSpeechInput } from '@/lib/hooks/useSpeechInput';
import { shrinkImage } from '@/lib/utils/imageShrink';
import { useCaptureStore } from '@/stores/captureStore';
import type { CoachMessage } from '@/types/coach';

interface ChatInterfaceProps {
  className?: string;
  initialPrompt?: string;
}

/** Enough to make the point without turning the banner into a wall. */
const VISIBLE_PATTERNS = 2;

/** The voice language chosen in the capture bar. */
function voiceLanguage(): 'en' | 'te' {
  try {
    return window.localStorage.getItem('ascend.voice-language') === 'te' ? 'te' : 'en';
  } catch {
    return 'en';
  }
}

type Attachment = { status: 'reading' } | { status: 'ready'; text: string };

/** The question plus what was read from the photo, within the chat's 4000 characters. */
function withPhoto(question: string, photo: string) {
  const ask = (question || 'Help me act on this.').slice(0, 800);
  return `${ask}\n\n📷 From my photo:\n${photo.slice(0, 3900 - ask.length)}`;
}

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
  const [photo, setPhoto] = useState<Attachment | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const showCapture = useCaptureStore((state) => state.show);

  // Voice fills the box; the student reads it back before sending.
  const speech = useSpeechInput({
    language: voiceLanguage(),
    onInterim: setInput,
    onDone: setInput,
    onError: setMediaError,
  });
  const listening = speech.status !== 'idle';

  const attach = async (file: File | undefined) => {
    if (!file) return;
    setMediaError(null);
    setPhoto({ status: 'reading' });
    try {
      const form = new FormData();
      form.append('image', await shrinkImage(file, 1800, 0.85), 'photo.jpg');
      const response = await fetch('/api/capture/read', { method: 'POST', body: form });
      const payload = (await response.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!response.ok || !payload.text) throw new Error(payload.error ?? 'That photo could not be read.');
      setPhoto({ status: 'ready', text: payload.text });
    } catch (err) {
      setPhoto(null);
      setMediaError(err instanceof Error ? err.message : 'That photo could not be read.');
    }
  };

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
    const question = input.trim();
    if (busy || listening || photo?.status === 'reading') return;
    if (!question && photo?.status !== 'ready') return;
    const content = photo?.status === 'ready' ? withPhoto(question, photo.text) : question;
    setInput('');
    setPhoto(null);
    setMediaError(null);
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

      {/* Attached photo / voice problems */}
      {(photo || mediaError) && (
        <div className="flex items-center gap-2 border-t border-white/10 bg-black/20 px-4 py-2 text-xs">
          {photo?.status === 'reading' && (
            <span className="inline-flex items-center gap-1.5 text-white/70">
              <Loader2 size={13} className="animate-spin text-[#64FFDA]" /> Reading your photo…
            </span>
          )}
          {photo?.status === 'ready' && (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[#64FFDA]">
              <Camera size={13} className="flex-shrink-0" />
              <span className="truncate">Photo read: “{photo.text.replace(/\s+/g, ' ').slice(0, 70)}…”</span>
            </span>
          )}
          {mediaError && <span className="min-w-0 flex-1 text-red-200">{mediaError}</span>}
          {photo?.status === 'ready' && (
            <button
              type="button"
              onClick={() => {
                // The sure way to tasks: the capture bar plans every item in the photo.
                showCapture('type', photo.text);
                setPhoto(null);
              }}
              className="ml-auto inline-flex min-h-9 flex-shrink-0 items-center gap-1 rounded-lg border border-[#64FFDA]/40 px-2.5 font-medium text-[#64FFDA] hover:bg-[#64FFDA]/10"
            >
              <Sparkles size={12} /> Make tasks
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setPhoto(null);
              setMediaError(null);
            }}
            className={`${photo?.status === 'ready' ? '' : 'ml-auto '}rounded p-1 text-white/50 hover:text-white`}
            aria-label="Remove attachment"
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
          ref={picker}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          className="hidden"
          onChange={(event) => {
            void attach(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => picker.current?.click()}
          disabled={busy || photo?.status === 'reading'}
          className="inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border border-white/10 text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-40"
          aria-label="Attach a photo"
        >
          <Camera size={17} />
        </button>
        {speech.supported && (
          <button
            type="button"
            onClick={() => {
              setMediaError(null);
              if (listening) speech.stop();
              else speech.start();
            }}
            disabled={busy || speech.status === 'transcribing'}
            className={`inline-flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl border ${
              listening ? 'border-red-400/60 bg-red-500/20 text-red-100' : 'border-white/10 text-white/70 hover:bg-white/10 hover:text-white'
            } disabled:opacity-40`}
            aria-label={listening ? 'Stop listening' : 'Speak your message'}
            aria-pressed={listening}
          >
            {speech.status === 'transcribing' ? <Loader2 size={17} className="animate-spin" /> : listening ? <Square size={14} className="fill-current" /> : <Mic size={17} />}
          </button>
        )}
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          readOnly={listening}
          placeholder={listening ? 'Listening…' : photo?.status === 'ready' ? 'Ask about the photo, or just send it' : 'Ask for feedback, report a blocker, or check your streak...'}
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
            disabled={(!input.trim() && photo?.status !== 'ready') || listening || photo?.status === 'reading'}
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
