import { cn } from '@/lib/utils/cn';

interface GradientTextProps {
  children: React.ReactNode;
  className?: string;
  shimmer?: boolean;
}

/**
 * Emphasis for a word or two in a heading: the primary colour in the light
 * theme, an indigo-to-sky gradient in the dark one (`.gradient-text` in
 * globals.css).
 */
export default function GradientText({ children, className, shimmer = false }: GradientTextProps) {
  return <span className={cn('gradient-text inline-block', shimmer && 'animate-shimmer', className)}>{children}</span>;
}
