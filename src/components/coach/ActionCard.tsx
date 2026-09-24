'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, CalendarClock, Check, Loader2, Target, X, AlertTriangle } from 'lucide-react';
import type { StoredAction } from '@/lib/ai/actionTypes';

interface ActionCardProps {
  messageId: string;
  action: StoredAction;
  /** True while the reply is still streaming — the proposal isn't saved yet. */
  disabled?: boolean;
}

type Input = Record<string, unknown>;

const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

function friendlyDate(value: unknown) {
  const date = str(value);
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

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
      const when = [friendlyDate(input.date), str(input.time)].filter(Boolean).join(' at ');
      const minutes = typeof input.duration_minutes === 'number' ? `${Math.round(input.duration_minutes)} min` : null;
      const repeat = RECURRENCE_LABEL[String(input.recurrence)] ?? null;
      return {
        Icon: CalendarPlus,
        heading: 'Add a task',
        title: str(input.title) ?? 'New task',
        details: [when, minutes, repeat].filter(Boolean).join(' · '),
        note: input.goal_id ? null : 'Goes under Everyday tasks',
      };
    }
    case 'rescheduleTask': {
      const when = [friendlyDate(input.date), str(input.time)].filter(Boolean).join(' at ');
      return {
        Icon: CalendarClock,
        heading: 'Move a task',
        title: str(input.task_title) ?? 'A pending task',
        details: when ? `To ${when}` : 'New time',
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
export default function ActionCard({ messageId, action: initial, disabled = false }: ActionCardProps) {
  const [action, setAction] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<'confirm' | 'decline' | null>(null);
  const view = describe(action);

  const decide = async (decision: 'confirm' | 'decline') => {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not go through. Try again.');
    } finally {
      setPending(null);
    }
  };

  const busy = pending !== null || action.status === 'running';
  const open = action.status === 'proposed' || action.status === 'running';

  return (
    <div
      className={`ml-0 mr-auto mb-3 w-full max-w-[85%] rounded-2xl border p-4 text-sm md:max-w-[75%] ${
        action.status === 'done'
          ? 'border-emerald-400/30 bg-emerald-400/10'
          : action.status === 'failed'
            ? 'border-red-400/30 bg-red-500/10'
            : action.status === 'declined'
              ? 'border-white/10 bg-white/5 opacity-70'
              : 'border-[#64FFDA]/30 bg-[#0A192F]/90'
      }`}
    >
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-[#64FFDA]/10 p-2 text-[#64FFDA]">
          <view.Icon size={16} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-white/50">{view.heading}</p>
          <p className="mt-0.5 break-words font-semibold text-white">{view.title}</p>
          {view.details && <p className="mt-0.5 text-xs text-white/70">{view.details}</p>}
          {view.note && <p className="mt-1 text-xs text-white/50">{view.note}</p>}

          {action.status === 'done' && (
            <p className="mt-2 flex items-start gap-1.5 text-xs text-emerald-200">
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
            <p className="mt-2 flex items-start gap-1.5 text-xs text-red-200">
              <AlertTriangle size={14} className="mt-px flex-shrink-0" />
              <span>{action.summary ?? 'This could not be applied. Nothing was changed.'}</span>
            </p>
          )}
          {action.status === 'declined' && <p className="mt-2 text-xs text-white/50">Dismissed — nothing changed.</p>}
          {error && (
            <p role="alert" className="mt-2 text-xs text-red-300">
              {error}
            </p>
          )}

          {open && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => void decide('confirm')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#64FFDA] px-4 text-xs font-semibold text-[#0A192F] transition hover:bg-[#8affe3] disabled:opacity-50"
              >
                {pending === 'confirm' || action.status === 'running' ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                Confirm
              </button>
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => void decide('decline')}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-white/80 transition hover:bg-white/10 disabled:opacity-50"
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
