'use client';

import { useMemo } from 'react';
import { Flame, Sparkles } from 'lucide-react';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { useProgressStats } from '@/lib/hooks/useProgressStats';

function FlatProgressRing({ value }: { value: number }) {
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="relative size-14 shrink-0" role="img" aria-label={`${value}% of today's tasks completed`}>
      <svg viewBox="0 0 48 48" className="size-14 -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r={radius} fill="none" stroke="currentColor" strokeWidth="5" className="text-surface-3" />
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - value / 100)}
          className="text-primary transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[11px] font-bold tabular-nums text-fg">{value}%</span>
    </div>
  );
}

export default function TodayStats() {
  const today = useClientToday();
  const { stats, tasks, isLoading } = useProgressStats();
  const todayProgress = useMemo(() => {
    const rows = today ? tasks.filter((task) => task.scheduled_date === today) : [];
    const done = rows.filter((task) => task.status === 'completed').length;
    return { done, total: rows.length, pct: rows.length ? Math.round((done / rows.length) * 100) : 0 };
  }, [tasks, today]);

  return (
    <section data-tour="today-progress" aria-label="Today’s progress" className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-border bg-surface px-4 py-3">
      <div className="flex items-center gap-3">
        <FlatProgressRing value={todayProgress.pct} />
        <div>
          <p className="text-sm font-semibold text-fg">Today</p>
          <p className="text-xs text-muted">
            {!today ? 'Checking your day' : todayProgress.total ? `${todayProgress.done} of ${todayProgress.total} tasks done` : 'No tasks planned yet'}
          </p>
        </div>
      </div>
      <div className="h-8 w-px bg-border" aria-hidden="true" />
      <div className="flex items-center gap-2 text-sm">
        <Flame size={16} className="text-warning-ink" />
        <span className="text-muted">Streak</span>
        <span className="font-semibold tabular-nums text-fg">{isLoading ? '—' : `${stats.currentStreak}d`}</span>
      </div>
      <div className="flex items-center gap-2 text-sm">
        <Sparkles size={16} className="text-primary-ink" />
        <span className="text-muted">Points</span>
        <span className="font-semibold tabular-nums text-fg">{isLoading ? '—' : stats.totalPoints}</span>
      </div>
    </section>
  );
}
