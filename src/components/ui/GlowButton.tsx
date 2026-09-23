'use client';

import { cn } from '@/lib/utils/cn';
import { Loader2 } from 'lucide-react';
import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
} from 'framer-motion';
import { forwardRef, useEffect, useState } from 'react';

interface GlowButtonProps {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  /** Colour of the animated border and the hover pulse. Defaults per variant. */
  glowColor?: string;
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
  primary: 'bg-[#6C63FF] text-white hover:bg-[#5B54E6]',
  secondary: 'bg-white/10 text-white border border-white/20 hover:bg-white/15 hover:border-white/30',
  ghost: 'bg-transparent text-white/70 hover:text-white hover:bg-white/5',
  danger: 'bg-[#F43F5E] text-white hover:bg-[#E11D48]',
};

// Ghost is deliberately glow-free: it is the quiet option in the hierarchy.
const variantGlow: Record<string, string | null> = {
  primary: '#6C63FF',
  secondary: 'rgba(255, 255, 255, 0.55)',
  ghost: null,
  danger: '#F43F5E',
};

/**
 * Framer interpolates box-shadow by parsing the colour inside it, so the glow
 * has to be handed over as a plain rgba() — `color-mix()` would parse as an
 * opaque token and the pulse would snap instead of animating.
 */
function withAlpha(color: string, alpha: number) {
  const hex = color.trim();

  if (hex.startsWith('#')) {
    const digits = hex.slice(1);
    const full =
      digits.length === 3
        ? digits
            .split('')
            .map((char) => char + char)
            .join('')
        : digits.slice(0, 6);
    if (full.length === 6) {
      const value = Number.parseInt(full, 16);
      const r = (value >> 16) & 255;
      const g = (value >> 8) & 255;
      const b = value & 255;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }

  const rgb = hex.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (rgb) {
    return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  }

  return hex;
}

// Every size clears the 44px minimum tap target from plan section 7 (P7-11).
const sizeClasses = {
  sm: 'min-h-11 px-4 py-2 text-sm rounded-lg gap-1.5',
  md: 'min-h-11 px-6 py-3 text-base rounded-xl gap-2',
  lg: 'min-h-12 px-8 py-4 text-lg rounded-xl gap-2.5',
};

const GlowButton = forwardRef<HTMLButtonElement, GlowButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      glowColor,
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
    const [isHovered, setIsHovered] = useState(false);
    const glow = glowColor ?? variantGlow[variant];

    // Drives the conic gradient's start angle. A motion value keeps the
    // repaint off React's render path — the element's style is written
    // directly each frame.
    const angle = useMotionValue(0);
    const borderBackground = useMotionTemplate`conic-gradient(from ${angle}deg, transparent 0deg, ${glow ?? 'transparent'} 70deg, transparent 150deg, transparent 210deg, ${glow ?? 'transparent'} 290deg, transparent 360deg)`;

    const wantsAnimation = Boolean(glow) && !reducedMotion && !isDisabled;

    useEffect(() => {
      if (!wantsAnimation) return;
      const controls = animate(angle, 360, {
        duration: 3,
        ease: 'linear',
        repeat: Infinity,
      });
      return () => {
        controls.stop();
        angle.set(0);
      };
    }, [angle, wantsAnimation]);

    const restingShadow = glow ? `0 0 20px ${withAlpha(glow, 0.3)}` : '0 0 0 rgba(0, 0, 0, 0)';
    const pulseShadow = glow
      ? [
          `0 0 12px ${withAlpha(glow, 0.35)}`,
          `0 0 26px ${withAlpha(glow, 0.75)}`,
          `0 0 12px ${withAlpha(glow, 0.35)}`,
        ]
      : [restingShadow];
    const shouldPulse = Boolean(glow) && wantsAnimation && isHovered;

    return (
      <motion.button
        ref={ref}
        type={type}
        aria-label={ariaLabel}
        title={title}
        className={cn(
          'group relative inline-flex items-center justify-center font-semibold',
          'transition-colors duration-300',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          'active:scale-[0.98]',
          variantClasses[variant],
          sizeClasses[size],
          isDisabled && 'pointer-events-none opacity-50',
          className
        )}
        disabled={isDisabled}
        onClick={onClick}
        onHoverStart={() => setIsHovered(true)}
        onHoverEnd={() => setIsHovered(false)}
        onFocus={() => setIsHovered(true)}
        onBlur={() => setIsHovered(false)}
        whileHover={reducedMotion ? undefined : { scale: 1.02 }}
        animate={shouldPulse ? { boxShadow: pulseShadow } : { boxShadow: restingShadow }}
        transition={
          shouldPulse
            ? { duration: 1.6, ease: 'easeInOut', repeat: Infinity }
            : { duration: 0.3, ease: 'easeOut' }
        }
      >
        {glow && (
          // A 1px ring cut out of the rotating gradient: the mask keeps the
          // fill outside the content box only, so the gradient reads as a
          // travelling border rather than a wash over the label.
          <motion.span
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-0 rounded-[inherit] opacity-0 transition-opacity duration-300',
              wantsAnimation && 'group-hover:opacity-100 group-focus-visible:opacity-100'
            )}
            style={{
              background: borderBackground,
              padding: 1,
              WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              WebkitMaskComposite: 'xor',
              mask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
              maskComposite: 'exclude',
            }}
          />
        )}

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
