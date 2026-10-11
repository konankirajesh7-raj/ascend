'use client';

import { cn } from '@/lib/utils/cn';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  /** Lucide icon rendered inside the illustration ring. */
  icon?: LucideIcon;
  /** Any custom artwork; takes precedence over `icon`. */
  illustration?: React.ReactNode;
  title: string;
  description?: string;
  /** Usually a GlowButton or a Link styled as one. */
  action?: React.ReactNode;
  /**
   * 'done' is for "you finished everything" states — it reads as a reward
   * rather than as a gap to fill.
   */
  tone?: 'neutral' | 'done' | 'muted';
  className?: string;
}

const toneRing: Record<NonNullable<EmptyStateProps['tone']>, string> = {
  neutral: 'from-primary/25 to-info/10 text-primary-ink',
  done: 'from-success/25 to-success/5 text-success-ink',
  muted: 'from-surface-3 to-surface-2 text-subtle',
};

export default function EmptyState({
  icon: Icon,
  illustration,
  title,
  description,
  action,
  tone = 'neutral',
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 py-12 text-center',
        className
      )}
    >
      {illustration ?? (
        <div
          className={cn(
            'relative flex h-16 w-16 items-center justify-center rounded-2xl',
            'bg-gradient-to-br ring-1 ring-inset ring-border',
            toneRing[tone]
          )}
          aria-hidden="true"
        >
          {Icon ? <Icon size={28} /> : null}
          <span className="absolute inset-0 rounded-2xl blur-xl opacity-40 bg-current" />
        </div>
      )}

      <h3 className="text-base font-semibold text-fg">{title}</h3>

      {description && (
        <p className="max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      )}

      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
