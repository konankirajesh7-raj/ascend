'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, CalendarClock, Check, Loader2, Target, X, AlertTriangle } from 'lucide-react';
import { parseClock, parseIsoDate, type StoredAction } from '@/lib/ai/actionTypes';
import { createClient } from '@/lib/supabase/client';

interface ActionCardProps {
  messageId: string;
  action: StoredAction;
  /** True while the reply is still streaming — the proposal isn't saved yet. */
  disabled?: boolean;
}

type Input = Record<string, unknown>;

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

function friendlyDate(value: unknown) {
  const raw = str(value);
  if (!raw) return null;
  const date = parseIsoDate(raw);
  if (!date) return `${raw} (not a real date)`;
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** The time exactly as the server will save it — or flagged, so nothing is a surprise. */
function friendlyTime(value: unknown) {
  const raw = str(value);
  if (!raw) return null;
  return parseClock(raw) ?? `${raw} (unclear time)`;
}

const when = (date: unknown, time: unknown) => [friendlyDate(date), friendlyTime(time)].filter(Boolean).join(' at ');

const RECURRENCE_LABEL: Record<string, string> = {
  once: 'Once',
  daily: 'Every day',
  weekdays: 'Weekdays',
  weekly: 'Every week',
};

function describe(action: StoredAction) {
  const input = (action.input ?? {}) as Input;
  switch (action.name) {
    case 'createTask': {
      const at = when(input.date, input.time);
      const minutes = typeof input.duration_minutes === 'number' ? `${Math.round(input.duration_minutes)} min` : null;
      const repeat = RECURRENCE_LABEL[String(input.recurrence)] ?? null;
      return {
        Icon: CalendarPlus,
        heading: 'Add a task',
        title: str(input.title) ?? 'New task',
        details: [at, minutes, repeat].filter(Boolean).join(' · '),
        note: input.goal_id ? null : 'Goes under Everyday tasks',
      };
    }
    case 'rescheduleTask': {
      const at = when(input.date, input.time);
      return {
        Icon: CalendarClock,
        heading: 'Move a task',
        title: str(input.task_title) ?? 'A pending task',
        details: at ? `To ${at}` : 'New time',
        note: str(input.reason),
      };
    }
    case 'createGoal': {
      const target = friendlyDate(input.target_date);
      return {
        Icon: Target,
        heading: 'New goal',
        title: str(input.title) ?? 'New goal',
        details: [str(input.category), target ? `by ${target}` : null].filter(Boolean).join(' · '),
        note: input.with_plan ? 'With an AI-generated starting schedule' : null,
      };
    }
  }
}

/**
 * A write the coach proposed. Nothing happens until the user taps Confirm;
 * the server then runs the stored proposal (not anything sent from here).
 */
interface CurrentTask {
  title: string;
  scheduled_date: string;
  scheduled_time: string | null;
  status: string;
}

/** How long to keep checking on an action another tab or an earlier tap is running. */
const POLL_MS = 4_000;
const POLL_LIMIT = 15;

export default function ActionCard({ messageId, action: initial, disabled = false }: ActionCardProps) {
  const [action, setAction] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'confirm' | 'decline' | null>(null);
  const [stalled, setStalled] = useState(false);
  const [current, setCurrent] = useState<CurrentTask | 'missing' | null>(null);
  const polls = useRef(0);
  const view = describe(action);
  const input = (action.input ?? {}) as Input;
  const taskId = action.name === 'rescheduleTask' ? str(input.task_id) : null;

  const decide = useCallback(
    async (decision: 'confirm' | 'decline') => {
      setPending(decision);
      setError(null);
      try {
        const response = await fetch('/api/ai/actions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messageId, toolCallId: action.toolCallId, decision }),
        });
        const payload = (await response.json().catch(() => ({}))) as { action?: StoredAction; error?: string };
        if (!response.ok || !payload.action) throw new Error(payload.error ?? 'That did not go through. Try again.');
        setAction(payload.action);
        if (payload.action.status !== 'running') setStalled(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'That did not go through. Try again.');
      } finally {
        setPending(null);
      }
    },
    [action.toolCallId, messageId],
  );

  // Another tab, or an earlier tap whose response was lost, is running this
  // action. Check back until it settles; after a while stop and offer a
  // manual check, which also lets a run that died be picked up again.
  useEffect(() => {
    if (action.status !== 'running' || pending || stalled) return;
    if (polls.current >= POLL_LIMIT) {
      const timer = setTimeout(() => setStalled(true), 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      polls.current += 1;
      void decide('confirm');
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [action.status, decide, pending, stalled]);

  // A move names the task by id; show which task that really is, and when it
  // is now, rather than trusting the title the model wrote on the card.
  const supabase = useMemo(() => createClient(), []);
  useEffect(() => {
    if (!taskId || (action.status !== 'proposed' && action.status !== 'running')) return;
    let cancelled = false;
    void supabase
      .from('tasks')
      .select('title, scheduled_date, scheduled_time, status')
      .eq('id', taskId)
      .maybeSingle()
      .then(({ data }: { data: unknown }) => {
        if (!cancelled) setCurrent((data as CurrentTask | null) ?? 'missing');
      });
    return () => {
      cancelled = true;
    };
  }, [action.status, supabase, taskId]);

  const mismatch =
    current && current !== 'missing' && str(input.task_title)?.toLowerCase() !== current.title.trim().toLowerCase();
  const busy = pending !== null || (action.status === 'running' && !stalled);
  const open = action.status === 'proposed' || action.status === 'running';

  return (
    <div
      className={`ml-0 mr-auto mb-3 w-full max-w-[85%] rounded-2xl border p-4 text-sm md:max-w-[75%] ${
        action.status === 'done'
          ? 'border-success/30 bg-success/10'
          : action.status === 'failed'
            ? 'border-danger/30 bg-danger/10'
            : action.status === 'declined'
              ? 'border-border bg-surface opacity-70'
              : 'border-primary/30 bg-bg/90'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-primary/10 p-2 text-primary-ink">
          <view.Icon size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted">{view.heading}</p>
          <p className="mt-0.5 break-words font-semibold text-fg">{view.title}</p>
          {view.details && <p className="mt-0.5 text-xs text-fg-soft">{view.details}</p>}
          {view.note && <p className="mt-1 text-xs text-muted">{view.note}</p>}
          {open && current === 'missing' && (
            <p className="mt-1 text-xs text-warning-ink">That task no longer exists.</p>
          )}
          {open && current && current !== 'missing' && (
            <p className={`mt-1 text-xs ${mismatch ? 'text-warning-ink' : 'text-muted'}`}>
              {mismatch ? `Careful: this would move “${current.title}”. ` : ''}
              Currently {when(current.scheduled_date, current.scheduled_time?.slice(0, 5) ?? null)}
            </p>
          )}
          {stalled && action.status === 'running' && (
            <p className="mt-2 text-xs text-warning-ink">This is taking longer than expected. Check again in a moment.</p>
          )}

          {action.status === 'done' && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-success-ink">
              <Check size={14} className="mt-px flex-shrink-0" />
              <span>
                {action.summary ?? 'Done.'}{' '}
                {action.href && (
                  <Link href={action.href} className="font-medium underline underline-offset-2">
                    Open
                  </Link>
                )}
              </span>
            </p>
          )}
          {action.status === 'failed' && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-danger-ink">
              <AlertTriangle size={14} className="mt-px flex-shrink-0" />
              <span>{action.summary ?? 'This could not be applied. Nothing was changed.'}</span>
            </p>
          )}
          {action.status === 'declined' && <p className="mt-2 text-xs text-muted">Dismissed — nothing changed.</p>}
          {error && (
            <p role="alert" className="mt-2 text-xs text-danger-ink">
              {error}
            </p>
          )}

          {open && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled || busy || Boolean(mismatch) || current === 'missing'}
                onClick={() => {
                  polls.current = 0;
                  setStalled(false);
                  void decide('confirm');
                }}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-white transition hover:bg-primary-hover disabled:opacity-50"
              >
                {pending === 'confirm' || (action.status === 'running' && !stalled) ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                {stalled ? 'Check again' : 'Confirm'}
              </button>
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => void decide('decline')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-4 text-xs font-medium text-fg-soft transition hover:bg-surface-3 disabled:opacity-50"
              >
                {pending === 'decline' ? <Loader2 size={14} className="animate-spin" /> : <X size={14} />}
                Not now
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
