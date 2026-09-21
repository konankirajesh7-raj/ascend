'use client';

import GlassCard from '@/components/ui/GlassCard';
import ProgressBar from '@/components/ui/ProgressBar';
import AnimatedCounter from '@/components/ui/AnimatedCounter';
import GradientText from '@/components/ui/GradientText';
import { WeekView } from '@/components/dashboard/WeekView';
import WeeklyChart from '@/components/dashboard/WeeklyChart';
import ScheduleBuilder from '@/components/goals/ScheduleBuilder';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import { getLevelForPoints, getProgressToNextLevel } from '@/lib/utils/levels';
import { Trophy, Flame, CheckCircle2, TrendingUp, Calendar } from 'lucide-react';

export default function ProgressPage() {
  const { stats, tasks: statsTasks, isLoading, error } = useProgressStats();
  const { goals } = useGoals();
  const { tasks, completeTask, skipTask } = useTasks();

  if (isLoading) {
    return <div className="py-12 text-center text-sm text-white/50">Loading progress data...</div>;
  }

  if (error) {
    return (
      <div className="py-12 text-center text-sm text-red-300">
        We couldn&apos;t load your progress. Please refresh and try again.
      </div>
    );
  }

  const levelInfo = getLevelForPoints(stats.totalPoints);
  const nextLevelProgress = getProgressToNextLevel(stats.totalPoints);

  return (
    <main className="space-y-8 pb-20">
      <header>
        <h1 className="text-3xl font-extrabold text-white">
          <GradientText from="#F59E0B" to="#10B981">
            Progress & Performance
          </GradientText>
        </h1>
        <p className="mt-1 text-sm text-white/60">
          Compounding daily routines into measurable, long-term mastery.
        </p>
      </header>

      {/* KPI Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-purple-400 mb-1">
            <Trophy size={14} /> Total XP
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.totalPoints} />
          </p>
          <p className="text-xs text-white/50 mt-1">+{stats.weeklyPoints} this week</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
            <Flame size={14} /> Longest Streak
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.longestStreak} />
            <span className="text-sm font-normal text-white/60 ml-1">days</span>
          </p>
          <p className="text-xs text-white/50 mt-1">Current: {stats.currentStreak} days</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1">
            <CheckCircle2 size={14} /> Tasks Completed
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.tasksCompleted} />
          </p>
          <p className="text-xs text-white/50 mt-1">Out of {stats.tasksTotal} planned</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-400 mb-1">
            <TrendingUp size={14} /> Consistency
          </div>
          <p className="text-3xl font-extrabold text-white">
            {stats.tasksTotal > 0 ? Math.round((stats.tasksCompleted / stats.tasksTotal) * 100) : 0}%
          </p>
          <p className="text-xs text-white/50 mt-1">Overall completion rate</p>
        </GlassCard>
      </div>

      {/* Level Banner */}
      <GlassCard className="p-6 md:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-white/50">
                Level {stats.currentLevel}
              </span>
              <span
                className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{ backgroundColor: `${levelInfo.color}33`, color: levelInfo.color }}
              >
                {levelInfo.name}
              </span>
            </div>
            <h2 className="text-2xl md:text-3xl font-bold text-white mt-1">
              Path to Next Rank
            </h2>
            <p className="text-xs text-white/60 mt-1">
              Earn {nextLevelProgress.needed - nextLevelProgress.current} more XP to reach next tier.
            </p>
          </div>

          <div className="text-right sm:text-right">
            <span className="text-2xl font-bold text-white">
              {nextLevelProgress.percentage}%
            </span>
          </div>
        </div>

        <div className="mt-5">
          <ProgressBar value={nextLevelProgress.percentage} color={levelInfo.color} showLabel />
        </div>
      </GlassCard>

      {/* 7-Day Consistency Bar Chart & Heatmap */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <WeeklyChart />
        <WeekView tasks={statsTasks} />
      </div>

      {/* Interactive Week/Day Schedule Builder */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-white font-bold text-xl">
          <Calendar size={20} className="text-primary" />
          <h2>Schedule Timeline</h2>
        </div>
        <ScheduleBuilder
          tasks={tasks}
          goals={goals}
          onCompleteTask={completeTask}
          onSkipTask={skipTask}
        />
      </div>
    </main>
  );
}