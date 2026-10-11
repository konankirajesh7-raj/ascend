'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';
import { VIDEO_ASSETS, type VideoAssetKey } from './videoAssets';

interface PixVerseBackgroundProps {
  /** Which generated clip to play. See src/components/visuals/videoAssets.ts. */
  asset?: VideoAssetKey;
  /** Escape hatch for a one-off file that is not in the asset map. */
  src?: string;
  poster?: string;
  /** Overrides the asset's own gradient — e.g. the coach zone's mint/pink. */
  fallbackGradient?: string;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Optional PixVerse layer (P2-06). The gradient is the visual source of truth
 * and is painted *under* the clip, so the video blends into it rather than
 * replacing it — and the zone still looks finished when the asset has not been
 * generated, fails to load, or the visitor prefers reduced motion.
 */
export default function PixVerseBackground({
  asset = 'hero',
  src,
  poster,
  fallbackGradient,
  className,
  children,
}: PixVerseBackgroundProps) {
  const config = VIDEO_ASSETS[asset];
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();
  const isLazy = config.priority === 'lazy';

  const [deadSources, setDeadSources] = useState<ReadonlySet<string>>(new Set());
  const [hasApproached, setHasApproached] = useState(!isLazy);
  const [inView, setInView] = useState(!isLazy);
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const gradient = fallbackGradient ?? config.fallbackGradient;
  const webmSrc = src ?? (isMobile ? config.mobileWebm : config.webm);
  const mp4Src = src ? src.replace(/\.webm$/, '.mp4') : config.mp4;
  const posterSrc = poster ?? config.poster;

  // Every candidate source has to fail before we fall back to the gradient.
  const videoFailed = deadSources.size >= 2;
  // A clip that was never generated is not requested at all.
  const showVideo = mounted && !reducedMotion && !videoFailed && hasApproached && (config.generated || Boolean(src));

  // A missing .webm next to a working .mp4 is not a failure, so failures are
  // tracked per source rather than as a single boolean.
  const handleSourceError = useCallback(
    (source: string) => () => {
      setDeadSources((previous) => {
        if (previous.has(source)) return previous;
        const next = new Set(previous);
        next.add(source);
        return next;
      });
    },
    []
  );

  // New sources deserve a fresh attempt. Adjusting state during render is the
  // documented pattern for "reset when a prop changes"; an effect would render
  // one frame with the stale failure state first.
  const sourceKey = `${webmSrc ?? ''}|${mp4Src ?? ''}`;
  const [lastSourceKey, setLastSourceKey] = useState(sourceKey);
  if (sourceKey !== lastSourceKey) {
    setLastSourceKey(sourceKey);
    setDeadSources(new Set());
  }

  useEffect(() => {
    if (!mounted || reducedMotion || !isLazy) return;
    const element = containerRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setHasApproached(true);
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
        if (visible) setHasApproached(true);
      },
      { rootMargin: '200px' }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [mounted, reducedMotion, isLazy]);

  // Keep an off-screen lazy layer mounted but paused, rather than unmounting it
  // and restarting the download every time it scrolls back into view.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (inView) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, [inView, showVideo]);

  return (
    <div
      ref={containerRef}
      className={cn('absolute inset-0 overflow-hidden bg-bg pointer-events-none', className)}
    >
      <div className="absolute inset-0" style={{ background: gradient }} />
      {showVideo && (
        <video
          ref={videoRef}
          key={webmSrc}
          className="absolute inset-0 h-full w-full object-cover opacity-45 mix-blend-multiply dark:mix-blend-screen"
          autoPlay
          muted
          loop
          playsInline
          preload={isLazy ? 'none' : 'metadata'}
          poster={posterSrc}
          onError={() => setDeadSources(new Set([webmSrc, mp4Src]))}
          aria-hidden="true"
        >
          <source src={webmSrc} type="video/webm" onError={handleSourceError(webmSrc)} />
          <source src={mp4Src} type="video/mp4" onError={handleSourceError(mp4Src)} />
        </video>
      )}
      {children}
    </div>
  );
}
