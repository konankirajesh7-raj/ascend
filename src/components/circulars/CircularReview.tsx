'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  FileText,
  Languages,
  Loader2,
  Quote,
  ShieldCheck,
  ShieldX,
  Wallet,
} from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { PriorityBadge } from '@/components/circulars/bits';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import {
  appliesToMe,
  buildReviewItems,
  eligibilityVerdict,
  formatDay,
  scheduleItems,
  type Busy,
  type ReviewItem,
} from '@/lib/circulars/logic';
import { getLocalTime } from '@/lib/notifications/time';
import type { Circular } from '@/types/circulars';
import type { AcademicProfile, DocumentKind, RoutineBlockDraft } from '@/types/profile';

interface ReviewContext {
  today: string;
  nowMinutes: number;
  profile: AcademicProfile | null;
  vault: Set<DocumentKind>;
  routine: RoutineBlockDraft[];
  busy: Busy[];
  previous: Circular | null;
}

/** Everything the review needs besides the notice: who, what they hold, when they are free. */
function useReviewContext(circular: Circular) {
  const [context, setContext] = useState<ReviewContext | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const user = await resolveUserFast(supabase);
      if (!user) return;
      const [{ data: profileRow }, { data: academic }, { data: documents }, { data: routine }] = await Promise.all([
        supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle(),
        supabase.from('academic_profiles').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('vault_documents').select('kind').eq('user_id', user.id),
        supabase.from('routine_blocks').select('weekday, start_time, end_time, kind, label').eq('user_id', user.id),
      ]);
      const local = getLocalTime(new Date(), (profileRow?.timezone as string | null) ?? 'Asia/Kolkata');
      const { data: tasks } = await supabase
        .from('tasks')
        .select('scheduled_date, scheduled_time, duration_minutes')
        .eq('user_id', user.id)
        .eq('status', 'pending')
        .gte('scheduled_date', local.date)
        .not('scheduled_time', 'is', null)
        .limit(500);
      const { data: previous } = circular.supersedes_id
        ? await supabase.from('circulars').select('*').eq('id', circular.supersedes_id).maybeSingle()
        : { data: null };
      if (cancelled) return;
      setContext({
        today: local.date,
        nowMinutes: local.minutesOfDay,
        profile: (academic as AcademicProfile | null) ?? null,
        vault: new Set(((documents ?? []) as { kind: DocumentKind }[]).map((row) => row.kind)),
        routine: (routine ?? []) as RoutineBlockDraft[],
        busy: ((tasks ?? []) as { scheduled_date: string; scheduled_time: string; duration_minutes: number }[]).map((task) => {
          const [h, m] = task.scheduled_time.split(':').map(Number);
          const end = h * 60 + m + (task.duration_minutes || 30);
          return {
            date: task.scheduled_date,
            start: task.scheduled_time.slice(0, 5),
            end: `${String(Math.min(23, Math.floor(end / 60))).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`,
          };
        }),
        previous: (previous as Circular | null) ?? null,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [circular.supersedes_id]);

  return context;
}

interface Props {
  circular: Circular;
  onCommit: (payload: unknown[]) => Promise<{ tasks: number }>;
  onDismiss: () => Promise<void>;
}

const inputClass =
  'rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-xs text-white outline-none focus:border-[#64FFDA]/50';

function Source({ item }: { item: Pick<ReviewItem, 'page' | 'quote' | 'confidence'> }) {
  const [open, setOpen] = useState(false);
  if (!item.quote) return null;
  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen((value) => !value)} className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/80" aria-expanded={open}>
        <Quote size={11} /> {item.page ? `Page ${item.page}` : 'Source'}
        <ChevronDown size={11} className={open ? 'rotate-180' : ''} />
      </button>
      {open && <p className="mt-1 rounded-md border-l-2 border-white/20 bg-white/5 px-2 py-1 text-[11px] italic text-white/60">“{item.quote}”</p>}
    </div>
  );
}

/** A one-line field that grows to show a long title in full. */
function TitleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.style.height = '0px';
    field.style.height = `${field.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      onChange={(event) => onChange(event.target.value.replace(/\n/g, ' '))}
      maxLength={200}
      rows={1}
      // The global 44px touch-target rule is for tap targets; this is a full-width
      // text field, and the extra height read as an empty second line.
      style={{ minHeight: 0 }}
      className="min-w-0 flex-1 resize-none overflow-hidden rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold leading-snug text-white outline-none hover:border-white/10 focus:border-[#64FFDA]/50"
      aria-label="Task title"
    />
  );
}

function LowConfidence({ value }: { value: number }) {
  if (value >= 0.7) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
      <CircleHelp size={11} /> Check this
    </span>
  );
}

/**
 * The review screen: what the notice says, whether it is for this student,
 * and "You have N tasks" — each one already fitted into their free time,
 * editable, and shown with the line of the notice it came from. Nothing is
 * saved until "Add to my plan".
 */
export default function CircularReview({ circular, onCommit, onDismiss }: Props) {
  const context = useReviewContext(circular);
  const extraction = circular.extraction!;
  const [telugu, setTelugu] = useState(false);
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [included, setIncluded] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, { date?: string; time?: string | null }>>({});
  const [saving, setSaving] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  // Build the editable checklist once the student's context has loaded.
  if (context && items === null) {
    const built = buildReviewItems(extraction, context.today, context.vault);
    setItems(built);
    setIncluded(Object.fromEntries(built.map((item) => [item.key, true])));
  }

  const taskItems = useMemo(() => (items ?? []).filter((item) => item.makeTask && included[item.key]), [included, items]);
  const placements = useMemo(() => {
    if (!context) return new Map();
    const list = scheduleItems(taskItems, context.routine, context.today, { nowMinutes: context.nowMinutes, busy: context.busy });
    return new Map(list.map((placement) => [placement.key, placement]));
  }, [context, taskItems]);

  if (!context || !items) {
    return (
      <div className="flex items-center gap-2 text-sm text-white/60">
        <Loader2 size={16} className="animate-spin" /> Checking this against your profile and your week…
      </div>
    );
  }

  const applies = appliesToMe(extraction.audience, context.profile);
  const eligible = eligibilityVerdict(extraction.eligibility, context.profile);
  const update = (key: string, patch: Partial<ReviewItem>) =>
    setItems((current) => (current ?? []).map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const documents = items.filter((item) => item.kind === 'document');
  const info = items.filter((item) => !item.makeTask && item.kind !== 'document');
  const allTasks = items.filter((item) => item.makeTask);

  const commit = async () => {
    setSaving(true);
    try {
      const payload = items
        .filter((item) => included[item.key] !== false)
        // A late fine is a warning to show, not something to tick off.
        .filter((item) => !(item.kind === 'fee' && !item.makeTask))
        .map((item) => {
          const placement = placements.get(item.key);
          const override = overrides[item.key] ?? {};
          return {
            kind: item.kind,
            title: item.title.trim() || 'Untitled',
            details: item.details,
            due_date: item.due_date,
            due_time: item.due_time,
            amount: item.amount,
            document_kind: item.document_kind,
            priority: item.priority,
            done: item.done,
            source_page: item.page,
            source_quote: item.quote,
            confidence: item.confidence,
            task:
              item.makeTask && placement
                ? {
                    title: item.title.trim() || 'Untitled',
                    scheduled_date: override.date ?? placement.scheduled_date,
                    scheduled_time: override.time !== undefined ? override.time : placement.scheduled_time,
                    duration_minutes: item.minutes,
                  }
                : undefined,
          };
        });
      const result = await onCommit(payload);
      toastSuccess(`${result.tasks} ${result.tasks === 1 ? 'task' : 'tasks'} added to your plan, with reminders before each deadline.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not add these to your plan.');
    } finally {
      setSaving(false);
    }
  };

  const previousDeadlines = context.previous?.extraction?.deadlines ?? [];

  return (
    <div className="space-y-5 pb-28">
      {/* What it is */}
      <section className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4 md:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={circular.priority} />
          {circular.department && <span className="text-xs text-white/50">{circular.department}</span>}
          {circular.reference_no && <span className="text-xs text-white/40">Ref {circular.reference_no}</span>}
          {circular.issued_on && <span className="text-xs text-white/40">Issued {formatDay(circular.issued_on)}</span>}
        </div>
        <h2 className="text-xl font-bold text-white">{circular.title}</h2>
        <p className="text-sm leading-relaxed text-white/75" lang={telugu ? 'te' : 'en'}>
          {telugu && circular.summary_te ? circular.summary_te : circular.summary_en}
        </p>
        {circular.summary_te && (
          <button type="button" onClick={() => setTelugu((value) => !value)} className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64FFDA]">
            <Languages size={14} /> {telugu ? 'Read in English' : 'తెలుగులో చదవండి'}
          </button>
        )}
      </section>

      {/* A corrigendum */}
      {context.previous && (
        <section className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-100">
          <p className="font-semibold">This revises “{context.previous.title}”.</p>
          {previousDeadlines.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs">
              {extraction.deadlines.map((deadline, index) => {
                const before = previousDeadlines.find((old) => old.label.toLowerCase() === deadline.label.toLowerCase()) ?? previousDeadlines[index];
                if (!before || before.date === deadline.date) return null;
                return (
                  <li key={deadline.label}>
                    {deadline.label}: <s className="opacity-70">{before.date ? formatDay(before.date) : 'no date'}</s> → <b>{deadline.date ? formatDay(deadline.date) : 'no date'}</b>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="mt-2 text-xs opacity-80">Adding this one to your plan retires the old notice.</p>
        </section>
      )}

      {/* Is it for me? */}
      <section className="grid gap-3 md:grid-cols-2">
        <div className={`rounded-2xl border p-4 ${applies.verdict === 'yes' ? 'border-emerald-400/30 bg-emerald-500/10' : applies.verdict === 'no' ? 'border-red-400/30 bg-red-500/10' : 'border-white/15 bg-white/5'}`}>
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            {applies.verdict === 'yes' ? <CheckCircle2 size={16} className="text-emerald-300" /> : applies.verdict === 'no' ? <ShieldX size={16} className="text-red-300" /> : <CircleHelp size={16} className="text-white/60" />}
            {applies.verdict === 'yes' ? 'This is for you' : applies.verdict === 'no' ? 'Probably not for you' : 'May be for you'}
          </p>
          <ul className="mt-1.5 space-y-0.5 text-xs text-white/65">
            {applies.reasons.map((reason) => <li key={reason}>{reason}</li>)}
          </ul>
          {applies.verdict === 'unclear' && (
            <Link href="/profile?tab=academic" className="mt-2 inline-block text-xs font-semibold text-[#64FFDA] underline-offset-2 hover:underline">
              Add your program, branch and year →
            </Link>
          )}
        </div>
        {eligible.verdict !== 'none' && (
          <div className={`rounded-2xl border p-4 ${eligible.verdict === 'eligible' ? 'border-emerald-400/30 bg-emerald-500/10' : eligible.verdict === 'not_eligible' ? 'border-red-400/30 bg-red-500/10' : 'border-amber-400/30 bg-amber-500/10'}`}>
            <p className="flex items-center gap-2 text-sm font-semibold text-white">
              {eligible.verdict === 'not_eligible' ? <ShieldX size={16} className="text-red-300" /> : <ShieldCheck size={16} className={eligible.verdict === 'eligible' ? 'text-emerald-300' : 'text-amber-300'} />}
              {eligible.verdict === 'eligible' ? 'You look eligible' : eligible.verdict === 'not_eligible' ? 'You may not be eligible' : 'Check eligibility'}
            </p>
            <ul className="mt-1.5 space-y-0.5 text-xs text-white/65">
              {eligible.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </div>
        )}
      </section>

      {/* The headline: tasks */}
      <section className="space-y-3">
        <h3 className="text-2xl font-extrabold text-white">
          You have <span className="text-[#64FFDA]">{taskItems.length}</span> {taskItems.length === 1 ? 'task' : 'tasks'}
        </h3>
        <p className="text-xs text-white/50">Each is planned in your free time before its deadline. Change anything before adding it to your plan.</p>
        <ul className="space-y-2">
          {allTasks.map((item) => {
            const on = included[item.key] !== false;
            const placement = placements.get(item.key);
            const override = overrides[item.key] ?? {};
            const date = override.date ?? placement?.scheduled_date ?? '';
            const time = override.time !== undefined ? override.time : (placement?.scheduled_time ?? null);
            return (
              <li key={item.key} className={`rounded-2xl border p-3 transition ${on ? 'border-white/12 bg-white/[0.05]' : 'border-white/5 bg-transparent opacity-50'}`}>
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={(event) => setIncluded((current) => ({ ...current, [item.key]: event.target.checked }))}
                    className="mt-1.5 h-4 w-4 flex-shrink-0 accent-[#64FFDA]"
                    aria-label={`Include ${item.title}`}
                  />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <TitleField value={item.title} onChange={(title) => update(item.key, { title })} />
                      <PriorityBadge priority={item.priority} />
                      <LowConfidence value={item.confidence} />
                    </div>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-white/60">
                      {item.kind === 'fee' && <Wallet size={12} className="text-amber-300" />}
                      {item.due_date ? (
                        <span>
                          {item.kind === 'event' ? 'On' : 'Due'} <b className="text-white/85">{formatDay(item.due_date)}</b>
                          {item.due_time ? `, ${item.due_time}` : ''}
                        </span>
                      ) : (
                        <span className="text-amber-200">No deadline in the notice</span>
                      )}
                      {item.details && <span className="text-white/45">· {item.details}</span>}
                    </p>
                    {on && placement && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
                        <CalendarClock size={13} className="text-[#64FFDA]" />
                        Planned
                        <input type="date" value={date} min={context.today} onChange={(event) => setOverrides((current) => ({ ...current, [item.key]: { ...current[item.key], date: event.target.value } }))} className={inputClass} aria-label="Planned date" />
                        <input type="time" value={time ?? ''} onChange={(event) => setOverrides((current) => ({ ...current, [item.key]: { ...current[item.key], time: event.target.value || null } }))} className={inputClass} aria-label="Planned time" />
                        <select value={item.minutes} onChange={(event) => update(item.key, { minutes: Number(event.target.value) })} className={inputClass} aria-label="Duration">
                          {[10, 15, 20, 30, 45, 60, 90, 120].map((minutes) => <option key={minutes} value={minutes}>{minutes} min</option>)}
                        </select>
                      </div>
                    )}
                    {on && placement?.tight && (
                      <p className="flex items-center gap-1.5 text-xs text-amber-200">
                        <AlertTriangle size={12} /> {placement.note}
                      </p>
                    )}
                    <Source item={item} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Documents */}
      {documents.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-white/60">Documents to keep ready</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {documents.map((item) => (
              <li key={item.key} className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input type="checkbox" checked={item.done} onChange={(event) => update(item.key, { done: event.target.checked })} className="mt-0.5 h-4 w-4 accent-emerald-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-white">{item.title}</span>
                    {item.details && <span className="block text-xs text-white/45">{item.details}</span>}
                    {item.done && item.document_kind && context.vault.has(item.document_kind) && (
                      <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-emerald-300">
                        <FileText size={11} /> In your documents vault
                      </span>
                    )}
                  </span>
                  <LowConfidence value={item.confidence} />
                </label>
                <Source item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Everything else worth knowing */}
      {info.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-white/60">Key dates and notes</h3>
          <ul className="space-y-1.5">
            {info.map((item) => (
              <li key={item.key} className="rounded-xl bg-white/[0.03] px-3 py-2 text-sm text-white/80">
                <span>{item.title}</span>
                {item.due_date && <span className="text-white/50"> — {formatDay(item.due_date)}{item.due_time ? `, ${item.due_time}` : ''}</span>}
                {item.details && <span className="block text-xs text-white/45">{item.details}</span>}
                <Source item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {extraction.contact && <p className="text-xs text-white/50">Questions? {extraction.contact}</p>}

      <div className="fixed inset-x-0 bottom-16 z-30 border-t border-white/10 bg-[#0A192F]/95 p-3 backdrop-blur md:bottom-0 md:left-64">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={saving || dismissing}
            onClick={() => void commit()}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-bold text-[#0A192F] disabled:opacity-60 sm:flex-none"
          >
            {saving && <Loader2 size={16} className="animate-spin" />}
            {taskItems.length ? `Add ${taskItems.length} ${taskItems.length === 1 ? 'task' : 'tasks'} to my plan` : 'Save checklist'}
          </button>
          <button
            type="button"
            disabled={saving || dismissing}
            onClick={async () => {
              setDismissing(true);
              try {
                await onDismiss();
              } catch (error) {
                toastError(error instanceof Error ? error.message : 'Could not dismiss.');
                setDismissing(false);
              }
            }}
            className="min-h-11 rounded-xl px-4 text-sm text-white/60 hover:bg-white/10 hover:text-white"
          >
            Not for me
          </button>
        </div>
      </div>
    </div>
  );
}
