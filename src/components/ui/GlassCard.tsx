'use client';

import { cn } from '@/lib/utils/cn';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { forwardRef } from 'react';

interface GlassCardProps extends HTMLMotionProps<'div'> {
  /** Draws attention to the card with a primary-coloured ring. */
  glow?: boolean;
  hoverLift?: boolean;
  children: React.ReactNode;
}

/**
 * The app's card: a solid surface with a hairline border and a soft shadow.
 * (The name is historical — it was a blurred glass panel in the dark design.
 * It is deliberately not blurred now: `backdrop-filter` starts a stacking
 * context, which is how cards used to paint over open menus.)
 */
const GlassCard = forwardRef<HTMLDivElement, GlassCardProps>(
  ({ glow = false, hoverLift = true, className, children, ...props }, ref) => {
    return (
      <motion.div
        ref={ref}
        className={cn(
          'relative rounded-2xl border border-border bg-surface shadow-card',
          'transition-[border-color,box-shadow] duration-200',
          hoverLift && 'hover:border-border-strong hover:shadow-pop',
          glow && 'ring-2 ring-primary/25',
          className
        )}
        whileHover={hoverLift ? { y: -2 } : undefined}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);

GlassCard.displayName = 'GlassCard';

export default GlassCard;
