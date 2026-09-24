'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, IndianRupee, Loader2 } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { feeSummary, type InsightItem, type InsightNotice } from '@/lib/circulars/insights';
import { formatDay } from '@/lib/circulars/logic';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { localDateString } from '@/lib/utils/dates';

/**
 * Every fee across the notices in the plan: what is owed, by when, the fines
 * if late, and one tap to mark one paid (which also ticks its task).
 */

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

function when(days: number | null, due: string | null) {
  if (days === null || !due) return { text: 'No date given', tone: 'text-white/45' };
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} late`, tone: 'text-red-300' };
  if (days === 0) return { text: 'Due today', tone: 'text-red-300' };
  if (days <= 3) return { text: `Due ${formatDay(due)} (${days}d)`, tone: 'text-amber-200' };
  return { text: `Due ${formatDay(due)}`, tone: 'text-white/55' };
}

export default function FeeTracker({ refreshKey }: { refreshKey?: unknown }) {
  const [summary, setSummary] = useState<ReturnType<typeof feeSummary> | null>(null);
  const [paying, setPaying] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const user = await resolveUserFast(supabase);
    if (!user) return;
    const { data: notices } = await supabase.from('circulars').select('id, title, status').eq('user_id', user.id).eq('status', 'committed');
    const rows = (notices ?? []) as InsightNotice[];
    if (!rows.length) {
      setSummary(null);
      return;
    }
    const { data: items } = await supabase
      .from('circular_items')
      .select('id, circular_id, kind, title, details, due_date, amount, done, task_id')
      .eq('user_id', user.id)
      .eq('kind', 'fee')
      .in('circular_id', rows.map((row) => row.id));
    setSummary(feeSummary(rows, (items ?? []) as InsightItem[], localDateString()));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, refreshKey]);

  const markPaid = async (item: InsightItem) => {
    setPaying(item.id);
    try {
      const { error } = await createClient().rpc('set_circular_item_done', { p_item_id: item.id, p_done: true });
      if (error) throw error;
      toastSuccess(`Marked “${item.title}” as paid`);
      await load();
    } catch {
      toastError('Could not mark that fee as paid.');
    } finally {
      setPaying(null);
    }
  };

  if (!summary || (!summary.unpaid.length && !summary.paid.length)) return null;

  return (
    <section aria-labelledby="fees-heading" className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="fees-heading" className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-white/60">
          <IndianRupee size={15} className="text-[#64FFDA]" /> Fees
        </h2>
        <p className="text-sm text-white">
          {summary.totalDue ? (
            <>
              <b>{rupees(summary.totalDue)}</b> to pay
              {summary.overdue ? <span className="text-red-300"> · {summary.overdue} late</span> : null}
            </>
          ) : (
            <span className="text-emerald-300">All paid</span>
          )}
          {summary.totalPaid ? <span className="text-white/45"> · {rupees(summary.totalPaid)} paid</span> : null}
        </p>
      </div>

      {summary.unpaid.map(({ item, notice, days }) => {
        const due = when(days, item.due_date);
        return (
          <div key={item.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-white">
                {item.title.replace(/\s*—\s*₹[\d,]+$/, '')} {item.amount ? <b className="text-white">{rupees(item.amount)}</b> : null}
              </p>
              <p className="truncate text-[11px]">
                <span className={due.tone}>{due.text}</span>
                <Link href={`/inbox/${item.circular_id}`} className="text-white/40 hover:text-white/70">
                  {' '}
                  · {notice}
                </Link>
              </p>
            </div>
            <button
              type="button"
              onClick={() => void markPaid(item)}
              disabled={paying !== null}
              className="inline-flex min-h-9 flex-shrink-0 items-center gap-1 rounded-lg border border-emerald-400/40 px-2.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-50"
            >
              {paying === item.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} Paid
            </button>
          </div>
        );
      })}

      {summary.fines.map((fine) => (
        <p key={`${fine.notice}-${fine.text}`} className="flex items-start gap-1.5 text-[11px] text-amber-200/80">
          <AlertTriangle size={11} className="mt-0.5 flex-shrink-0" /> If late: {fine.text.replace(/^late fine\s*:?\s*/i, '')} ({fine.notice})
        </p>
      ))}
    </section>
  );
}
