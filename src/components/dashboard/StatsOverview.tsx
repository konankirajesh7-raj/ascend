'use client';

import GlassCard from '@/components/ui/GlassCard';
import AnimatedCounter from '@/components/ui/AnimatedCounter';
import ProgressBar from '@/components/ui/ProgressBar';
import StreakFlame from '@/components/three/StreakFlame';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { getLevelForPoints, getProgressToNextLevel } from '@/lib/utils/levels';
import { Flame, Trophy, Zap } from 'lucide-react';

export function StatsOverview() {
  const { stats, isLoading, error } = useProgressStats();

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <GlassCard key={item} className="h-32 animate-pulse bg-white/5">
            <span />
          </GlassCard>
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <GlassCard className="p-5 text-sm text-red-200">
        Progress metrics are temporarily unavailable.
      </GlassCard>
    );
  }

  const currentLevelInfo = getLevelForPoints(stats.totalPoints);
  const nextLevelProgress = getProgressToNextLevel(stats.totalPoints);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {/* 1. Level & XP */}
      <GlassCard className="p-5 flex flex-col justify-between relative overflow-hidden">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-white/50">
              Level {stats.currentLevel}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white uppercase tracking-wider"
              style={{ backgroundColor: `${currentLevelInfo.color}33`, color: currentLevelInfo.color }}
            >
              {currentLevelInfo.name}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">
              <AnimatedCounter value={nextLevelProgress.current} />
            </span>
            <span className="text-xs text-white/50">/ {nextLevelProgress.needed} XP to next</span>
          </div>
        </div>
        <div className="mt-4">
          <ProgressBar value={nextLevelProgress.percentage} color={currentLevelInfo.color} />
        </div>
      </GlassCard>

      {/* 2. Current Streak with StreakFlame */}
      <GlassCard className="p-5 flex items-center justify-between relative overflow-hidden">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <Flame size={14} />
            <span>Streak</span>
          </div>
          <p className="mt-1 text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.currentStreak} />
            <span className="ml-1 text-sm font-normal text-white/60">days</span>
          </p>
          <p className="mt-1 text-[11px] text-white/50">
            Best streak: {stats.longestStreak || stats.currentStreak} days
          </p>
        </div>

        {stats.currentStreak > 0 && (
          <div className="flex items-center justify-center h-16 w-16 -mr-2">
            <StreakFlame streakLength={stats.currentStreak} size={60} />
          </div>
        )}
      </GlassCard>

      {/* 3. Total Points & Weekly Points */}
      <GlassCard className="p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-purple-400">
            <Trophy size={14} />
            <span>Total XP</span>
          </div>
          <p className="mt-1 text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.totalPoints} />
            <span className="ml-1 text-xs text-purple-300 font-semibold">XP</span>
          </p>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-white/50 border-t border-white/10 pt-2">
          <span>Weekly gain:</span>
          <span className="text-emerald-400 font-semibold">+{stats.weeklyPoints || 0} XP</span>
        </div>
      </GlassCard>

      {/* 4. Task Completion Rate */}
      <GlassCard className="p-5 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <Zap size={14} />
            <span>Completed</span>
          </div>
          <p className="mt-1 text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.tasksCompleted} />
            <span className="ml-1 text-xs text-white/50 font-normal">
              / {stats.tasksTotal} tasks
            </span>
          </p>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-white/50 border-t border-white/10 pt-2">
          <span>Overall rate:</span>
          <span className="text-white font-semibold">
            {stats.tasksTotal > 0
              ? Math.round((stats.tasksCompleted / stats.tasksTotal) * 100)
              : 0}
            %
          </span>
        </div>
      </GlassCard>
    </div>
  );
}

export default StatsOverview;
