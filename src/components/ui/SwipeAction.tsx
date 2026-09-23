'use client';

import { motion, useMotionValue, useTransform, type PanInfo } from 'framer-motion';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils/cn';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

interface SwipeActionProps {
  children: React.ReactNode;
  /** Fired when the card is dragged past the threshold to the right. */
  onSwipeRight?: () => void;
  /** Fired when the card is dragged past the threshold to the left. */
  onSwipeLeft?: () => void;
  rightLabel?: string;
  leftLabel?: string;
  disabled?: boolean;
  /** Pixels of travel required to commit the action. */
  threshold?: number;
  /**
   * Overrides the default gating. By default the gesture is live only on a
   * touch-sized viewport with motion enabled, so pointer users keep the
   * buttons as the primary affordance.
   */
  enabled?: boolean;
  className?: string;
}

/**
 * Swipe right to complete (green reveal) / swipe left to skip (red reveal),
 * per plan P7-11. The wrapped card keeps its own buttons mounted, so keyboard
 * and screen-reader users are never left with a gesture-only path.
 */
export default function SwipeAction({
  children,
  onSwipeRight,
  onSwipeLeft,
  rightLabel = 'Complete',
  leftLabel = 'Skip',
  disabled = false,
  threshold = 90,
  enabled,
  className,
}: SwipeActionProps) {
  const { isMobile, reducedMotion, mounted } = useVisualPreferences();
  const x = useMotionValue(0);

  const completeOpacity = useTransform(x, [0, threshold], [0, 1]);
  const skipOpacity = useTransform(x, [-threshold, 0], [1, 0]);

  const gestureEnabled =
    enabled ?? (mounted && isMobile && !reducedMotion && !disabled);

  if (!gestureEnabled) {
    return <div className={className}>{children}</div>;
  }

  const handleDragEnd = (_event: unknown, info: PanInfo) => {
    if (info.offset.x > threshold && onSwipeRight) {
      onSwipeRight();
    } else if (info.offset.x < -threshold && onSwipeLeft) {
      onSwipeLeft();
    }
  };

  return (
    <div className={cn('relative touch-pan-y', className)}>
      {/* Reveal layers sit behind the card and fade in with the drag. */}
      <motion.div
        aria-hidden="true"
        style={{ opacity: completeOpacity }}
        className="pointer-events-none absolute inset-0 flex items-center justify-start rounded-xl bg-emerald-500/25 pl-5 text-sm font-semibold text-emerald-200"
      >
        <Check size={18} className="mr-2" />
        {rightLabel}
      </motion.div>

      <motion.div
        aria-hidden="true"
        style={{ opacity: skipOpacity }}
        className="pointer-events-none absolute inset-0 flex items-center justify-end rounded-xl bg-rose-500/25 pr-5 text-sm font-semibold text-rose-200"
      >
        {leftLabel}
        <X size={18} className="ml-2" />
      </motion.div>

      <motion.div
        drag="x"
        style={{ x }}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.35}
        dragMomentum={false}
        onDragEnd={handleDragEnd}
        className="relative"
      >
        {children}
      </motion.div>
    </div>
  );
}
