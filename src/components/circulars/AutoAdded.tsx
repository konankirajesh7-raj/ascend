'use client';

import { useState } from 'react';
import { Info, Loader2, Sparkles, Undo2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import type { Circular, CircularSource } from '@/types/circulars';

export const SOURCE_LABEL: Record<CircularSource, string> = {
  upload: 'Upload',
  paste: 'Pasted',
  sample: 'Sample',
  whatsapp: 'WhatsApp',
  notice_board: 'Notice board',
  gmail: 'Gmail',
};

/** "Notice board · college.ac.in" — where a notice came from, when that is worth saying. */
export function sourceLine(circular: Pick<Circular, 'source' | 'origin'>): string | null {
  if (circular.source === 'upload' || circular.source === 'paste' || circular.source === 'sample') return null;
  const sender = circular.origin?.sender?.trim();
  return sender ? `${SOURCE_LABEL[circular.source]} · ${sender}` : SOURCE_LABEL[circular.source];
}

/**
 * Shown on a notice the planner added by itself: what happened, and the way
 * back. Undo takes out exactly what that one add created.
 */
export function AutoAddedBanner({
  circular,
  tasks,
  onUndo,
}: {
  circular: Pick<Circular, 'source' | 'origin'>;
  tasks: number;
  onUndo: () => Promise<{ tasks: number }>;
}) {
  const [undoing, setUndoing] = useState(false);
  const from = sourceLine(circular);

  const undo = async () => {
    setUndoing(true);
    try {
      const result = await onUndo();
      toastSuccess(
        `${result.tasks} ${result.tasks === 1 ? 'task' : 'tasks'} taken out of your plan. Review the notice below to add them again.`,
      );
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not undo that.');
    } finally {
      setUndoing(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-primary/25 bg-primary-soft p-4" role="status">
      <Sparkles size={18} className="flex-shrink-0 text-primary-ink" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-fg">
          Added to your plan automatically{tasks > 0 ? ` — ${tasks} ${tasks === 1 ? 'task' : 'tasks'}` : ''}
        </p>
        <p className="text-xs text-muted">
          {from ? `${from}. ` : ''}Each step sits in your free time before its deadline. Not right? Undo removes all of it.
        </p>
      </div>
      <button
        type="button"
        onClick={() => void undo()}
        disabled={undoing}
        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border-strong bg-surface px-4 text-sm font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-60"
      >
        {undoing ? <Loader2 size={15} className="animate-spin" /> : <Undo2 size={15} />} Undo
      </button>
    </div>
  );
}

/** Why a notice that arrived on its own is waiting here instead of being added. */
export function AutoReason({ circular }: { circular: Pick<Circular, 'source' | 'origin' | 'auto_reason'> }) {
  if (!circular.auto_reason) return null;
  const from = sourceLine(circular);
  return (
    <p className="flex items-start gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-muted">
      <Info size={14} className="mt-0.5 flex-shrink-0 text-info-ink" aria-hidden="true" />
      <span>
        <span className="font-semibold text-fg-soft">Waiting for you{from ? ` · ${from}` : ''}.</span> {circular.auto_reason}
      </span>
    </p>
  );
}
