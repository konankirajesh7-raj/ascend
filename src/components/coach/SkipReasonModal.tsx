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
          <p className="text-sm font-medium text-white/90">{task.title}</p>
          <p className="text-xs text-white/50">
            {task.scheduled_time ? `Scheduled at ${task.scheduled_time}` : 'Scheduled for today'} ·{' '}
            {task.duration_minutes} min
          </p>
        </div>

        {/* AI Pattern Alert */}
        {skipPatternAlert && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
            <AlertCircle size={18} className="mt-0.5 flex-shrink-0 text-amber-400" />
            <div className="text-xs leading-relaxed">
              <p className="font-semibold text-amber-300">Coach Pattern Alert</p>
              <p className="mt-0.5">{skipPatternAlert}</p>
            </div>
          </div>
        )}

        {/* Preset Reason Chips */}
        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-wider text-white/60">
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
                      ? 'border-[#64FFDA] bg-[#64FFDA]/20 text-white shadow-[0_0_12px_rgba(100,255,218,0.2)]'
                      : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:bg-white/10'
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
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-white/60">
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
            className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-[#64FFDA]/50 focus:outline-none"
          />
        </div>

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="rounded-xl border border-white/10 px-4 py-2 text-xs text-white/60 hover:bg-white/5 hover:text-white"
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
