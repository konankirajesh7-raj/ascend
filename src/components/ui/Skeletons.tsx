'use client';

import Skeleton from '@/components/ui/Skeleton';
import { cn } from '@/lib/utils/cn';

/**
 * Section-shaped loading placeholders (plan P7-20). Each one mirrors the real
 * layout it stands in for, so nothing jumps when the data lands, and all of
 * them inherit the single shimmer treatment from the `.skeleton` utility.
 */

interface CountProps {
  count?: number;
  className?: string;
}

/** A wrapper that announces "still loading" once for a whole section. */
export function SkeletonSection({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={className}>
      {children}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function SkeletonText({ count = 3, className }: CountProps) {
  return (
    <div className={cn('space-y-2', className)}>
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton
          key={index}
          variant="text"
          className={index === count - 1 ? 'w-2/3' : 'w-full'}
        />
      ))}
    </div>
  );
}

/** Four KPI tiles — progress page and the dashboard stats row. */
export function StatsGridSkeleton({ count = 4, className }: CountProps) {
  return (
    <SkeletonSection
      label="Loading your stats"
      className={cn('grid grid-cols-2 gap-4 lg:grid-cols-4', className)}
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4 space-y-3"
        >
          <Skeleton variant="text" className="h-3 w-20" />
          <Skeleton variant="text" className="h-7 w-16" />
          <Skeleton variant="text" className="h-2 w-full" />
        </div>
      ))}
    </SkeletonSection>
  );
}

/** Stacked task rows with the coloured goal rail and the two action buttons. */
export function TaskListSkeleton({ count = 3, className }: CountProps) {
  return (
    <SkeletonSection label="Loading today's routines" className={cn('space-y-3', className)}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="flex items-start justify-between gap-3 rounded-xl border border-white/10 border-l-4 border-l-white/15 bg-white/5 p-4"
        >
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton variant="text" className="h-2.5 w-24" />
            <Skeleton variant="text" className="h-4 w-3/4" />
            <Skeleton variant="text" className="h-2.5 w-40" />
          </div>
          <div className="flex shrink-0 gap-2">
            <Skeleton variant="rectangular" className="h-11 w-11 rounded-xl" />
            <Skeleton variant="rectangular" className="h-11 w-11 rounded-xl" />
          </div>
        </div>
      ))}
    </SkeletonSection>
  );
}

/** Badge grid — matches the two-up mobile / five-up desktop tile grid. */
export function BadgeGridSkeleton({ count = 10, className }: CountProps) {
  return (
    <SkeletonSection
      label="Loading your badges"
      className={cn('grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5', className)}
    >
      {Array.from({ length: count }).map((_, index) => (
        <Skeleton key={index} variant="rectangular" className="h-40" />
      ))}
    </SkeletonSection>
  );
}

/** Alternating coach/user bubbles. */
export function ChatThreadSkeleton({ count = 3, className }: CountProps) {
  return (
    <SkeletonSection label="Loading your conversation" className={cn('space-y-4', className)}>
      {Array.from({ length: count }).map((_, index) => {
        const isUser = index % 2 === 1;
        return (
          <div key={index} className={cn('flex', isUser ? 'justify-end' : 'justify-start')}>
            <Skeleton
              variant="rectangular"
              className={cn('h-16', isUser ? 'w-2/5 rounded-2xl' : 'w-3/5 rounded-2xl')}
            />
          </div>
        );
      })}
    </SkeletonSection>
  );
}

/** A chart card: title, plot area, axis strip. */
export function ChartSkeleton({ className }: { className?: string }) {
  return (
    <SkeletonSection
      label="Loading your chart"
      className={cn('rounded-2xl border border-white/[0.06] bg-white/[0.03] p-6 space-y-4', className)}
    >
      <Skeleton variant="text" className="h-4 w-40" />
      <Skeleton variant="rectangular" className="h-48 w-full" />
      <Skeleton variant="text" className="h-2 w-full" />
    </SkeletonSection>
  );
}

/** A generic glass card block — form sections, settings cards, side panels. */
export function CardSkeleton({
  lines = 3,
  className,
  label = 'Loading',
}: {
  lines?: number;
  className?: string;
  label?: string;
}) {
  return (
    <SkeletonSection
      label={label}
      className={cn('rounded-2xl border border-white/[0.06] bg-white/[0.03] p-6 space-y-4', className)}
    >
      <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
        <Skeleton variant="circular" className="h-5 w-5" />
        <Skeleton variant="text" className="h-4 w-44" />
      </div>
      <SkeletonText count={lines} />
    </SkeletonSection>
  );
}
