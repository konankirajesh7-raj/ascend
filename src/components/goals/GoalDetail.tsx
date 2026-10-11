'use client';

import { inkOf } from '@/lib/utils/tint';
import { resolveGoalColor } from '@/styles/theme';
import { useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Sparkles,
  Archive,
  Play,
  Pause,
  CheckCircle2,
  ArrowRight,
  Edit3,
  Trash2,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import { toast } from 'sonner';
import GlassCard from '@/components/ui/GlassCard';
import ProgressRing3D from '@/components/three/ProgressRing3D';
import TaskList from '@/components/goals/TaskList';
import Modal from '@/components/ui/Modal';
import GlowButton from '@/components/ui/GlowButton';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import type { GoalCategory, GoalStatus } from '@/types/goals';
import { localDateString } from '@/lib/utils/dates';

interface GoalDetailProps {
  goalId: string;
}

const CATEGORIES: { value: GoalCategory; label: string }[] = [
  { value: 'fitness', label: 'Fitness' },
  { value: 'education', label: 'Education' },
  { value: 'career', label: 'Career' },
  { value: 'creative', label: 'Creative' },
  { value: 'health', label: 'Health' },
  { value: 'finance', label: 'Finance' },
  { value: 'social', label: 'Social' },
  { value: 'custom', label: 'Custom' },
];

export function GoalDetail({ goalId }: GoalDetailProps) {
  const router = useRouter();
  const { goals, isLoading: goalsLoading, updateGoal, deleteGoal, archiveGoal } = useGoals();
  const { tasks, isLoading: tasksLoading, completeTask, skipTask, createTask } = useTasks(goalId);

  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const goal = goals.find((item) => item.id === goalId);

  // Edit form state — derived state pattern (avoids calling setState in useEffect)
  // Track only user overrides; null = user hasn't edited this field yet
  const [enteredTitle, setEnteredTitle] = useState<string | null>(null);
  const [enteredDescription, setEnteredDescription] = useState<string | null>(null);
  const [enteredCategory, setEnteredCategory] = useState<GoalCategory | null>(null);
  const [enteredColor, setEnteredColor] = useState<string | null>(null);
  const [enteredTargetDate, setEnteredTargetDate] = useState<string | null>(null);

  // Derived values: user override ?? goal defaults
  const editTitle = enteredTitle ?? goal?.title ?? '';
  const setEditTitle = setEnteredTitle;
  const editDescription = enteredDescription ?? goal?.description ?? '';
  const setEditDescription = setEnteredDescription;
  const editCategory = enteredCategory ?? goal?.category ?? 'custom';
  const setEditCategory = (v: GoalCategory) => setEnteredCategory(v);
  const editColor = enteredColor ?? resolveGoalColor(goal?.color);
  const setEditColor = setEnteredColor;
  const editTargetDate = enteredTargetDate ?? goal?.target_date ?? '';
  const setEditTargetDate = setEnteredTargetDate;

  // Filter tasks specific to this goal
  const goalTasks = useMemo(() => tasks.filter((t) => !goalId || t.goal_id === goalId), [tasks, goalId]);
  const completedCount = goalTasks.filter((t) => t.status === 'completed').length;
  const skippedCount = goalTasks.filter((t) => t.status === 'skipped' || t.status === 'missed').length;

  // Display only. progress_pct is owned by the update_goal_progress trigger,
  // which counts completed tasks over non-skipped ones; this mirrors that
  // formula for instant feedback. The page used to write its own value back on
  // every render — completed over *all* tasks, from a possibly partial task
  // list — overwriting the trigger's figure with a wrong one.
  const currentProgress = useMemo(() => {
    const counted = goalTasks.filter((t) => t.status !== 'skipped').length;
    if (counted > 0) return Math.round((completedCount / counted) * 100);
    return goal?.progress_pct ?? 0;
  }, [goalTasks, completedCount, goal?.progress_pct]);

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

  const handleArchive = async () => {
    if (!goal) return;
    setIsUpdatingStatus(true);
    try {
      await archiveGoal(goal.id);
      toast.success('Goal archived');
      router.push('/goals');
    } catch {
      toast.error('Failed to archive goal');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleDelete = async () => {
    if (!goal) return;
    setIsDeleting(true);
    try {
      await deleteGoal(goal.id);
      toast.success('Goal deleted');
      setIsDeleteOpen(false);
      router.push('/goals');
    } catch {
      toast.error('Failed to delete goal');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal || !editTitle.trim()) return;

    setIsSavingEdit(true);
    try {
      await updateGoal(goal.id, {
        title: editTitle.trim(),
        description: editDescription.trim() || null,
        category: editCategory,
        color: editColor,
        target_date: editTargetDate || null,
      });
      toast.success('Goal updated successfully');
      setIsEditOpen(false);
      // Reset overrides so next open picks up updated goal data
      setEnteredTitle(null);
      setEnteredDescription(null);
      setEnteredCategory(null);
      setEnteredColor(null);
      setEnteredTargetDate(null);
    } catch {
      toast.error('Failed to update goal');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleQuickAdd = async (title: string, duration: number) => {
    if (!goal) return;
    const today = localDateString();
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
    return <div className="py-12 text-center text-sm text-muted">Loading goal details...</div>;
  }

  if (!goal) {
    return (
      <GlassCard className="p-10 text-center">
        <p className="text-fg-soft">Goal not found.</p>
        <Link href="/goals" className="mt-4 inline-block text-sm text-primary-ink hover:underline">
          Return to all goals
        </Link>
      </GlassCard>
    );
  }

  // Determine coach commentary on this goal
  let coachInsight =
    "You're just getting started. Keep the daily friction low and prioritize showing up.";
  if (goalTasks.length > 0) {
    if (currentProgress >= 80) {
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
        style={{ borderTopColor: resolveGoalColor(goal.color), borderTopWidth: 4 }}
      >
        <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-6">
          <div className="flex-1 text-center md:text-left">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-2">
              <span
                className="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-surface-3"
                style={{ color: inkOf(resolveGoalColor(goal.color)) }}
              >
                {goal.category}
              </span>
              <span className="text-xs capitalize px-2 py-0.5 rounded-full bg-surface-2 text-muted">
                {goal.status}
              </span>
            </div>

            <h1 className="text-2xl md:text-4xl font-extrabold text-fg">{goal.title}</h1>
            <p className="mt-2 text-sm text-fg-soft max-w-xl leading-relaxed">
              {goal.description || 'No detailed description.'}
            </p>

            {goal.target_date && (
              <div className="mt-4 flex items-center justify-center md:justify-start gap-1.5 text-xs text-muted">
                <Calendar size={14} />
                <span>Target completion: {goal.target_date}</span>
              </div>
            )}

            {/* Quick Action Controls: Edit, Pause/Resume, Complete, Archive, Delete */}
            <div className="mt-6 flex flex-wrap items-center justify-center md:justify-start gap-2 pt-4 border-t border-border">
              {/* Edit Button */}
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => setIsEditOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-fg-soft hover:bg-surface-3 hover:text-fg transition-colors"
              >
                <Edit3 size={13} /> Edit Goal
              </button>

              {/* Status Toggle: Pause / Resume */}
              {goal.status === 'active' && (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('paused')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-fg-soft hover:bg-surface-3 transition-colors"
                >
                  <Pause size={13} /> Pause Goal
                </button>
              )}

              {goal.status === 'paused' && (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('active')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/20 px-3 py-1.5 text-xs text-fg hover:bg-primary/30 transition-colors"
                >
                  <Play size={13} /> Resume Goal
                </button>
              )}

              {/* Mark Completed Button */}
              {goal.status !== 'completed' && goal.status !== 'archived' && (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('completed')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-success/30 bg-success/20 px-3 py-1.5 text-xs text-success-ink hover:bg-success/30 transition-colors"
                >
                  <CheckCircle2 size={13} /> Mark Completed
                </button>
              )}

              {/* Archive / Restore Button */}
              {goal.status !== 'archived' ? (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={handleArchive}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-muted hover:text-warning-ink hover:border-warning/30 transition-colors"
                >
                  <Archive size={13} /> Archive
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('active')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/20 px-3 py-1.5 text-xs text-primary-ink hover:bg-primary/30 transition-colors"
                >
                  <RotateCcw size={13} /> Restore Goal
                </button>
              )}

              {/* Delete Button */}
              <button
                type="button"
                disabled={isUpdatingStatus}
                onClick={() => setIsDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-danger/20 bg-danger/10 px-3 py-1.5 text-xs text-danger-ink hover:bg-danger/25 hover:text-danger-ink transition-colors"
              >
                <Trash2 size={13} /> Delete
              </button>
            </div>
          </div>

          {/* 3D Progress Ring */}
          <div className="flex flex-col items-center justify-center p-4">
            <ProgressRing3D
              percentage={currentProgress}
              color={resolveGoalColor(goal.color)}
              size={160}
            />
            <span className="mt-2 text-xs font-semibold text-fg-soft">
              {currentProgress}% Completed
            </span>
          </div>
        </div>
      </GlassCard>

      {/* AI Coach Commentary Section */}
      <GlassCard className="p-5 border border-primary/25 bg-bg/60">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-primary/15 p-2 text-primary-ink mt-0.5 flex-shrink-0">
            <Sparkles size={18} />
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-sm font-semibold text-fg">Coach Insight on this Goal</h3>
              <Link
                href="/coach"
                className="inline-flex items-center gap-1 text-xs text-primary-ink hover:underline"
              >
                Discuss with coach <ArrowRight size={12} />
              </Link>
            </div>
            <p className="text-xs md:text-sm text-fg-soft leading-relaxed">{coachInsight}</p>
          </div>
        </div>
      </GlassCard>

      {/* Tasks Section with Tabs, Quick Add & Skip Modal */}
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-fg">Action Schedule & Tasks</h2>
        <TaskList
          tasks={goalTasks}
          goalColor={goal.color}
          goalTitle={goal.title}
          onCompleteTask={completeTask}
          onSkipTask={skipTask}
          onQuickAdd={handleQuickAdd}
          isLoading={tasksLoading}
        />
      </div>

      {/* Edit Goal Modal */}
      <Modal isOpen={isEditOpen} onClose={() => setIsEditOpen(false)} title="Edit Goal">
        <form onSubmit={handleEditSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-fg-soft mb-1">
              Goal Title
            </label>
            <input
              type="text"
              required
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-fg-soft mb-1">
              Description
            </label>
            <textarea
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              placeholder="What are you trying to accomplish?"
              className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fg-soft mb-1">
                Category
              </label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as GoalCategory)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-fg-soft mb-1">
                Target Date
              </label>
              <input
                type="date"
                value={editTargetDate}
                onChange={(e) => setEditTargetDate(e.target.value)}
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg focus:border-primary focus:outline-none"
              >
              </input>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-fg-soft mb-1">
              Accent Color
            </label>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={editColor}
                onChange={(e) => setEditColor(e.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border border-border bg-transparent"
              />
              <span className="text-xs text-muted">{editColor}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => setIsEditOpen(false)}
              disabled={isSavingEdit}
              className="rounded-xl border border-border px-4 py-2 text-xs text-muted hover:bg-surface-2 hover:text-fg"
            >
              Cancel
            </button>
            <GlowButton type="submit" size="sm" loading={isSavingEdit}>
              Save Changes
            </GlowButton>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal isOpen={isDeleteOpen} onClose={() => setIsDeleteOpen(false)} title="Delete Goal">
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/10 p-3 text-danger-ink">
            <AlertTriangle size={18} className="mt-0.5 flex-shrink-0 text-danger-ink" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-danger-ink">Are you sure you want to delete this goal?</p>
              <p className="mt-1">
                &ldquo;{goal.title}&rdquo; and all its scheduled tasks will be permanently removed. This action cannot be undone.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setIsDeleteOpen(false)}
              disabled={isDeleting}
              className="rounded-xl border border-border px-4 py-2 text-xs text-muted hover:bg-surface-2 hover:text-fg"
            >
              Cancel
            </button>
            <GlowButton
              type="button"
              variant="danger"
              size="sm"
              onClick={handleDelete}
              loading={isDeleting}
            >
              Delete Goal
            </GlowButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default GoalDetail;
