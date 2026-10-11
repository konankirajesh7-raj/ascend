'use client';

import { cn } from '@/lib/utils/cn';
import { motion, AnimatePresence } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useCallback } from 'react';
import Portal from '@/components/ui/Portal';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClasses = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
};

export default function Modal({
  isOpen,
  onClose,
  title,
  children,
  className,
  size = 'md',
}: ModalProps) {
  const handleEscape = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    },
    [onClose]
  );

  useEffect(() => {
    if (isOpen) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.body.style.overflow = '';
    };
  }, [isOpen, handleEscape]);

  return (
    // In a portal: a dialog opened from inside a card (a task's "skip" form)
    // was positioned against that card whenever the card had a transform.
    <Portal>
    <AnimatePresence>
      {isOpen && (
        // The overlay scrolls, not the page behind it. It used to be a
        // flex-centred fixed box with no overflow, so a panel taller than the
        // viewport — any form once a phone keyboard opens — was clipped at
        // both ends and its Save/Confirm button became unreachable.
        <div className="fixed inset-0 z-[60] overflow-y-auto overscroll-contain">
          {/* Backdrop */}
          <motion.div
            className="fixed inset-0 bg-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />

          <div className="relative flex min-h-full items-center justify-center p-4">
          {/* Modal content */}
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className={cn(
              'relative w-full',
              sizeClasses[size],
              'bg-surface text-fg',
              'border border-border rounded-2xl',
              'shadow-pop',
              'p-6',
              className
            )}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
          >
            {/* Header */}
            {title && (
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-xl font-semibold text-fg">{title}</h2>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close dialog"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-subtle hover:text-fg hover:bg-surface-3 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            )}

            {/* Close button without title */}
            {!title && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-lg text-subtle hover:text-fg hover:bg-surface-3 transition-colors"
              >
                <X size={20} />
              </button>
            )}

            {children}
          </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>
    </Portal>
  );
}
