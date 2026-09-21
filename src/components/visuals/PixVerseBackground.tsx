'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils/cn';

interface PixVerseBackgroundProps {
  src?: string;
  poster?: string;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Optional PixVerse layer. The gradient remains the visual source of truth when
 * a generated asset is not present, fails to load, or motion is reduced.
 */
export default function PixVerseBackground({
  src = '/videos/hero-loop.webm',
  poster = '/videos/hero-poster.jpg',
  className,
  children,
}: PixVerseBackgroundProps) {
  const [videoFailed, setVideoFailed] = useState(false);

  return (
    <div className={cn('absolute inset-0 overflow-hidden bg-[#0A0A1A] pointer-events-none', className)}>
      {!videoFailed && (
        <video
          className="absolute inset-0 h-full w-full object-cover opacity-45"
          autoPlay
          muted
          loop
          playsInline
          poster={poster}
          onError={() => setVideoFailed(true)}
          aria-hidden="true"
        >
          <source src={src} type="video/webm" />
          <source src={src.replace(/\.webm$/, '.mp4')} type="video/mp4" />
        </video>
      )}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(108,99,255,0.28),transparent_42%),linear-gradient(145deg,#0a0a1a_0%,#151033_48%,#071d2a_100%)]" />
      {children}
    </div>
  );
}
