'use client';

import { useEffect, useState } from 'react';

interface VisualPreferences {
  mounted: boolean;
  isMobile: boolean;
  reducedMotion: boolean;
}

const MOBILE_QUERY = '(max-width: 767px)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function useVisualPreferences(): VisualPreferences {
  const [preferences, setPreferences] = useState<VisualPreferences>({
    mounted: false,
    isMobile: false,
    reducedMotion: false,
  });

  useEffect(() => {
    const mobileQuery = window.matchMedia(MOBILE_QUERY);
    const motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);

    // Listens to media-query changes, not `resize`. A phone fires resize
    // continuously while scrolling (the address bar shows and hides), and each
    // one used to allocate a fresh object — a new state value every time —
    // re-rendering every 3D canvas and video layer that reads this hook.
    const update = () => {
      const next = {
        mounted: true,
        isMobile: mobileQuery.matches,
        reducedMotion: motionQuery.matches,
      };
      setPreferences((previous) =>
        previous.mounted === next.mounted &&
        previous.isMobile === next.isMobile &&
        previous.reducedMotion === next.reducedMotion
          ? previous
          : next,
      );
    };

    update();
    mobileQuery.addEventListener('change', update);
    motionQuery.addEventListener('change', update);
    return () => {
      mobileQuery.removeEventListener('change', update);
      motionQuery.removeEventListener('change', update);
    };
  }, []);

  return preferences;
}
