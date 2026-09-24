'use client';

import type { Priority } from '@/lib/circulars/schema';

export const PRIORITY_STYLE: Record<Priority, { label: string; text: string; bg: string; dot: string }> = {
  critical: { label: 'Critical', text: 'text-red-200', bg: 'bg-red-500/15 border-red-400/40', dot: '#F87171' },
  high: { label: 'High', text: 'text-amber-200', bg: 'bg-amber-500/15 border-amber-400/40', dot: '#FBBF24' },
  medium: { label: 'Medium', text: 'text-sky-200', bg: 'bg-sky-500/15 border-sky-400/40', dot: '#38BDF8' },
  low: { label: 'Low', text: 'text-slate-300', bg: 'bg-white/5 border-white/15', dot: '#94A3B8' },
};

export function PriorityBadge({ priority }: { priority: Priority | null }) {
  if (!priority) return null;
  const style = PRIORITY_STYLE[priority];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style.bg} ${style.text}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: style.dot }} />
      {style.label}
    </span>
  );
}

/** Checklist completion as a ring; the number inside is what is left to do. */
export function ProgressRing({ done, total, size = 56 }: { done: number; total: number; size?: number }) {
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const share = total ? done / total : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${done} of ${total} done`}>
      <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth={stroke} />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={share === 1 ? '#34D399' : '#64FFDA'}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - share)}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset 0.5s ease' }}
      />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="fill-white text-[13px] font-bold">
        {total ? `${Math.round(share * 100)}%` : '—'}
      </text>
    </svg>
  );
}

/** "Due in 3 days", "Due today", "2 days late". */
export function dueLabel(due: string | null, today: string) {
  if (!due) return null;
  const days = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day late' : `${-days} days late`;
}
