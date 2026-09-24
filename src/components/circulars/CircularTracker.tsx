'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  CalendarPlus,
  Check,
  ExternalLink,
  Languages,
  Loader2,
  MessageCircleQuestion,
  Quote,
  Send,
  Share2,
  Target,
} from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import Markdown from '@/components/coach/Markdown';
import { PriorityBadge, ProgressRing, dueLabel } from '@/components/circulars/bits';
import { buildIcs, digestText, formatDay, isPenalty, isTrackable } from '@/lib/circulars/logic';
import { localDateString } from '@/lib/utils/dates';
import type { Circular, CircularItem } from '@/types/circulars';

interface Props {
  circular: Circular;
  items: CircularItem[];
  onToggle: (item: CircularItem, done: boolean) => Promise<{ completion: { points_earned?: number } | null }>;
  onOpenFiles: () => Promise<string[]>;
}

const GROUPS: { kinds: CircularItem['kind'][]; label: string }[] = [
  { kinds: ['action', 'fee', 'event'], label: 'To do' },
  { kinds: ['document'], label: 'Documents' },
];

/** A notice after it is in the plan: tick things off, share it, ask it things. */
export default function CircularTracker({ circular, items, onToggle, onOpenFiles }: Props) {
  const today = localDateString();
  const extraction = circular.extraction;
  const [telugu, setTelugu] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<{ question: string; answer: string }[]>([]);
  const [asking, setAsking] = useState(false);

  const trackable = items.filter(isTrackable);
  const notes = items.filter((item) => !isTrackable(item));
  const done = trackable.filter((item) => item.done).length;
  const next = useMemo(
    () => items.filter((item) => !item.done && item.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0] ?? null,
    [items],
  );

  const toggle = async (item: CircularItem) => {
    setBusyId(item.id);
    try {
      const result = await onToggle(item, !item.done);
      const points = result.completion?.points_earned;
      if (!item.done) toastSuccess(points ? `Done — +${points} points` : 'Ticked off');
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not update that.');
    } finally {
      setBusyId(null);
    }
  };

  const share = async () => {
    if (!extraction) return;
    const text = digestText(extraction, { telugu: Boolean(circular.summary_te) });
    try {
      if (navigator.share) {
        await navigator.share({ title: circular.title, text });
        return;
      }
    } catch {
      // Cancelled or unsupported — fall back to copying.
    }
    try {
      await navigator.clipboard.writeText(text);
      toastSuccess('Copied — paste it into your class group.');
    } catch {
      toastError('Could not copy the summary.');
    }
  };

  const exportCalendar = () => {
    const dated = items
      .filter((item) => item.due_date)
      .map((item) => ({ id: item.id, title: item.title, date: item.due_date!, time: item.due_time?.slice(0, 5) ?? null, details: item.details }));
    if (!dated.length) {
      toastError('This notice has no dates to add.');
      return;
    }
    const blob = new Blob([buildIcs(circular.title, dated)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${circular.title.replace(/[^\w\- ]+/g, '').slice(0, 60) || 'notice'}.ics`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openOriginal = async () => {
    const tab = window.open('about:blank', '_blank');
    if (tab) tab.opener = null;
    try {
      const [first] = await onOpenFiles();
      if (first && tab) tab.location.href = first;
      else tab?.close();
    } catch (error) {
      tab?.close();
      toastError(error instanceof Error ? error.message : 'Could not open the notice.');
    }
  };

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (text.length < 3) return;
    setAsking(true);
    try {
      const response = await fetch(`/api/circulars/${circular.id}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text }),
      });
      const payload = (await response.json().catch(() => ({}))) as { answer?: string; error?: string };
      if (!response.ok || !payload.answer) throw new Error(payload.error ?? 'Could not answer that right now.');
      setAnswers((current) => [{ question: text, answer: payload.answer! }, ...current]);
      setQuestion('');
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not answer that right now.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="flex flex-wrap items-start gap-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4 md:p-5">
        <ProgressRing done={done} total={trackable.length} size={64} />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <PriorityBadge priority={circular.priority} />
            {circular.status === 'superseded' && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/60">Replaced by a revised notice</span>}
          </div>
          <h2 className="text-xl font-bold text-white">{circular.title}</h2>
          <p className="text-sm text-white/60">
            {done} of {trackable.length} done
            {next?.due_date && (
              <>
                {' · '}next: <b className="text-white/85">{next.title}</b> — {dueLabel(next.due_date, today)}
              </>
            )}
          </p>
        </div>
      </section>

      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void share()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
          <Share2 size={15} /> Share with class
        </button>
        <button type="button" onClick={exportCalendar} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
          <CalendarPlus size={15} /> Add to Google/Apple Calendar
        </button>
        {circular.file_paths.length > 0 && (
          <button type="button" onClick={() => void openOriginal()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
            <ExternalLink size={15} /> Original notice
          </button>
        )}
        {circular.goal_id && (
          <Link href={`/goals/${circular.goal_id}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
            <Target size={15} /> Tasks in your plan
          </Link>
        )}
      </div>

      {(circular.summary_en || circular.summary_te) && (
        <section className="rounded-2xl bg-white/[0.03] p-4 text-sm leading-relaxed text-white/75">
          <p lang={telugu ? 'te' : 'en'}>{telugu && circular.summary_te ? circular.summary_te : circular.summary_en}</p>
          {circular.summary_te && (
            <button type="button" onClick={() => setTelugu((value) => !value)} className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-[#64FFDA]">
              <Languages size={14} /> {telugu ? 'Read in English' : 'తెలుగులో చదవండి'}
            </button>
          )}
        </section>
      )}

      {GROUPS.map((group) => {
        const list = trackable.filter((item) => group.kinds.includes(item.kind));
        if (!list.length) return null;
        return (
          <section key={group.label} className="space-y-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-white/60">{group.label}</h3>
            <ul className="space-y-1.5">
              {list.map((item) => {
                const label = !item.done ? dueLabel(item.due_date, today) : null;
                const late = label?.includes('late');
                return (
                  <li key={item.id} className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${item.done ? 'border-emerald-400/20 bg-emerald-500/5' : 'border-white/10 bg-white/[0.04]'}`}>
                    {/* A 44px tap target around a 24px box. */}
                    <button
                      type="button"
                      disabled={busyId === item.id}
                      onClick={() => void toggle(item)}
                      aria-pressed={item.done}
                      aria-label={item.done ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`}
                      className="-m-2.5 flex h-11 w-11 flex-shrink-0 items-center justify-center"
                    >
                      <span className={`flex h-6 w-6 items-center justify-center rounded-md border ${item.done ? 'border-emerald-400 bg-emerald-400 text-[#0A192F]' : 'border-white/30 hover:border-[#64FFDA]'}`}>
                        {busyId === item.id ? <Loader2 size={13} className="animate-spin" /> : item.done ? <Check size={14} /> : null}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`text-sm ${item.done ? 'text-white/50 line-through' : 'text-white'}`}>{item.title}</p>
                      <p className="text-xs text-white/45">
                        {item.due_date && `${formatDay(item.due_date)}${item.due_time ? `, ${item.due_time.slice(0, 5)}` : ''}`}
                        {label && <span className={late ? ' font-semibold text-red-300' : ' text-amber-200'}> · {label}</span>}
                        {item.details && ` · ${item.details}`}
                      </p>
                      {item.source_quote && (
                        <p className="mt-0.5 flex items-start gap-1 text-[11px] italic text-white/35">
                          <Quote size={10} className="mt-0.5 flex-shrink-0" />
                          {item.source_page ? `p. ${item.source_page}: ` : ''}“{item.source_quote}”
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {notes.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-white/60">Key dates and notes</h3>
          <ul className="space-y-1.5">
            {notes.map((item) => (
              <li key={item.id} className={`rounded-xl px-3 py-2 text-sm ${isPenalty(item) ? 'bg-red-500/10 text-red-100' : 'bg-white/[0.03] text-white/80'}`}>
                {item.title}
                {item.due_date && (
                  <span className="text-white/50">
                    {' '}— {formatDay(item.due_date)}
                    {item.due_time ? `, ${item.due_time.slice(0, 5)}` : ''}
                  </span>
                )}
                {item.details && <span className="block text-xs opacity-70">{item.details}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <MessageCircleQuestion size={16} className="text-[#64FFDA]" /> Ask this notice
        </h3>
        <form onSubmit={ask} className="flex gap-2">
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={500}
            placeholder="e.g. Do I need attested copies? Where do I submit?"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#64FFDA]/50"
          />
          <button type="submit" disabled={asking || question.trim().length < 3} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-4 text-sm font-semibold text-[#0A192F] disabled:opacity-50" aria-label="Ask">
            {asking ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
          </button>
        </form>
        {answers.map((entry) => (
          <div key={entry.question} className="space-y-1 rounded-xl bg-black/20 p-3">
            <p className="text-xs font-semibold text-white/60">{entry.question}</p>
            <div className="text-sm text-white/85">
              <Markdown content={entry.answer} />
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
