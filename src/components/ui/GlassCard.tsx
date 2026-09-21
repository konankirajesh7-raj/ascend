'use client';

import { cn } from '@/lib/utils/cn';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { forwardRef } from 'react';

interface GlassCardProps extends HTMLMotionProps<'div'> {
  glow?: boolean;
  glowColor?: string;
  hoverLift?: boolean;
  children: React.ReactNode;
}

const GlassCard = forwardRef<HTMLDivElement, GlassCardProps>(
  ({ glow = false, glowColor = 'rgba(108, 99, 255, 0.4)', hoverLift = true, className, children, ...props }, ref) => {
    return (
      <motion.div
        ref={ref}
        className={cn(
          'relative rounded-2xl',
          'bg-white/5 backdrop-blur-xl',
          'border border-white/[0.08]',
          'shadow-[0_8px_32px_rgba(0,0,0,0.3),inset_0_1px_0_rgba(255,255,255,0.05)]',
          'transition-colors duration-300',
          hoverLift && 'hover:bg-white/[0.08] hover:border-white/[0.12]',
          className
        )}
        style={glow ? { boxShadow: `0 0 20px ${glowColor}, 0 0 60px ${glowColor.replace('0.4', '0.15')}` } : undefined}
        whileHover={hoverLift ? { y: -2, boxShadow: `0 12px 40px rgba(0,0,0,0.4), 0 0 20px ${glowColor}` } : undefined}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);

GlassCard.displayName = 'GlassCard';

export default GlassCard;
