'use client';

import { cn } from '@/lib/utils/cn';

interface AuroraBackgroundProps {
  className?: string;
  colors?: string[];
  children?: React.ReactNode;
}

export default function AuroraBackground({
  className,
  colors = ['#6C63FF', '#00D4FF', '#A855F7', '#FF6B6B'],
  children,
}: AuroraBackgroundProps) {
  return (
    <div className={cn('relative overflow-hidden', className)}>
      {/* Aurora blobs */}
      <div className="absolute inset-0 overflow-hidden">
        {colors.map((color, i) => (
          <div
            key={i}
            className="absolute rounded-full blur-[120px] opacity-20"
            style={{
              background: color,
              width: `${40 + i * 10}%`,
              height: `${40 + i * 10}%`,
              left: `${10 + i * 20}%`,
              top: `${10 + ((i * 25) % 60)}%`,
              animation: `float ${8 + i * 2}s ease-in-out infinite`,
              animationDelay: `${i * 1.5}s`,
            }}
          />
        ))}
      </div>

      {/* Content */}
      {children && <div className="relative z-10">{children}</div>}
    </div>
  );
}
