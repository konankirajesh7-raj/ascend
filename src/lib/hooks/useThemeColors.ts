'use client';

import { useTheme } from 'next-themes';
import { palette, type ThemeColors } from '@/styles/theme';

/**
 * The current theme's colours as plain hex strings, for Three.js and canvas
 * code. Light until the theme is known, which is also what the server renders.
 */
export function useThemeColors(): ThemeColors & { isDark: boolean } {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  return { ...palette[isDark ? 'dark' : 'light'], isDark };
}
