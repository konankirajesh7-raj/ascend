'use client';

import { useState } from 'react';
import { ArrowRight, Calendar, Check, Sparkles, X } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';

export interface ScheduleChange {
  task_id?: string;
  task_title: string;
  from_time: string;
  to_time: string;
  reason: string;
}

export interface AdjustmentProposalData {
  id?: string;
  rationale: string;
  expected_improvement: string;
  changes: ScheduleChange[];
}

interface AdjustmentProposalProps {
  proposal: AdjustmentProposalData;
  onAccept: (proposal: AdjustmentProposalData) => Promise<void> | void;
  onReject?: () => void;
}

export function AdjustmentProposal({ proposal, onAccept, onReject }: AdjustmentProposalProps) {
  const [isApplying, setIsApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  const handleApply = async () => {
    setIsApplying(true);
    try {
      await onAccept(proposal);
      setApplied(true);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <GlassCard className="p-5 md:p-6 border border-[#64FFDA]/30 bg-[#0A192F]/80">
      <div className="flex items-center gap-3 mb-4">
        <div className="rounded-xl bg-[#64FFDA]/15 p-2 text-[#64FFDA]">
          <Sparkles size={18} />
        </div>
        <div>
          <h3 className="font-semibold text-white">Timetable Adjustment Proposal</h3>
          <p className="text-xs text-[#64FFDA]/80">Grounded in your actual completion patterns</p>
        </div>
      </div>

      <div className="space-y-4 mb-5">
        <div className="rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-white/80">
          <p className="font-semibold text-white mb-1">Why this change:</p>
          <p>{proposal.rationale}</p>
          {proposal.expected_improvement && (
            <p className="mt-2 text-emerald-300">
              <span className="font-semibold">Expected outcome:</span> {proposal.expected_improvement}
            </p>
          )}
        </div>

        {/* Changes list */}
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/60">
            Proposed schedule changes
          </p>
          {proposal.changes.map((change, idx) => (
            <div
              key={idx}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 p-3 text-xs"
            >
              <div className="font-medium text-white">{change.task_title}</div>
              <div className="flex items-center gap-2 text-white/70">
                <span className="rounded bg-red-500/20 px-2 py-0.5 text-red-200">
                  {change.from_time || 'Current'}
                </span>
                <ArrowRight size={12} className="text-white/40" />
                <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300 font-semibold">
                  {change.to_time}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 pt-3 border-t border-white/10">
        {onReject && !applied && (
          <button
            type="button"
            onClick={onReject}
            disabled={isApplying}
            className="inline-flex items-center gap-1 rounded-xl border border-white/10 px-3 py-1.5 text-xs text-white/60 hover:text-white"
          >
            <X size={14} /> Dismiss
          </button>
        )}
        <GlowButton
          size="sm"
          onClick={handleApply}
          disabled={applied || isApplying}
          loading={isApplying}
        >
          {applied ? (
            <>
              <Check size={14} className="text-emerald-400" /> Changes Applied
            </>
          ) : (
            <>
              <Calendar size={14} /> Apply Timetable Adjustments
            </>
          )}
        </GlowButton>
      </div>
    </GlassCard>
  );
}

export default AdjustmentProposal;
