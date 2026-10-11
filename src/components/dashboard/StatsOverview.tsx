'use client';

import { tintStyle } from '@/lib/utils/tint';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { format, subDays } from 'date-fns';
import { Award, ChevronDown, Flame, Target, Trophy, TrendingUp, Zap } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import AnimatedCounter from '@/components/ui/AnimatedCounter';
import ProgressBar from '@/components/ui/ProgressBar';
import StreakFlame from '@/components/three/StreakFlame';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { getLevelForPoints, getProgressToNextLevel } from '@/lib/utils/levels';
import { getBadgeDefinition, useEarnedBadges, type BadgeDefinition } from '@/lib/utils/badges';

export function StatsOverview() {
  const { stats, tasks, isLoading, error } = useProgressStats();
  const { earned, isLoading: badgesLoading } = useEarnedBadges();
  const [collapsed, setCollapsed] = useState(false);

  // "This week" is the last seven scheduled days — the all-time rate that used
  // to sit here never moved once a user had a few hundred tasks behind them.
  const weeklyConsistency = useMemo(() => {
    const from = format(subDays(new Date(), 6), 'yyyy-MM-dd');
    const to = format(new Date(), 'yyyy-MM-dd');
    const weekTasks = tasks.filter(
      (task) => task.scheduled_date >= from && task.scheduled_date <= to
    );
    const completed = weekTasks.filter((task) => task.status === 'completed').length;
    return {
      total: weekTasks.length,
      completed,
      pct: weekTasks.length > 0 ? Math.round((completed / weekTasks.length) * 100) : 0,
    };
  }, [tasks]);

  const recentBadges = useMemo(() => {
    const decorated = earned.map((row) => ({ row, definition: getBadgeDefinition(row.slug) }));
    return decorated
      .filter(
        (entry): entry is { row: (typeof earned)[number]; definition: BadgeDefinition } =>
          entry.definition !== undefined
      )
      .slice(0, 3);
  }, [earned]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3, 4, 5, 6].map((item) => (
          <GlassCard key={item} className="h-32 animate-pulse bg-surface-2">
            <span />
          </GlassCard>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <GlassCard className="p-5 text-sm text-danger-ink">
        Progress metrics are temporarily unavailable.
      </GlassCard>
    );
  }

  const currentLevelInfo = getLevelForPoints(stats.totalPoints);
  const nextLevelProgress = getProgressToNextLevel(stats.totalPoints);

  return (
    <div>
      {/* Collapsible on small screens so the stats panel never buries today's tasks. */}
      <button
        type="button"
        onClick={() => setCollapsed((value) => !value)}
        aria-expanded={!collapsed}
        className="mb-3 flex w-full items-center justify-between rounded-xl border border-border bg-surface px-4 py-2 text-xs font-semibold uppercase tracking-wider text-fg-soft sm:hidden"
      >
        <span>Your numbers</span>
        <ChevronDown
          size={16}
          className={`transition-transform ${collapsed ? '' : 'rotate-180'}`}
        />
      </button>

      <div
        className={`${collapsed ? 'hidden sm:grid' : 'grid'} grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3`}
      >
        {/* 1. Level & XP */}
        <GlassCard className="relative flex flex-col justify-between overflow-hidden p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                Level {stats.currentLevel}
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                style={tintStyle(currentLevelInfo.color)}
              >
                {currentLevelInfo.name}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-fg">
                <AnimatedCounter value={nextLevelProgress.current} />
              </span>
              <span className="text-xs text-muted">/ {nextLevelProgress.needed} XP to next</span>
            </div>
          </div>
          <div className="mt-4">
            <ProgressBar value={nextLevelProgress.percentage} color={currentLevelInfo.color} />
          </div>
        </GlassCard>

        {/* 2. Current + longest streak with StreakFlame */}
        <GlassCard className="relative flex items-center justify-between overflow-hidden p-5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warning-ink">
              <Flame size={14} />
              <span>Streak</span>
            </div>
            <p className="mt-1 text-3xl font-extrabold text-fg">
              <AnimatedCounter value={stats.currentStreak} />
              <span className="ml-1 text-sm font-normal text-muted">days</span>
            </p>
            {/* Falling back to the current streak used to inflate a user's best. */}
            <p className="mt-1 text-[11px] text-muted">Best streak: {stats.longestStreak} days</p>
          </div>

          {stats.currentStreak > 0 && (
            <div className="-mr-2 flex h-16 w-16 items-center justify-center">
              <StreakFlame streakLength={stats.currentStreak} size={60} />
            </div>
          )}
        </GlassCard>

        {/* 3. Total + weekly points */}
        <GlassCard className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary-ink">
              <Trophy size={14} />
              <span>Total XP</span>
            </div>
            <p className="mt-1 text-3xl font-extrabold text-fg">
              <AnimatedCounter value={stats.totalPoints} />
              <span className="ml-1 text-xs font-semibold text-primary-ink">XP</span>
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted">
            <span>Weekly gain:</span>
            <span className="font-semibold text-success-ink">
              +<AnimatedCounter value={stats.weeklyPoints} /> XP
            </span>
          </div>
        </GlassCard>

        {/* 4. Tasks completed */}
        <GlassCard className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-success-ink">
              <Zap size={14} />
              <span>Completed</span>
            </div>
            <p className="mt-1 text-3xl font-extrabold text-fg">
              <AnimatedCounter value={stats.tasksCompleted} />
              <span className="ml-1 text-xs font-normal text-muted">
                / {stats.tasksTotal} tasks
              </span>
            </p>
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted">
            <span>All-time rate:</span>
            <span className="font-semibold text-fg">
              {stats.tasksTotal > 0
                ? Math.round((stats.tasksCompleted / stats.tasksTotal) * 100)
                : 0}
              %
            </span>
          </div>
        </GlassCard>

        {/* 5. Weekly consistency + active goals */}
        <GlassCard className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-info-ink">
              <TrendingUp size={14} />
              <span>This week</span>
            </div>
            <p className="mt-1 text-3xl font-extrabold text-fg">
              {weeklyConsistency.pct}
              <span className="ml-0.5 text-lg">%</span>
            </p>
            <p className="mt-1 text-[11px] text-muted">
              {weeklyConsistency.total > 0
                ? `${weeklyConsistency.completed} of ${weeklyConsistency.total} tasks in the last 7 days`
                : 'Nothing scheduled in the last 7 days'}
            </p>
          </div>
          <Link
            href="/goals"
            className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted transition-colors hover:text-fg"
          >
            <span className="flex items-center gap-1.5">
              <Target size={13} /> Active goals
            </span>
            <span className="font-semibold text-fg">{stats.activeGoals}</span>
          </Link>
        </GlassCard>

        {/* 6. Recent badges */}
        <GlassCard className="flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-warning-ink">
                <Award size={14} />
                <span>Badges</span>
              </div>
              <Link href="/badges" className="text-[11px] text-muted hover:text-fg">
                View all
              </Link>
            </div>

            {badgesLoading ? (
              <p className="mt-3 text-xs text-subtle">Checking your trophy case…</p>
            ) : recentBadges.length > 0 ? (
              <div className="mt-3 flex items-center gap-2">
                {recentBadges.map(({ row, definition }) => (
                  <Link
                    key={row.id}
                    href="/badges"
                    title={`${definition.name} — earned ${format(new Date(row.earnedAt), 'd MMM yyyy')}`}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-surface-2 text-2xl transition-transform hover:scale-110"
                  >
                    {definition.icon}
                  </Link>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-muted">
                None yet. Your first task completion unlocks one.
              </p>
            )}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-border pt-2 text-xs text-muted">
            <span>Unlocked:</span>
            <span className="font-semibold text-fg">{earned.length}</span>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

export default StatsOverview;
