'use client';

import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import GlowButton from '@/components/ui/GlowButton';
import type { Task } from '@/types/tasks';

interface SkipReasonModalProps {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  onConfirmSkip: (reason: string) => Promise<void> | void;
  skipPatternAlert?: string | null;
}

const PRESET_REASONS = [
  'Ran out of time',
  'Not feeling it',
  'Something came up',
  'Too difficult',
  'Wrong time of day',
  'Already completed earlier',
];

export function SkipReasonModal({
  isOpen,
  onClose,
  task,
  onConfirmSkip,
  skipPatternAlert,
}: SkipReasonModalProps) {
  const [selectedReason, setSelectedReason] = useState<string>('');
  const [customReason, setCustomReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!task) return null;

  const handleSubmit = async () => {
    const finalReason = customReason.trim() || selectedReason;
    if (!finalReason) return;

    setIsSubmitting(true);
    try {
      await onConfirmSkip(finalReason);
      setSelectedReason('');
      setCustomReason('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Why are you skipping this task?">
      <div className="space-y-4">
        <div>
          <p className="text-sm font-medium text-fg-soft">{task.title}</p>
          <p className="text-xs text-muted">
            {task.scheduled_time ? `Scheduled at ${task.scheduled_time}` : 'Scheduled for today'} ·{' '}
            {task.duration_minutes} min
          </p>
        </div>

        {/* AI Pattern Alert */}
        {skipPatternAlert && (
          <div className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-3 text-warning-ink">
            <AlertCircle size={18} className="mt-0.5 flex-shrink-0 text-warning-ink" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-warning-ink">Coach Pattern Alert</p>
              <p className="mt-0.5">{skipPatternAlert}</p>
            </div>
          </div>
        )}

        {/* Preset Reason Chips */}
        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted">
            Select a common reason
          </label>
          <div className="flex flex-wrap gap-2">
            {PRESET_REASONS.map((reason) => {
              const isSelected = selectedReason === reason && !customReason;
              return (
                <button
                  key={reason}
                  type="button"
                  onClick={() => {
                    setSelectedReason(reason);
                    setCustomReason('');
                  }}
                  className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                    isSelected
                      ? 'border-primary bg-primary/20 text-fg '
                      : 'border-border bg-surface text-fg-soft hover:border-border-strong hover:bg-surface-3'
                  }`}
                >
                  {reason}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom text option */}
        <div>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted">
            Or type a specific reason
          </label>
          <textarea
            value={customReason}
            onChange={(e) => {
              setCustomReason(e.target.value);
              if (e.target.value) setSelectedReason('');
            }}
            placeholder="e.g. Had an unexpected meeting with client..."
            rows={2}
            maxLength={250}
            className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-primary/50 focus:outline-none"
          />
        </div>

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl border border-border px-4 py-2 text-xs text-muted hover:bg-surface-2 hover:text-fg"
          >
            Cancel
          </button>
          <GlowButton
            type="button"
            size="sm"
            onClick={handleSubmit}
            disabled={(!selectedReason && !customReason.trim()) || isSubmitting}
            loading={isSubmitting}
          >
            Confirm Skip
          </GlowButton>
        </div>
      </div>
    </Modal>
  );
}

export default SkipReasonModal;
