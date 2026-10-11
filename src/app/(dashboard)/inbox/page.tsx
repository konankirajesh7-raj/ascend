'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarDays, ChevronRight, Loader2, Inbox as InboxIcon, Sparkles } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { CardSkeleton } from '@/components/ui/Skeletons';
import NewNotice from '@/components/circulars/NewNotice';
import GmailInbox from '@/components/circulars/GmailInbox';
import SharedStatus from '@/components/circulars/SharedStatus';
import NoticeBoards from '@/components/circulars/NoticeBoards';
import FeeTracker from '@/components/circulars/FeeTracker';
import { sourceLine } from '@/components/circulars/AutoAdded';
import { PriorityBadge, ProgressRing, dueLabel } from '@/components/circulars/bits';
import { useCircularList, type CircularSummary } from '@/lib/hooks/useCirculars';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { formatDay } from '@/lib/circulars/logic';

const STATUS_LABEL: Record<CircularSummary['status'], string> = {
  processing: 'Reading…',
  ready: 'Review and add',
  failed: 'Could not read',
  committed: 'In your plan',
  dismissed: 'Dismissed',
  superseded: 'Replaced',
};

function NoticeCard({ circular, today }: { circular: CircularSummary; today: string | null }) {
  // The date is only known in the browser; until then no "due in 2 days".
  const due = circular.next_due && today ? dueLabel(circular.next_due, today) : null;
  const from = sourceLine(circular);
  const added = circular.status === 'committed' && circular.auto_added;
  return (
    <Link
      href={`/inbox/${circular.id}`}
      className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-card transition hover:border-primary/40 hover:bg-surface-2"
    >
      {circular.status === 'committed' || circular.status === 'superseded' ? (
        <ProgressRing done={circular.items_done} total={circular.items_total} size={48} />
      ) : (
        <span className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full ${circular.status === 'failed' ? 'bg-danger/15 text-danger-ink' : 'bg-primary/10 text-primary-ink'}`}>
          {circular.status === 'processing' ? <Loader2 size={20} className="animate-spin" /> : circular.status === 'failed' ? <AlertTriangle size={20} /> : <InboxIcon size={20} />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={circular.priority} />
          <span className={`text-[11px] font-medium ${circular.status === 'ready' ? 'text-primary-ink' : 'text-muted'}`}>{STATUS_LABEL[circular.status]}</span>
          {added && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-semibold text-primary-ink">
              <Sparkles size={10} aria-hidden="true" /> Added automatically
            </span>
          )}
          {circular.applies_to_me === 'no' && <span className="text-[11px] text-muted">· probably not for you</span>}
        </div>
        <p className="mt-0.5 truncate text-sm font-semibold text-fg">{circular.title}</p>
        <p className="truncate text-xs text-muted">
          {from ?? circular.department ?? 'College notice'}
          {circular.next_due && ` · next ${formatDay(circular.next_due)}`}
          {due && <span className={due.includes('late') ? ' text-danger-ink' : ' text-warning-ink'}> ({due})</span>}
        </p>
        {/* Why the planner left it for the student, when it looked at it. */}
        {circular.status === 'ready' && circular.auto_reason && (
          <p className="mt-0.5 truncate text-xs text-fg-soft">Waiting for you: {circular.auto_reason}</p>
        )}
      </div>
      <ChevronRight size={18} className="flex-shrink-0 text-subtle" />
    </Link>
  );
}

type Tab = 'review' | 'auto' | 'all';

function Section({ title, notices, today, faded = false }: { title: string; notices: CircularSummary[]; today: string | null; faded?: boolean }) {
  if (!notices.length) return null;
  return (
    <section className={`space-y-2 ${faded ? 'opacity-70' : ''}`}>
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h2>
      {notices.map((circular) => (
        <NoticeCard key={circular.id} circular={circular} today={today} />
      ))}
    </section>
  );
}

export default function InboxPage() {
  const { circulars, isLoading, reload } = useCircularList();
  const today = useClientToday();
  const toReview = circulars.filter((c) => c.status === 'ready' || c.status === 'processing' || c.status === 'failed');
  const tracking = circulars.filter((c) => c.status === 'committed');
  const added = tracking.filter((c) => c.auto_added);
  const archived = circulars.filter((c) => c.status === 'superseded');

  // Open on what needs the student; with nothing to review, show everything.
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab: Tab = chosen ?? (toReview.length ? 'review' : 'all');
  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: 'review', label: 'To review', count: toReview.length },
    { key: 'auto', label: 'Added automatically', count: added.length },
    { key: 'all', label: 'All', count: circulars.length },
  ];

  return (
    <PageTransition className="min-h-screen bg-bg p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold text-fg">College notices</h1>
            <p className="mt-1 text-sm text-muted">Upload a circular — get its deadlines, documents and tasks, planned into your week.</p>
          </div>
          <Link href="/calendar" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-sm text-fg-soft hover:bg-surface-2">
            <CalendarDays size={16} /> Deadline calendar
          </Link>
        </header>

        <Suspense fallback={null}>
          <SharedStatus />
        </Suspense>

        <ErrorBoundary section="Add a notice">
          <NewNotice />
        </ErrorBoundary>

        <ErrorBoundary section="Gmail imports">
          <GmailInbox />
        </ErrorBoundary>

        <ErrorBoundary section="Fees">
          <FeeTracker refreshKey={circulars} />
        </ErrorBoundary>

        <ErrorBoundary section="Notice board">
          <NoticeBoards onImported={() => void reload()} />
        </ErrorBoundary>

        {isLoading ? (
          <CardSkeleton />
        ) : !circulars.length ? (
          <p className="text-center text-sm text-muted">No notices yet. Add one above, or try the sample.</p>
        ) : (
          <>
            <div role="tablist" aria-label="Notices" className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface-2 p-1">
              {tabs.map(({ key, label, count }) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  id={`inbox-tab-${key}`}
                  aria-selected={tab === key}
                  aria-controls="inbox-panel"
                  onClick={() => setChosen(key)}
                  className={`inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors ${
                    tab === key ? 'bg-surface text-fg shadow-card' : 'text-fg-soft hover:text-fg'
                  }`}
                >
                  {label}
                  <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${tab === key ? 'bg-primary-soft text-primary-ink' : 'bg-surface-3 text-muted'}`}>{count}</span>
                </button>
              ))}
            </div>

            <div role="tabpanel" id="inbox-panel" aria-labelledby={`inbox-tab-${tab}`} className="space-y-6">
              {tab === 'review' &&
                (toReview.length ? (
                  <Section title="To review" notices={toReview} today={today} />
                ) : (
                  <p className="text-center text-sm text-muted">Nothing is waiting for you.</p>
                ))}

              {tab === 'auto' &&
                (added.length ? (
                  <>
                    <p className="text-xs text-muted">
                      These went into your plan on their own because the dates were clear and the source is one you trust. Open one to undo it.
                    </p>
                    <Section title="Added automatically" notices={added} today={today} />
                  </>
                ) : (
                  <p className="text-center text-sm text-muted">
                    Nothing has been added automatically yet. Notices from a board you watch are added when their dates are clear — you can change this in Settings.
                  </p>
                ))}

              {tab === 'all' && (
                <>
                  <Section title="To review" notices={toReview} today={today} />
                  <Section title="Tracking" notices={tracking} today={today} />
                  <Section title="Replaced by revisions" notices={archived} today={today} faded />
                </>
              )}
            </div>
          </>
        )}
      </div>
    </PageTransition>
  );
}
