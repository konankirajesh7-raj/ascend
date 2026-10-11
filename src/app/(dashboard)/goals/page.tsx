'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Plus, Target } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GradientText from '@/components/ui/GradientText';
import GoalCard from '@/components/goals/GoalCard';
import { useGoals } from '@/lib/hooks/useGoals';
import type { GoalStatus } from '@/types/goals';

export default function GoalsPage() {
  const { goals, isLoading } = useGoals();
  const [status, setStatus] = useState<GoalStatus | 'all'>('all');
  const [sort, setSort] = useState('recent');

  const visibleGoals = useMemo(() => {
    return goals
      .filter((goal) => status === 'all' || goal.status === status)
      .sort((a, b) => {
        if (sort === 'alphabetical') return a.title.localeCompare(b.title);
        if (sort === 'progress') return b.progress_pct - a.progress_pct;
        return b.created_at.localeCompare(a.created_at);
      });
  }, [goals, sort, status]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">
            <GradientText>
              Your Goals
            </GradientText>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Keep every daily routine visibly anchored to the big aspiration it serves.
          </p>
        </div>

        <Link
          href="/goals/new"
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-primary/25 hover:bg-primary/90 transition-all w-fit"
        >
          <Plus size={16} /> New Goal
        </Link>
      </header>

      {/* Filter and Sort bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-surface p-1 border border-border">
          {(['all', 'active', 'completed', 'paused', 'archived'] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatus(value)}
              className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition-colors ${
                status === value
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-muted hover:text-fg'
              }`}
            >
              {value}
            </button>
          ))}
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-fg focus:border-primary focus:outline-none"
        >
          <option value="recent">Most recent</option>
          <option value="progress">Highest progress</option>
          <option value="alphabetical">Alphabetical</option>
        </select>
      </div>

      {/* Content */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted">Loading your goals...</div>
      ) : visibleGoals.length === 0 ? (
        <GlassCard className="p-12 text-center border-dashed">
          <Target className="mx-auto mb-3 text-primary/60" size={36} />
          <h3 className="font-semibold text-fg">No goals found</h3>
          <p className="mt-1 text-xs text-muted">
            {status === 'all'
              ? 'Start by creating your first ambitious goal.'
              : `No goals currently marked as "${status}".`}
          </p>
          <Link
            href="/goals/new"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white"
          >
            <Plus size={14} /> Create Goal
          </Link>
        </GlassCard>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {visibleGoals.map((goal) => (
            <GoalCard key={goal.id} goal={goal} />
          ))}
        </div>
      )}
    </div>
  );
}
