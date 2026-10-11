'use client';

import { Suspense, use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Loader2, RotateCcw } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { CardSkeleton } from '@/components/ui/Skeletons';
import { toastError } from '@/components/ui/toast';
import { AutoAddedBanner, AutoReason } from '@/components/circulars/AutoAdded';
import CircularReview from '@/components/circulars/CircularReview';
import CircularTracker from '@/components/circulars/CircularTracker';
import { AlsoFound } from '@/components/circulars/SharedStatus';
import VerifyOnline from '@/components/circulars/VerifyOnline';
import { useCircular } from '@/lib/hooks/useCirculars';

export default function NoticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const notice = useCircular(id);
  const [retrying, setRetrying] = useState(false);
  const { circular } = notice;

  const readAgain = async () => {
    setRetrying(true);
    try {
      await notice.readAgain();
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not read the notice again.');
    } finally {
      setRetrying(false);
    }
  };

  const { stale } = notice;

  return (
    <PageTransition className="min-h-screen bg-bg p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-5">
        <Link href="/inbox" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
          <ArrowLeft size={16} /> All notices
        </Link>

        <Suspense fallback={null}>
          <AlsoFound />
        </Suspense>

        <ErrorBoundary section="Notice">
          {notice.isLoading ? (
            <CardSkeleton />
          ) : notice.missing || !circular ? (
            <p className="text-sm text-muted">This notice was not found.</p>
          ) : circular.status === 'processing' ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-6 py-12 text-center" role="status">
              <Loader2 size={28} className="animate-spin text-primary-ink" />
              <p className="text-base font-semibold text-fg">Still reading this notice…</p>
              <p className="text-xs text-muted">This page updates by itself.</p>
              {stale && (
                <button type="button" onClick={() => void readAgain()} disabled={retrying} className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm text-fg hover:bg-surface-3">
                  {retrying ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />} Taking too long — read again
                </button>
              )}
            </div>
          ) : circular.status === 'failed' ? (
            <div className="space-y-3 rounded-2xl border border-danger/30 bg-danger/10 p-5">
              <p className="flex items-center gap-2 font-semibold text-danger-ink">
                <AlertTriangle size={18} /> This notice could not be read
              </p>
              <p className="text-sm text-danger-ink">{circular.error ?? 'Something went wrong.'}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void readAgain()} disabled={retrying} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-surface-3 px-4 text-sm font-medium text-fg hover:bg-surface-3 disabled:opacity-60">
                  {retrying ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />} Read again
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await notice.dismiss().catch(() => undefined);
                    router.push('/inbox');
                  }}
                  className="min-h-10 rounded-xl px-4 text-sm text-fg-soft hover:bg-surface-3"
                >
                  Remove
                </button>
              </div>
            </div>
          ) : circular.status === 'ready' && circular.extraction ? (
            <div className="space-y-3">
              {/* It arrived on its own and the planner left it: say why. */}
              <AutoReason circular={circular} />
              <CircularReview
                circular={circular}
                onCommit={notice.commit}
                onDismiss={async () => {
                  await notice.dismiss();
                  router.push('/inbox');
                }}
              />
            </div>
          ) : circular.status === 'dismissed' ? (
            <p className="text-sm text-muted">You dismissed this notice.</p>
          ) : (
            <div className="space-y-4">
              {circular.status === 'committed' && circular.auto_added && circular.import_batch_id && (
                <AutoAddedBanner circular={circular} tasks={notice.items.filter((item) => item.task_id).length} onUndo={notice.undo} />
              )}
              <CircularTracker circular={circular} items={notice.items} onToggle={notice.setDone} onOpenFiles={notice.fileLinks} />
            </div>
          )}
        </ErrorBoundary>

        {circular && ['ready', 'committed', 'superseded'].includes(circular.status) && (
          <ErrorBoundary section="Check online">
            <VerifyOnline circularId={circular.id} />
          </ErrorBoundary>
        )}
      </div>
    </PageTransition>
  );
}
