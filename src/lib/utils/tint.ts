import type { CSSProperties } from 'react';

/**
 * Goals, levels and timetable blocks carry their own colour. Used raw as text
 * it is often too pale on a white card (amber, sky) or too dark on a dark one,
 * so text is drawn in the colour pulled a little towards the theme's own text
 * colour — still clearly "that colour", and readable in both themes.
 */
export const inkOf = (color: string) => `color-mix(in srgb, ${color} 72%, var(--fg))`;

/** A quiet chip in a data colour: pale fill, readable text. */
export function tintStyle(color: string): CSSProperties {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 14%, transparent)`,
    color: inkOf(color),
  };
}

/** The same pale fill with a hairline in the colour, for icon tiles. */
export function tileStyle(color: string): CSSProperties {
  return {
    backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
    border: `1px solid color-mix(in srgb, ${color} 28%, transparent)`,
    color,
  };
}
