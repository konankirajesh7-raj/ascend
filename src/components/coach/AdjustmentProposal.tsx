'use client';

import { useState } from 'react';
import { Calendar, Check, Pencil, Sparkles, X } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';

/** Mirrors the Zod schema in src/lib/ai/adjustment.ts field for field. */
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
  /** Receives the proposal as edited by the user, not the original. */
  onAccept: (proposal: AdjustmentProposalData) => Promise<void> | void;
  onReject?: () => void;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function AdjustmentProposal({ proposal, onAccept, onReject }: AdjustmentProposalProps) {
  const [changes, setChanges] = useState<ScheduleChange[]>(proposal.changes);
  const [isEditing, setIsEditing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [applied, setApplied] = useState(false);

  // Reset the editor when a different proposal arrives. Done during render
  // rather than in an effect so the user never sees one frame of the previous
  // proposal's edits applied to the new one.
  const [lastProposal, setLastProposal] = useState(proposal);
  if (proposal !== lastProposal) {
    setLastProposal(proposal);
    setChanges(proposal.changes);
    setIsEditing(false);
    setApplied(false);
  }

  const invalid = changes.some((change) => !TIME_PATTERN.test(change.to_time));

  const updateTime = (index: number, to_time: string) => {
    setChanges((previous) =>
      previous.map((change, position) => (position === index ? { ...change, to_time } : change)),
    );
  };

  const handleApply = async () => {
    if (invalid) return;
    setIsApplying(true);
    try {
      await onAccept({ ...proposal, changes });
      setApplied(true);
    } catch {
      // The caller reports what went wrong; staying un-applied lets the user
      // retry instead of showing a success state for changes that didn't land.
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <GlassCard className="p-5 md:p-6 border border-primary/30 bg-bg/80">
      <div className="flex items-center gap-3 mb-4">
        <div className="rounded-xl bg-primary/15 p-2 text-primary-ink">
          <Sparkles size={18} />
        </div>
        <div>
          <h3 className="font-semibold text-fg">Timetable Adjustment Proposal</h3>
          <p className="text-xs text-primary-ink">Grounded in your actual completion patterns</p>
        </div>
      </div>

      <div className="space-y-4 mb-5">
        <div className="rounded-xl bg-surface-2 p-3 text-xs leading-relaxed text-fg-soft">
          <p className="font-semibold text-fg mb-1">Why this change:</p>
          <p>{proposal.rationale}</p>
          {proposal.expected_improvement && (
            <p className="mt-2 text-success-ink">
              <span className="font-semibold">Expected outcome:</span>{' '}
              {proposal.expected_improvement}
            </p>
          )}
        </div>

        {changes.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface-2 p-3 text-xs text-muted">
            Nothing in this week is slipping in a way a time change would fix. Your schedule stays
            as it is.
          </p>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted">
              <span>Current schedule</span>
              <span>Proposed schedule</span>
            </div>

            {changes.map((change, index) => (
              <div
                key={change.task_id ?? `${change.task_title}-${index}`}
                className="rounded-xl border border-border bg-surface-2 p-3"
              >
                <p className="text-xs font-medium text-fg">{change.task_title}</p>

                <div className="mt-2 grid grid-cols-2 items-center gap-3 text-xs">
                  <span className="rounded-lg border border-danger/20 bg-danger/10 px-2 py-1.5 text-center text-danger-ink">
                    {change.from_time || 'Unscheduled'}
                  </span>

                  {isEditing ? (
                    <input
                      type="time"
                      value={TIME_PATTERN.test(change.to_time) ? change.to_time : ''}
                      onChange={(event) => updateTime(index, event.target.value)}
                      aria-label={`New time for ${change.task_title}`}
                      className="w-full rounded-lg border border-primary/40 bg-primary/10 px-2 py-1.5 text-center text-fg outline-none focus:border-primary"
                    />
                  ) : (
                    <span className="rounded-lg border border-success/20 bg-success/20 px-2 py-1.5 text-center font-semibold text-success-ink">
                      {change.to_time}
                    </span>
                  )}
                </div>

                <p className="mt-2 text-[11px] leading-relaxed text-muted">{change.reason}</p>
              </div>
            ))}

            {invalid && (
              <p className="text-[11px] text-danger-ink">
                Every proposed slot needs a valid time before these can be applied.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-border">
        {onReject && !applied && (
          <button
            type="button"
            onClick={onReject}
            disabled={isApplying}
            className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-1.5 text-xs text-muted hover:text-fg"
          >
            <X size={14} /> Dismiss
          </button>
        )}

        {changes.length > 0 && !applied && (
          <button
            type="button"
            onClick={() => setIsEditing((previous) => !previous)}
            disabled={isApplying}
            className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-1.5 text-xs text-fg-soft hover:border-primary/40 hover:text-fg"
          >
            <Pencil size={14} /> {isEditing ? 'Done editing' : 'Modify times'}
          </button>
        )}

        {changes.length > 0 && (
          <GlowButton
            size="sm"
            onClick={handleApply}
            disabled={applied || isApplying || invalid}
            loading={isApplying}
          >
            {applied ? (
              <>
                <Check size={14} className="text-success-ink" /> Changes Applied
              </>
            ) : (
              <>
                <Calendar size={14} /> Apply Timetable Adjustments
              </>
            )}
          </GlowButton>
        )}
      </div>
    </GlassCard>
  );
}

export default AdjustmentProposal;
