'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarClock, MessageSquare, RefreshCw, ScrollText } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import GlassCard from '@/components/ui/GlassCard';
import ChatInterface from '@/components/coach/ChatInterface';
import SummaryCard from '@/components/coach/SummaryCard';
import AdjustmentProposal from '@/components/coach/AdjustmentProposal';
import EmptyState from '@/components/ui/EmptyState';
import { useSummaries } from '@/lib/hooks/useSummaries';
import { toastError, toastSuccess } from '@/components/ui/toast';

type Tab = 'chat' | 'summaries';

export default function CoachPage() {
  const [tab, setTab] = useState<Tab>('chat');
  const {
    summaries,
    proposal,
    isLoading,
    error,
    requestProposal,
    isProposing,
    dismissProposal,
    applyProposal,
  } = useSummaries();

  return (
    <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold text-white">Your coach</h1>
            <p className="mt-1 text-sm text-white/60">
              Grounded in what you actually did — not what you meant to do.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Coach sections"
            className="flex rounded-2xl border border-white/10 bg-white/5 p-1"
          >
            {(
              [
                ['chat', 'Chat', MessageSquare],
                ['summaries', 'Reviews', ScrollText],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                role="tab"
                type="button"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                className={`flex min-h-11 items-center gap-2 rounded-xl px-4 text-sm font-medium transition ${
                  tab === value
                    ? 'bg-[#64FFDA]/15 text-[#64FFDA]'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Icon size={15} />
                {label}
                {value === 'summaries' && summaries.length > 0 && (
                  <span className="rounded-full bg-white/10 px-1.5 text-[10px]">
                    {summaries.length}
                  </span>
                )}
              </button>
            ))}
          </div>
        </header>

        {tab === 'chat' ? (
          <ChatInterface />
        ) : (
          <div className="space-y-5">
            {/* A proposal outranks the summaries — it is the one thing here that
                asks the user to make a decision. */}
            {proposal ? (
              <AdjustmentProposal
                proposal={proposal}
                onAccept={async (accepted) => {
                  try {
                    await applyProposal(accepted);
                    toastSuccess('Your timetable is updated.');
                  } catch (err) {
                    toastError(
                      err instanceof Error && err.message
                        ? `Nothing was changed: ${err.message}`
                        : 'Nothing was changed. Try again in a moment.',
                    );
                    throw err;
                  }
                }}
                onReject={dismissProposal}
              />
            ) : (
              <GlassCard className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-[#64FFDA]/15 p-2 text-[#64FFDA]">
                    <CalendarClock size={18} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">Timetable adjustment</p>
                    <p className="mt-0.5 text-xs text-white/60">
                      Ask the coach to look at what has been slipping and propose new time slots.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void requestProposal()}
                  disabled={isProposing}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#64FFDA]/40 px-4 text-sm font-medium text-[#64FFDA] transition hover:bg-[#64FFDA]/10 disabled:opacity-50"
                >
                  <RefreshCw size={15} className={isProposing ? 'animate-spin' : undefined} />
                  {isProposing ? 'Reviewing your week…' : 'Review my schedule'}
                </button>
              </GlassCard>
            )}

            {error && (
              <p className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {error}
              </p>
            )}

            {isLoading ? (
              <div className="space-y-4" aria-busy="true">
                {[0, 1].map((index) => (
                  <div key={index} className="h-40 animate-pulse rounded-2xl bg-white/5" />
                ))}
              </div>
            ) : summaries.length === 0 ? (
              <EmptyState
                icon={ScrollText}
                title="No reviews yet"
                description="Your first daily summary lands at the end of the day, and the weekly review on Sunday. Complete a task or two and they will have something honest to say."
                action={
                  <Link
                    href="/dashboard"
                    className="inline-flex min-h-11 items-center rounded-xl border border-[#64FFDA]/40 px-4 text-sm font-medium text-[#64FFDA] transition hover:bg-[#64FFDA]/10"
                  >
                    Go to today
                  </Link>
                }
              />
            ) : (
              <div className="space-y-4">
                {summaries.map((summary) => (
                  <SummaryCard key={summary.id} summary={summary} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </PageTransition>
  );
}
