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
  neutral: 'from-[#6C63FF]/25 to-[#00D4FF]/10 text-[#8B85FF]',
  done: 'from-emerald-400/25 to-emerald-400/5 text-emerald-300',
  muted: 'from-white/10 to-white/0 text-white/40',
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
            'bg-gradient-to-br ring-1 ring-inset ring-white/10',
            toneRing[tone]
          )}
          aria-hidden="true"
        >
          {Icon ? <Icon size={28} /> : null}
          <span className="absolute inset-0 rounded-2xl blur-xl opacity-40 bg-current" />
        </div>
      )}

      <h3 className="text-base font-semibold text-white">{title}</h3>

      {description && (
        <p className="max-w-sm text-sm leading-relaxed text-white/55">{description}</p>
      )}

      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
