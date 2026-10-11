'use client';

import { inkOf } from '@/lib/utils/tint';
import Link from 'next/link';
import { ChevronRight, Calendar } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import ProgressBar from '@/components/ui/ProgressBar';
import type { Goal } from '@/types/goals';
import { resolveGoalColor } from '@/styles/theme';

interface GoalCardProps {
  goal: Goal;
  className?: string;
}

export function GoalCard({ goal, className }: GoalCardProps) {
  const color = resolveGoalColor(goal.color);
  return (
    <Link href={`/goals/${goal.id}`} className="block group">
      <GlassCard
        className={`h-full p-5 md:p-6 transition-all duration-300 group-hover:-translate-y-1 group-hover:border-border-strong ${
          className || ''
        }`}
        style={{ borderLeftColor: color, borderLeftWidth: 4 }}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <span
              className="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-surface-2"
              style={{ color: inkOf(color) }}
            >
              {goal.category}
            </span>
            <h3 className="text-xl font-bold text-fg group-hover:text-primary-ink transition-colors">
              {goal.title}
            </h3>
          </div>

          <span className="rounded-full bg-surface-3 px-2.5 py-1 text-xs capitalize text-fg-soft">
            {goal.status}
          </span>
        </div>

        <p className="mt-3 line-clamp-2 text-sm text-muted leading-relaxed">
          {goal.description || 'No description provided.'}
        </p>

        {goal.target_date && (
          <div className="mt-4 flex items-center gap-1.5 text-xs text-muted">
            <Calendar size={13} />
            <span>Target: {goal.target_date}</span>
          </div>
        )}

        <div className="mt-5 pt-4 border-t border-border">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="text-muted">Progress</span>
            <span className="font-bold text-fg">{goal.progress_pct}%</span>
          </div>
          <ProgressBar value={goal.progress_pct} color={color} />
        </div>

        <div className="mt-4 flex items-center justify-end text-xs font-medium text-subtle group-hover:text-fg transition-colors">
          <span>View schedule</span>
          <ChevronRight size={14} className="ml-1" />
        </div>
      </GlassCard>
    </Link>
  );
}

export default GoalCard;
