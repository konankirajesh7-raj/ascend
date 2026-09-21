'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, FileText, Sparkles, TrendingUp } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';

export interface SummaryCardData {
  id: string;
  type: 'daily' | 'weekly';
  period_start: string;
  period_end: string;
  content: string;
  stats?: {
    completed?: number;
    total?: number;
    points?: number;
    streak?: number;
    consistency_pct?: number;
  } | null;
  suggestions?: string[] | null;
}

interface SummaryCardProps {
  summary: SummaryCardData;
}

export function SummaryCard({ summary }: SummaryCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isWeekly = summary.type === 'weekly';

  const completionPct = summary.stats?.total
    ? Math.round(((summary.stats.completed ?? 0) / summary.stats.total) * 100)
    : summary.stats?.consistency_pct ?? 0;

  return (
    <GlassCard className="p-5 border border-white/10 hover:border-white/20 transition-all">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`rounded-xl p-2.5 ${
              isWeekly ? 'bg-purple-500/20 text-purple-300' : 'bg-cyan-500/20 text-cyan-300'
            }`}
          >
            {isWeekly ? <TrendingUp size={20} /> : <FileText size={20} />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/50">
                {isWeekly ? 'Weekly Review' : 'Daily Summary'}
              </span>
              <span className="text-[11px] text-white/40">
                {summary.period_start}
                {isWeekly && summary.period_end ? ` → ${summary.period_end}` : ''}
              </span>
            </div>
            <h4 className="font-semibold text-white mt-0.5">
              {isWeekly ? 'Consistency & Pattern Analysis' : "Day's Honest Assessment"}
            </h4>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="rounded-lg bg-white/5 p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
          aria-label={expanded ? 'Collapse summary' : 'Expand summary'}
        >
          {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </button>
      </div>

      {/* Progress & Quick Stats */}
      {summary.stats && (
        <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-black/20 p-3 text-center">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Completed</p>
            <p className="text-base font-bold text-white">
              {summary.stats.completed ?? 0} / {summary.stats.total ?? 0}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Points</p>
            <p className="text-base font-bold text-amber-300">+{summary.stats.points ?? 0}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Consistency</p>
            <p className="text-base font-bold text-emerald-400">{completionPct}%</p>
          </div>
        </div>
      )}

      {/* Summary Narrative */}
      <div className="mt-4 text-sm leading-relaxed text-white/80">
        <p className={expanded ? 'whitespace-pre-wrap' : 'line-clamp-3'}>{summary.content}</p>
      </div>

      {/* Suggestions if present and expanded */}
      {expanded && summary.suggestions && summary.suggestions.length > 0 && (
        <div className="mt-4 border-t border-white/10 pt-3">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#64FFDA]">
            <Sparkles size={14} /> Coach Recommendations:
          </p>
          <ul className="mt-2 space-y-1.5 text-xs text-white/70">
            {summary.suggestions.map((suggestion, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="text-primary mt-0.5">•</span>
                <span>{suggestion}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Toggle button footer */}
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="mt-3 text-xs font-medium text-primary hover:underline"
      >
        {expanded ? 'Show less' : 'Read full feedback'}
      </button>
    </GlassCard>
  );
}

export default SummaryCard;
