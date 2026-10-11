'use client';

import { cn } from '@/lib/utils/cn';
import { Loader2 } from 'lucide-react';
import { motion, useReducedMotion } from 'framer-motion';
import { forwardRef } from 'react';

interface GlowButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
  'aria-label'?: string;
  title?: string;
}

const variantClasses = {
  primary: 'bg-primary text-white shadow-card hover:bg-primary-hover',
  secondary: 'border border-border-strong bg-surface text-fg hover:bg-surface-2',
  ghost: 'bg-transparent text-fg-soft hover:bg-surface-2 hover:text-fg',
  danger: 'bg-danger text-white shadow-card hover:bg-danger-hover',
};

// Every size clears the 44px minimum tap target.
const sizeClasses = {
  sm: 'min-h-11 px-4 py-2 text-sm rounded-lg gap-1.5',
  md: 'min-h-11 px-6 py-3 text-base rounded-xl gap-2',
  lg: 'min-h-12 px-8 py-4 text-lg rounded-xl gap-2.5',
};

/**
 * The app's button. (The name is historical: it glowed in the dark design.)
 */
const GlowButton = forwardRef<HTMLButtonElement, GlowButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      className,
      children,
      onClick,
      type = 'button',
      'aria-label': ariaLabel,
      title,
    },
    ref
  ) => {
    const isDisabled = disabled || loading;
    const reducedMotion = useReducedMotion();

    return (
      <motion.button
        ref={ref}
        type={type}
        aria-label={ariaLabel}
        title={title}
        className={cn(
          'relative inline-flex items-center justify-center font-semibold',
          'transition-colors duration-200',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
          'disabled:cursor-not-allowed disabled:opacity-50',
          variantClasses[variant],
          sizeClasses[size],
          isDisabled && 'pointer-events-none opacity-50',
          className
        )}
        disabled={isDisabled}
        onClick={onClick}
        whileHover={reducedMotion ? undefined : { scale: 1.02 }}
        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
        transition={{ duration: 0.15, ease: 'easeOut' }}
      >
        {loading ? (
          <>
            <Loader2 className="animate-spin" size={size === 'sm' ? 14 : size === 'lg' ? 20 : 16} />
            <span>Loading...</span>
          </>
        ) : (
          children
        )}
      </motion.button>
    );
  }
);

GlowButton.displayName = 'GlowButton';

export default GlowButton;
