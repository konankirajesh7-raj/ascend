'use client';

import { cn } from '@/lib/utils/cn';
import { Loader2 } from 'lucide-react';
import { forwardRef } from 'react';

interface GlowButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  glowColor?: string;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit' | 'reset';
}

const variantClasses = {
  primary:
    'bg-[#6C63FF] text-white hover:bg-[#5B54E6] shadow-[0_0_20px_rgba(108,99,255,0.3)]',
  secondary:
    'bg-white/10 text-white border border-white/20 hover:bg-white/15 hover:border-white/30',
  ghost:
    'bg-transparent text-white/70 hover:text-white hover:bg-white/5',
  danger:
    'bg-[#F43F5E] text-white hover:bg-[#E11D48] shadow-[0_0_20px_rgba(244,63,94,0.3)]',
};

const sizeClasses = {
  sm: 'px-4 py-2 text-sm rounded-lg gap-1.5',
  md: 'px-6 py-3 text-base rounded-xl gap-2',
  lg: 'px-8 py-4 text-lg rounded-xl gap-2.5',
};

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
    },
    ref
  ) => {
    const isDisabled = disabled || loading;

    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center font-semibold',
          'transition-all duration-300',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          'active:scale-[0.98] hover:scale-[1.02]',
          variantClasses[variant],
          sizeClasses[size],
          isDisabled && 'pointer-events-none opacity-50',
          className
        )}
        disabled={isDisabled}
        onClick={onClick}
      >
        {loading ? (
          <>
            <Loader2 className="animate-spin" size={size === 'sm' ? 14 : size === 'lg' ? 20 : 16} />
            <span>Loading...</span>
          </>
        ) : (
          children
        )}
      </button>
    );
  }
);

GlowButton.displayName = 'GlowButton';

export default GlowButton;
