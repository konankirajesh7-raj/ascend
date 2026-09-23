'use client';

import { useState } from 'react';
import Link from 'next/link';
import { format, parseISO } from 'date-fns';
import { ChevronDown, ChevronUp, FileText, Sparkles, Target, TrendingUp } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import type { Summary, SummaryPerDay } from '@/types/coach';

/** A stored summaries row; user_id and created_at are not needed to render one. */
export type SummaryCardData = Omit<Summary, 'user_id' | 'created_at'> & {
  user_id?: string;
  created_at?: string;
};

interface SummaryCardProps {
  summary: SummaryCardData;
}

/** Grey when nothing was planned, through green, to gold for a clean sweep. */
function heatClass(day: SummaryPerDay) {
  if (day.planned === 0) return 'bg-white/5';
  const pct = (day.completed / day.planned) * 100;
  if (pct === 0) return 'bg-white/10';
  if (pct < 50) return 'bg-emerald-500/25';
  if (pct < 100) return 'bg-emerald-500/60';
  return 'bg-amber-400/80';
}

function dayLabel(date: string) {
  try {
    return format(parseISO(date), 'EEEEE');
  } catch {
    return '?';
  }
}

export function SummaryCard({ summary }: SummaryCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isWeekly = summary.type === 'weekly';
  const stats = summary.stats;
  const perDay = stats?.per_day ?? [];
  const perGoal = stats?.per_goal ?? [];
  const suggestions = summary.suggestions ?? [];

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
                {isWeekly && summary.period_end ? ` to ${summary.period_end}` : ''}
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

      {/* Stat strip, keyed to what the summary routes actually write */}
      {stats && (
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-black/20 p-3 text-center sm:grid-cols-4">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Completed</p>
            <p className="text-base font-bold text-white">
              {stats.completed} / {stats.total}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Points</p>
            <p className="text-base font-bold text-amber-300">+{stats.points}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Consistency</p>
            <p className="text-base font-bold text-emerald-400">{stats.consistency_pct}%</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-white/50">Streak</p>
            <p className="text-base font-bold text-white">
              {stats.streak} {stats.streak === 1 ? 'day' : 'days'}
            </p>
          </div>
        </div>
      )}

      {/* Weekly heatmap */}
      {isWeekly && perDay.length > 0 && (
        <div className="mt-3">
          <p className="text-[10px] uppercase tracking-wider text-white/50">Day by day</p>
          <div className="mt-1.5 flex gap-1.5">
            {perDay.map((day) => (
              <div key={day.date} className="flex flex-1 flex-col items-center gap-1">
                <div
                  className={`h-8 w-full rounded-md ${heatClass(day)}`}
                  title={`${day.date}: ${day.completed} of ${day.planned} completed`}
                />
                <span className="text-[10px] text-white/40">{dayLabel(day.date)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Summary narrative */}
      <div className="mt-4 text-sm leading-relaxed text-white/80">
        <p className={expanded ? 'whitespace-pre-wrap' : 'line-clamp-3'}>{summary.content}</p>
      </div>

      {expanded && (
        <>
          {/* Per-goal breakdown, each linking to the goal it describes */}
          {perGoal.length > 0 && (
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-white/70">
                <Target size={14} /> Goals in this period
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {perGoal.map((goal) => (
                  <Link
                    key={goal.goal_id}
                    href={`/goals/${goal.goal_id}`}
                    className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-white/70 transition-colors hover:border-[#64FFDA]/40 hover:text-white"
                  >
                    {goal.title}
                    <span className="ml-1.5 text-white/40">
                      {goal.completed}/{goal.planned} - {goal.consistency_pct}%
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {suggestions.length > 0 && (
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[#64FFDA]">
                <Sparkles size={14} /> What the coach would change
              </p>
              <ul className="mt-2 space-y-1.5 text-xs text-white/70">
                {suggestions.map((suggestion, index) => (
                  <li key={index} className="flex items-start gap-2">
                    <span className="mt-0.5 text-[#64FFDA]">-</span>
                    <span>{suggestion}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="mt-3 text-xs font-medium text-[#64FFDA] hover:underline"
      >
        {expanded ? 'Show less' : 'Read full feedback'}
      </button>
    </GlassCard>
  );
}

export default SummaryCard;
