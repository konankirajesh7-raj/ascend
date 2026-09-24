'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarDays, ChevronRight, Loader2, Inbox as InboxIcon } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { CardSkeleton } from '@/components/ui/Skeletons';
import NewNotice from '@/components/circulars/NewNotice';
import SharedStatus from '@/components/circulars/SharedStatus';
import NoticeBoards from '@/components/circulars/NoticeBoards';
import FeeTracker from '@/components/circulars/FeeTracker';
import { PriorityBadge, ProgressRing, dueLabel } from '@/components/circulars/bits';
import { useCircularList, type CircularSummary } from '@/lib/hooks/useCirculars';
import { formatDay } from '@/lib/circulars/logic';
import { localDateString } from '@/lib/utils/dates';

const STATUS_LABEL: Record<CircularSummary['status'], string> = {
  processing: 'Reading…',
  ready: 'Review and add',
  failed: 'Could not read',
  committed: 'In your plan',
  dismissed: 'Dismissed',
  superseded: 'Replaced',
};

function NoticeCard({ circular, today }: { circular: CircularSummary; today: string }) {
  const due = circular.next_due ? dueLabel(circular.next_due, today) : null;
  return (
    <Link
      href={`/inbox/${circular.id}`}
      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5 transition hover:border-[#64FFDA]/40 hover:bg-white/[0.07]"
    >
      {circular.status === 'committed' || circular.status === 'superseded' ? (
        <ProgressRing done={circular.items_done} total={circular.items_total} size={48} />
      ) : (
        <span className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full ${circular.status === 'failed' ? 'bg-red-500/15 text-red-300' : 'bg-[#64FFDA]/10 text-[#64FFDA]'}`}>
          {circular.status === 'processing' ? <Loader2 size={20} className="animate-spin" /> : circular.status === 'failed' ? <AlertTriangle size={20} /> : <InboxIcon size={20} />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={circular.priority} />
          <span className={`text-[11px] font-medium ${circular.status === 'ready' ? 'text-[#64FFDA]' : 'text-white/45'}`}>{STATUS_LABEL[circular.status]}</span>
          {circular.applies_to_me === 'no' && <span className="text-[11px] text-white/40">· probably not for you</span>}
        </div>
        <p className="mt-0.5 truncate text-sm font-semibold text-white">{circular.title}</p>
        <p className="truncate text-xs text-white/45">
          {circular.department ?? 'College notice'}
          {circular.next_due && ` · next ${formatDay(circular.next_due)}`}
          {due && <span className={due.includes('late') ? ' text-red-300' : ' text-amber-200'}> ({due})</span>}
        </p>
      </div>
      <ChevronRight size={18} className="flex-shrink-0 text-white/30" />
    </Link>
  );
}

export default function InboxPage() {
  const { circulars, isLoading, reload } = useCircularList();
  const today = localDateString();
  const toReview = circulars.filter((c) => c.status === 'ready' || c.status === 'processing' || c.status === 'failed');
  const tracking = circulars.filter((c) => c.status === 'committed');
  const archived = circulars.filter((c) => c.status === 'superseded');

  return (
    <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold text-white">College notices</h1>
            <p className="mt-1 text-sm text-white/60">Upload a circular — get its deadlines, documents and tasks, planned into your week.</p>
          </div>
          <Link href="/calendar" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
            <CalendarDays size={16} /> Deadline calendar
          </Link>
        </header>

        <Suspense fallback={null}>
          <SharedStatus />
        </Suspense>

        <ErrorBoundary section="Add a notice">
          <NewNotice />
        </ErrorBoundary>

        <ErrorBoundary section="Fees">
          <FeeTracker refreshKey={circulars} />
        </ErrorBoundary>

        <ErrorBoundary section="Notice board">
          <NoticeBoards onImported={() => void reload()} />
        </ErrorBoundary>

        {isLoading ? (
          <CardSkeleton />
        ) : (
          <>
            {toReview.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-white/60">To review</h2>
                {toReview.map((circular) => <NoticeCard key={circular.id} circular={circular} today={today} />)}
              </section>
            )}
            {tracking.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-white/60">Tracking</h2>
                {tracking.map((circular) => <NoticeCard key={circular.id} circular={circular} today={today} />)}
              </section>
            )}
            {archived.length > 0 && (
              <section className="space-y-2 opacity-70">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-white/60">Replaced by revisions</h2>
                {archived.map((circular) => <NoticeCard key={circular.id} circular={circular} today={today} />)}
              </section>
            )}
            {!circulars.length && (
              <p className="text-center text-sm text-white/45">No notices yet. Add one above, or try the sample.</p>
            )}
          </>
        )}
      </div>
    </PageTransition>
  );
}
