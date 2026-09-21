'use client';

import { useEffect, useState } from 'react';

interface VisualPreferences {
  mounted: boolean;
  isMobile: boolean;
  reducedMotion: boolean;
}

export function useVisualPreferences(): VisualPreferences {
  const [preferences, setPreferences] = useState<VisualPreferences>({
    mounted: false,
    isMobile: false,
    reducedMotion: false,
  });

  useEffect(() => {
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      setPreferences({
        mounted: true,
        isMobile: window.matchMedia('(max-width: 767px)').matches,
        reducedMotion: motionQuery.matches,
      });
    };

    update();
    motionQuery.addEventListener('change', update);
    window.addEventListener('resize', update);
    return () => {
      motionQuery.removeEventListener('change', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  return preferences;
}
