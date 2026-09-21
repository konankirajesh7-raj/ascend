'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  Sparkles,
  Archive,
  Play,
  Pause,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';
import { toast } from 'sonner';
import GlassCard from '@/components/ui/GlassCard';
import ProgressRing3D from '@/components/three/ProgressRing3D';
import TaskList from '@/components/goals/TaskList';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import type { GoalStatus } from '@/types/goals';

interface GoalDetailProps {
  goalId: string;
}

export function GoalDetail({ goalId }: GoalDetailProps) {
  const { goals, isLoading: goalsLoading, updateGoal, archiveGoal } = useGoals();
  const { tasks, isLoading: tasksLoading, completeTask, skipTask, createTask } = useTasks(goalId);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const goal = goals.find((item) => item.id === goalId);

  const handleStatusChange = async (newStatus: GoalStatus) => {
    if (!goal) return;
    setIsUpdatingStatus(true);
    try {
      await updateGoal(goal.id, { status: newStatus });
      toast.success(`Goal status updated to ${newStatus}`);
    } catch {
      toast.error('Failed to update status');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleQuickAdd = async (title: string, duration: number) => {
    if (!goal) return;
    const today = new Date().toISOString().slice(0, 10);
    await createTask({
      goal_id: goal.id,
      title,
      description: null,
      scheduled_date: today,
      scheduled_time: null,
      duration_minutes: duration,
      recurrence: 'once',
      recurrence_config: null,
    });
    toast.success('Task added to schedule');
  };

  if (goalsLoading) {
    return <div className="py-12 text-center text-sm text-white/50">Loading goal details...</div>;
  }

  if (!goal) {
    return (
      <GlassCard className="p-10 text-center">
        <p className="text-white/70">Goal not found.</p>
        <Link href="/goals" className="mt-4 inline-block text-sm text-primary hover:underline">
          Return to all goals
        </Link>
      </GlassCard>
    );
  }

  // Determine coach commentary on this goal
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const skippedCount = tasks.filter((t) => t.status === 'skipped' || t.status === 'missed').length;

  let coachInsight =
    "You're just getting started. Keep the daily friction low and prioritize showing up.";
  if (tasks.length > 0) {
    if (goal.progress_pct >= 80) {
      coachInsight = "You're in the final stretch. Don't let up now—finish the cycle strong.";
    } else if (skippedCount > completedCount) {
      coachInsight = `You've dropped ${skippedCount} tasks compared to ${completedCount} completed. Look at your scheduled time slots—are they realistic?`;
    } else if (completedCount > 0) {
      coachInsight = `Solid momentum with ${completedCount} completed tasks. Consistency is compounding.`;
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Card with 3D Progress Ring */}
      <GlassCard
        className="p-6 md:p-8"
        style={{ borderTopColor: goal.color, borderTopWidth: 4 }}
      >
        <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
          <div className="flex-1 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-2">
              <span
                className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10"
                style={{ color: goal.color }}
              >
                {goal.category}
              </span>
              <span className="text-xs capitalize px-2 py-0.5 rounded-full bg-white/5 text-white/60">
                {goal.status}
              </span>
            </div>

            <h1 className="text-2xl md:text-4xl font-extrabold text-white">{goal.title}</h1>
            <p className="mt-2 text-sm text-white/70 max-w-xl leading-relaxed">
              {goal.description || 'No detailed description.'}
            </p>

            {goal.target_date && (
              <div className="mt-4 flex items-center justify-center md:justify-start gap-1.5 text-xs text-white/50">
                <Calendar size={14} />
                <span>Target completion: {goal.target_date}</span>
              </div>
            )}

            {/* Quick Action Controls */}
            <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-2 pt-4 border-t border-white/10">
              {goal.status === 'active' ? (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('paused')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/80 hover:bg-white/10 transition-colors"
                >
                  <Pause size={13} /> Pause Goal
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('active')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/20 px-3 py-1.5 text-xs text-white hover:bg-primary/30 transition-colors"
                >
                  <Play size={13} /> Resume Goal
                </button>
              )}

              {goal.status !== 'completed' && (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('completed')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/20 px-3 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/30 transition-colors"
                >
                  <CheckCircle2 size={13} /> Mark Completed
                </button>
              )}

              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => archiveGoal(goal.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white/50 hover:text-red-300 transition-colors"
              >
                <Archive size={13} /> Archive
              </button>
            </div>
          </div>

          {/* 3D Progress Ring */}
          <div className="flex flex-col items-center justify-center p-4">
            <ProgressRing3D
              percentage={goal.progress_pct}
              color={goal.color}
              size={160}
            />
            <span className="mt-2 text-xs font-semibold text-white/70">
              {goal.progress_pct}% Completed
            </span>
          </div>
        </div>
      </GlassCard>

      {/* AI Coach Commentary Section */}
      <GlassCard className="p-5 border border-[#64FFDA]/25 bg-[#0A192F]/60">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-[#64FFDA]/15 p-2 text-[#64FFDA] mt-0.5 flex-shrink-0">
            <Sparkles size={18} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-sm font-semibold text-white">Coach Insight on this Goal</h3>
              <Link
                href="/coach"
                className="inline-flex items-center gap-1 text-xs text-[#64FFDA] hover:underline"
              >
                Discuss with coach <ArrowRight size={12} />
              </Link>
            </div>
            <p className="text-xs md:text-sm text-white/80 leading-relaxed">{coachInsight}</p>
          </div>
        </div>
      </GlassCard>

      {/* Tasks Section with Tabs, Quick Add & Skip Modal */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white">Action Schedule & Tasks</h2>
        <TaskList
          tasks={tasks}
          goalColor={goal.color}
          goalTitle={goal.title}
          onCompleteTask={completeTask}
          onSkipTask={skipTask}
          onQuickAdd={handleQuickAdd}
          isLoading={tasksLoading}
        />
      </div>
    </div>
  );
}

export default GoalDetail;
