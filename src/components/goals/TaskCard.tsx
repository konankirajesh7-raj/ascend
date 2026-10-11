'use client';

import { inkOf } from '@/lib/utils/tint';
import { useState } from 'react';
import { Check, Clock, X } from 'lucide-react';
import { toast } from 'sonner';
import ParticleAscend from '@/components/three/ParticleAscend';
import SkipReasonModal from '@/components/coach/SkipReasonModal';
import type { Task } from '@/types/tasks';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import { BADGE_DEFINITIONS } from '@/lib/utils/badges';
import { emitCelebration } from '@/lib/utils/celebrate';
import { resolveGoalColor } from '@/styles/theme';

interface TaskCardProps {
  task: Task;
  goalColor?: string;
  goalTitle?: string;
  onComplete: () => Promise<TaskCompletionResult | void>;
  onSkip: (reason: string) => Promise<void>;
  skipPatternAlert?: string | null;
}

export function TaskCard({
  task,
  goalColor: goalColorProp,
  goalTitle,
  onComplete,
  onSkip,
  skipPatternAlert,
}: TaskCardProps) {
  const goalColor = resolveGoalColor(goalColorProp);
  const [showSkipModal, setShowSkipModal] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);

  const handleComplete = async () => {
    setIsProcessing(true);
    try {
      const result = await onComplete();
      setShowCelebration(true);

      // Points come back from the server, which owns the streak multiplier and
      // the daily consistency bonus — a hardcoded "+10" under-reported both.
      const earned = result?.points_earned;
      toast.success(earned ? `Task completed! +${earned} XP` : 'Task completed!', {
        description: `Great consistency on "${task.title}"`,
      });

      if (result?.leveled_up) {
        emitCelebration('ascend:level-up', { level: result.current_level });
      }

      for (const badge of result?.new_badges ?? []) {
        const definition = BADGE_DEFINITIONS.find((item) => item.id === badge.badge_slug);
        emitCelebration('ascend:badge-unlocked', {
          slug: badge.badge_slug,
          name: badge.badge_name,
          points: badge.points_awarded,
          rarity: definition?.rarity ?? 'common',
        });
      }

      setTimeout(() => setShowCelebration(false), 2500);
    } catch {
      toast.error('Failed to complete task');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleConfirmSkip = async (reason: string) => {
    setIsProcessing(true);
    try {
      await onSkip(reason);
      toast.info('Task skipped', {
        description: `Reason recorded: ${reason}`,
      });
      setShowSkipModal(false);
    } catch {
      toast.error('Failed to skip task');
    } finally {
      setIsProcessing(false);
    }
  };

  const isCompleted = task.status === 'completed';

  return (
    <>
      {showCelebration && <ParticleAscend color={goalColor} count={60} duration={2000} />}

      <div
        className={`relative rounded-xl border border-border bg-surface p-4 transition-all duration-200 hover:bg-surface-3 ${
          isCompleted ? 'opacity-60 bg-surface-2' : ''
        }`}
        style={{ borderLeftColor: goalColor, borderLeftWidth: 4 }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            {goalTitle && (
              <span
                className="inline-block text-[10px] font-semibold uppercase tracking-wider mb-1"
                style={{ color: inkOf(goalColor) }}
              >
                {goalTitle}
              </span>
            )}
            <p
              className={`font-medium text-fg text-sm md:text-base leading-snug break-words ${
                isCompleted ? 'line-through text-muted' : ''
              }`}
            >
              {task.title}
            </p>

            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
              <span className="flex items-center gap-1">
                <Clock size={12} />
                {task.scheduled_time || 'Flexible time'}
              </span>
              <span>•</span>
              <span>{task.duration_minutes} min</span>
              <span>•</span>
              <span className="capitalize">{task.status}</span>
            </div>

            {task.skip_reason && (
              <p className="mt-2 text-xs text-warning-ink bg-warning/10 border border-warning/20 rounded-lg px-2.5 py-1 w-fit">
                Skipped: {task.skip_reason}
              </p>
            )}
          </div>

          {task.status === 'pending' && (
            <div className="flex items-center gap-2 flex-shrink-0">
              {/* Complete button (44x44 tap target) */}
              <button
                type="button"
                disabled={isProcessing}
                onClick={handleComplete}
                aria-label="Complete task"
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-success/20 text-success-ink hover:bg-success/35 active:scale-95 transition-all disabled:opacity-40"
              >
                <Check size={18} />
              </button>

              {/* Skip button (44x44 tap target) */}
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => setShowSkipModal(true)}
                aria-label="Skip task"
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-surface-3 text-muted hover:bg-surface-3 active:scale-95 transition-all disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>
          )}
        </div>
      </div>

      <SkipReasonModal
        isOpen={showSkipModal}
        onClose={() => setShowSkipModal(false)}
        task={task}
        onConfirmSkip={handleConfirmSkip}
        skipPatternAlert={skipPatternAlert}
      />
    </>
  );
}

export default TaskCard;
