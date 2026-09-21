'use client';

import { cn } from '@/lib/utils/cn';

interface GradientTextProps {
  children: React.ReactNode;
  className?: string;
  from?: string;
  via?: string;
  to?: string;
  shimmer?: boolean;
}

export default function GradientText({
  children,
  className,
  from = '#6C63FF',
  via,
  to = '#00D4FF',
  shimmer = false,
}: GradientTextProps) {
  const gradientStyle = {
    backgroundImage: via
      ? `linear-gradient(to right, ${from}, ${via}, ${to})`
      : `linear-gradient(to right, ${from}, ${to})`,
    backgroundClip: 'text',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
    ...(shimmer
      ? {
          backgroundSize: '200% 100%',
          animation: 'shimmer 2s linear infinite',
        }
      : {}),
  };

  return (
    <span className={cn('inline-block', className)} style={gradientStyle}>
      {children}
    </span>
  );
}
