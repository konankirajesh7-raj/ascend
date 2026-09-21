'use client';

import { cn } from '@/lib/utils/cn';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'common' | 'rare' | 'epic' | 'legendary';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const variantStyles = {
  common: 'bg-gradient-to-r from-[#3B82F6] to-[#6366F1] shadow-[0_0_12px_rgba(59,130,246,0.3)]',
  rare: 'bg-gradient-to-r from-[#8B5CF6] to-[#A855F7] shadow-[0_0_12px_rgba(139,92,246,0.3)]',
  epic: 'bg-gradient-to-r from-[#F59E0B] to-[#EF4444] shadow-[0_0_12px_rgba(245,158,11,0.3)]',
  legendary:
    'bg-gradient-to-r from-[#FFD700] via-[#FF6B6B] to-[#A855F7] shadow-[0_0_16px_rgba(255,215,0,0.4)] animate-pulse-glow',
};

const sizeStyles = {
  sm: 'px-2 py-0.5 text-xs',
  md: 'px-3 py-1 text-sm',
  lg: 'px-4 py-1.5 text-base',
};

export default function Badge({
  children,
  variant = 'common',
  size = 'md',
  className,
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center font-semibold rounded-full text-white',
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
    >
      {children}
    </span>
  );
}
