'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarClock, Camera, Loader2, Mic, Sparkles, Square } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { toastSuccess } from '@/components/ui/toast';
import { PRIORITY_STYLE } from '@/components/circulars/bits';
import { needsAi, quickParse } from '@/lib/capture/parse';
import { formatDay } from '@/lib/circulars/logic';
import { PRIORITIES, type Priority } from '@/lib/circulars/schema';
import { useSpeechInput } from '@/lib/hooks/useSpeechInput';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { shrinkImage } from '@/lib/utils/imageShrink';
import { useCaptureStore, type CaptureMode } from '@/stores/captureStore';
import { useTaskStore } from '@/stores/taskStore';
import type { CaptureDraft, CapturePlan } from '@/types/capture';
import type { Task } from '@/types/tasks';

/**
 * One place to add tasks however they arrive: typed ("submit lab record by
 * Friday 5pm"), spoken (English or Telugu), or photographed (a handwritten
 * list, a whiteboard, a chat screenshot). Everything comes back as a list to
 * check — placed in free time around the student's routine — and nothing is
 * saved until they tap Add. Ctrl+K opens it from any page.
 */

const LANGUAGE_KEY = 'ascend.voice-language';
const field =
  'rounded-lg border border-white/10 bg-white/[0.06] px-2 text-xs text-white outline-none focus:border-[#64FFDA]/60 [color-scheme:dark]';

type Stage = 'input' | 'reading' | 'review' | 'saving';

function readLanguage(): 'en' | 'te' {
  try {
    return window.localStorage.getItem(LANGUAGE_KEY) === 'te' ? 'te' : 'en';
  } catch {
    return 'en';
  }
}

function Title({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    box.style.height = '0px';
    box.style.height = `${box.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      rows={1}
      maxLength={120}
      onChange={(event) => onChange(event.target.value.replace(/\n/g, ' '))}
      style={{ minHeight: 0 }}
      className="min-w-0 flex-1 resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold leading-snug text-white outline-none hover:border-white/10 focus:border-[#64FFDA]/50"
      aria-label="Task title"
    />
  );
}

function CapturePanel({ mode, initialText, onClose }: { mode: CaptureMode; initialText: string | null; onClose: () => void }) {
  const addTask = useTaskStore((state) => state.addTask);
  const [stage, setStage] = useState<Stage>('input');
  const [text, setText] = useState(initialText ?? '');
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<CaptureDraft[]>([]);
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  const [transcript, setTranscript] = useState<string | null>(null);
  const [goals, setGoals] = useState<{ id: string; title: string }[]>([]);
  const [language, setLanguage] = useState<'en' | 'te'>(readLanguage);
  const [now] = useState(() => new Date());
  const [today, setToday] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const inflight = useRef<AbortController | null>(null);
  // The live chip reads dates in the profile's timezone, like the server plan;
  // the device's zone is only a stand-in until the profile has loaded.
  const deviceZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);
  const [profileZone, setProfileZone] = useState<string | null>(null);
  const timeZone = profileZone ?? deviceZone;

  // Active goals, for the "belongs to" picker, and the profile's timezone.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const user = await resolveUserFast(supabase);
      if (!user) return;
      const [{ data }, { data: profile }] = await Promise.all([
        supabase.from('goals').select('id, title').eq('user_id', user.id).eq('status', 'active').order('created_at').limit(40),
        supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle(),
      ]);
      if (cancelled) return;
      setGoals((data ?? []) as { id: string; title: string }[]);
      if (profile?.timezone) setProfileZone(profile.timezone as string);
    })();
    return () => {
      cancelled = true;
      inflight.current?.abort();
    };
  }, []);

  const read = useCallback(
    async (payload: { text?: string; image?: Blob }) => {
      setStage('reading');
      setError(null);
      inflight.current?.abort();
      const controller = new AbortController();
      inflight.current = controller;
      try {
        let response: Response;
        if (payload.image) {
          const form = new FormData();
          form.append('image', payload.image, 'photo.jpg');
          if (payload.text?.trim()) form.append('text', payload.text.trim());
          response = await fetch('/api/capture', { method: 'POST', body: form, signal: controller.signal });
        } else {
          response = await fetch('/api/capture', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: payload.text }),
            signal: controller.signal,
          });
        }
        const result = (await response.json().catch(() => ({}))) as Partial<CapturePlan> & { error?: string };
        if (!response.ok || !result.drafts) throw new Error(result.error ?? 'That could not be read. Try again.');
        if (!result.drafts.length) {
          throw new Error(payload.image ? 'No tasks were found in that photo. Try a clearer shot, or type them.' : 'No tasks were found in that. Try saying what to do and when.');
        }
        setDrafts(result.drafts);
        setIncluded({});
        setTranscript(result.transcript ?? null);
        setToday(result.today ?? null);
        setStage('review');
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'That could not be read. Try again.');
        setStage('input');
      }
    },
    [],
  );

  const speech = useSpeechInput({
    language,
    onInterim: setText,
    onDone: (heard) => {
      setText(heard);
      void read({ text: heard });
    },
    onError: setError,
  });

  // Opened from a "Speak" or "Photo" button, or with text to plan: start that straight away.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    if (initialText?.trim()) {
      // Deferred (not a render-time state change); flagged inside the timer
      // so a dev double-run that clears it still reads once.
      const timer = window.setTimeout(() => {
        started.current = true;
        void read({ text: initialText });
      }, 0);
      return () => window.clearTimeout(timer);
    }
    started.current = true;
    if (mode === 'voice') speech.start();
    else if (mode === 'photo') photo.current?.click();
    else input.current?.focus();
  }, [mode, speech, initialText, read]);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await shrinkImage(file, 1800, 0.85);
      await read({ image, text });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That photo could not be read.');
    }
  };

  const chooseLanguage = (next: 'en' | 'te') => {
    setLanguage(next);
    try {
      window.localStorage.setItem(LANGUAGE_KEY, next);
    } catch {
      // A private window: the choice lasts for this visit.
    }
  };

  const preview = useMemo(() => {
    const value = text.trim();
    if (!value || speech.status !== 'idle') return null;
    if (needsAi(value)) return { ai: true as const };
    return { ai: false as const, task: quickParse(value, now, timeZone) };
  }, [text, now, timeZone, speech.status]);

  const update = (key: string, patch: Partial<CaptureDraft>) =>
    setDrafts((current) => current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)));

  const chosen = drafts.filter((draft) => included[draft.key] !== false);

  const save = async () => {
    if (!chosen.length) return;
    setStage('saving');
    setError(null);
    try {
      const response = await fetch('/api/capture/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tasks: chosen.map((draft) => ({
            title: draft.title,
            date: draft.date,
            time: draft.time,
            due_date: draft.due_date,
            minutes: draft.minutes,
            priority: draft.priority,
            recurrence: draft.recurrence,
            goal_id: draft.goal_id,
          })),
        }),
      });
      const result = (await response.json().catch(() => ({}))) as { tasks?: Task[]; error?: string };
      if (!response.ok || !result.tasks) throw new Error(result.error ?? 'The tasks could not be saved. Try again.');
      result.tasks.forEach(addTask);
      toastSuccess(result.tasks.length === 1 ? `Added “${result.tasks[0].title}” to your plan` : `Added ${result.tasks.length} tasks to your plan`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The tasks could not be saved. Try again.');
      setStage('review');
    }
  };

  if (stage === 'reading') {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center" role="status">
        <Loader2 size={28} className="animate-spin text-[#64FFDA]" />
        <p className="font-semibold text-white">Reading your tasks…</p>
        <p className="text-xs text-white/50">Fitting them around your routine.</p>
      </div>
    );
  }

  if (stage === 'review' || stage === 'saving') {
    return (
      <div className="space-y-4">
        <div>
          <h3 className="text-2xl font-extrabold text-white">
            You have <span className="text-[#64FFDA]">{chosen.length}</span> {chosen.length === 1 ? 'task' : 'tasks'}
          </h3>
          <p className="text-xs text-white/50">Planned in your free time. Change anything before adding.</p>
        </div>

        {transcript && (
          <details className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/60">
            <summary className="cursor-pointer select-none text-white/70">What the photo says</summary>
            <p className="mt-2 whitespace-pre-line">{transcript}</p>
          </details>
        )}

        <ul className="max-h-[55dvh] space-y-2 overflow-y-auto pr-1">
          {drafts.map((draft) => {
            const on = included[draft.key] !== false;
            return (
              <li key={draft.key} className={`rounded-2xl border p-3 transition ${on ? 'border-white/12 bg-white/[0.05]' : 'border-white/5 opacity-50'}`}>
                <div className="flex items-start gap-2">
                  <label className="-m-2 flex h-11 w-11 flex-shrink-0 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(event) => setIncluded((current) => ({ ...current, [draft.key]: event.target.checked }))}
                      className="h-5 w-5 accent-[#64FFDA]"
                      style={{ minHeight: 0 }}
                      aria-label={`Include ${draft.title}`}
                    />
                  </label>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-start gap-2">
                      <Title value={draft.title} onChange={(title) => update(draft.key, { title })} />
                      <select
                        value={draft.priority}
                        onChange={(event) => update(draft.key, { priority: event.target.value as Priority })}
                        className={`${field} ${PRIORITY_STYLE[draft.priority].text}`}
                        aria-label="Priority"
                      >
                        {PRIORITIES.map((priority) => (
                          <option key={priority} value={priority}>
                            {PRIORITY_STYLE[priority].label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {on && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
                        <CalendarClock size={13} className="text-[#64FFDA]" />
                        <input type="date" value={draft.date} min={today ?? undefined} onChange={(event) => event.target.value && update(draft.key, { date: event.target.value })} className={field} aria-label="Date" />
                        <input type="time" value={draft.time ?? ''} onChange={(event) => update(draft.key, { time: event.target.value || null })} className={field} aria-label="Time" />
                        <select value={draft.minutes} onChange={(event) => update(draft.key, { minutes: Number(event.target.value) })} className={field} aria-label="Duration">
                          {[...new Set([10, 15, 20, 30, 45, 60, 90, 120, 180, draft.minutes])].sort((a, b) => a - b).map((minutes) => (
                            <option key={minutes} value={minutes}>
                              {minutes < 60 ? `${minutes} min` : `${minutes / 60} h`}
                            </option>
                          ))}
                        </select>
                        <select value={draft.goal_id ?? ''} onChange={(event) => update(draft.key, { goal_id: event.target.value || null })} className={`${field} max-w-[11rem]`} aria-label="Goal">
                          <option value="">Everyday tasks</option>
                          {goals.map((goal) => (
                            <option key={goal.id} value={goal.id}>
                              {goal.title}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {on && (
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-white/50">
                        {draft.due_date && (
                          <span className="text-amber-200">
                            Due {formatDay(draft.due_date)}
                            {draft.due_time ? `, ${draft.due_time}` : ''}
                          </span>
                        )}
                        {draft.recurrence !== 'once' && <span className="text-[#64FFDA]">Repeats {draft.recurrence}</span>}
                        {draft.when_text && draft.when_text.length <= 40 && <span>“{draft.when_text}”</span>}
                        {!draft.tight && <span>{draft.note}</span>}
                      </p>
                    )}
                    {on && draft.tight && (
                      <p className="flex items-center gap-1.5 text-xs text-amber-200">
                        <AlertTriangle size={12} /> {draft.note}
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {error && (
          <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => setStage('input')} disabled={stage === 'saving'} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm text-white/70 hover:bg-white/10">
            <ArrowLeft size={15} /> Back
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!chosen.length || stage === 'saving' || chosen.some((draft) => !draft.title.trim())}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-bold text-[#0A192F] hover:bg-[#64FFDA]/90 disabled:opacity-50"
          >
            {stage === 'saving' && <Loader2 size={15} className="animate-spin" />}
            Add {chosen.length} {chosen.length === 1 ? 'task' : 'tasks'} to my plan
          </button>
        </div>
      </div>
    );
  }

  const listening = speech.status === 'listening' || speech.status === 'recording';

  return (
    <div className="space-y-3">
      <textarea
        ref={input}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (text.trim() && !listening) void read({ text });
          }
        }}
        rows={3}
        maxLength={4000}
        readOnly={listening}
        placeholder={listening ? 'Listening… say what to do and when.' : 'e.g. Submit DSP record by Friday 5pm, pay bus fee before 30th'}
        className="w-full resize-none rounded-2xl border border-white/15 bg-white/[0.05] p-3 text-base text-white outline-none placeholder:text-white/35 focus:border-[#64FFDA]/60"
        aria-label="What do you need to do?"
      />

      {preview && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-white/60">
          {preview.ai ? (
            <>
              <Sparkles size={13} className="text-[#64FFDA]" /> The AI will split this into separate tasks.
            </>
          ) : (
            <>
              <CalendarClock size={13} className="text-[#64FFDA]" />
              <b className="text-white/85">{preview.task.title || '…'}</b>
              {preview.task.date ? (
                <span className="rounded-full bg-[#64FFDA]/10 px-2 py-0.5 text-[#64FFDA]">
                  {preview.task.deadline ? 'due ' : ''}
                  {formatDay(preview.task.date)}
                  {preview.task.time ? ` · ${preview.task.time}` : ''}
                </span>
              ) : (
                <span>— no day given, it goes in your next free slot</span>
              )}
            </>
          )}
        </p>
      )}

      {error && (
        <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-100">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {listening ? (
          <button type="button" onClick={speech.stop} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-500/20 px-4 text-sm font-semibold text-red-100 ring-1 ring-red-400/50 hover:bg-red-500/30">
            <Square size={14} className="fill-current" /> Done speaking
          </button>
        ) : speech.status === 'transcribing' ? (
          <span className="inline-flex min-h-11 items-center gap-2 px-2 text-sm text-white/70">
            <Loader2 size={15} className="animate-spin" /> Listening back…
          </span>
        ) : (
          speech.supported && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setText('');
                speech.start();
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10"
            >
              <Mic size={16} /> Speak
            </button>
          )
        )}

        <div className="inline-flex rounded-xl border border-white/10 p-0.5 text-xs" role="group" aria-label="Voice language">
          {(['en', 'te'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => chooseLanguage(code)}
              disabled={listening}
              aria-pressed={language === code}
              style={{ minHeight: 0 }}
              className={`h-9 rounded-lg px-2.5 ${language === code ? 'bg-white/15 text-white' : 'text-white/55 hover:text-white'}`}
            >
              {code === 'en' ? 'English' : 'తెలుగు'}
            </button>
          ))}
        </div>

        <button type="button" onClick={() => photo.current?.click()} disabled={listening} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
          <Camera size={16} /> Photo
        </button>
        <input
          ref={photo}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          className="hidden"
          onChange={(event) => {
            void pickPhoto(event.target.files?.[0]);
            event.target.value = '';
          }}
        />

        <button
          type="button"
          onClick={() => void read({ text })}
          disabled={!text.trim() || listening}
          className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-bold text-[#0A192F] hover:bg-[#64FFDA]/90 disabled:opacity-40"
        >
          Plan it
        </button>
      </div>
      <p className="text-[11px] text-white/35">Enter to plan · Shift+Enter for a new line · a photo of a list or whiteboard works too</p>
    </div>
  );
}

/** Mounted once in the dashboard layout. */
export default function CaptureBar() {
  const { open, mode, text, nonce, show, hide } = useCaptureStore();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        show('type');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [show]);

  return (
    <Modal isOpen={open} onClose={hide} title="Add tasks" size="lg">
      {open && <CapturePanel key={nonce} mode={mode} initialText={text} onClose={hide} />}
    </Modal>
  );
}

/** A button that opens the capture bar, for headers and empty states. */
export function CaptureButton({ mode = 'type', className, children }: { mode?: CaptureMode; className?: string; children: React.ReactNode }) {
  const show = useCaptureStore((state) => state.show);
  return (
    <button type="button" onClick={() => show(mode)} className={className}>
      {children}
    </button>
  );
}

