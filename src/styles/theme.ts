// ASCEND colours for code that cannot use a CSS class: Three.js materials,
// canvas drawing, generated images. Everything else uses the utilities from
// src/app/globals.css (bg-surface, text-muted, bg-primary …). The values here
// mirror the CSS variables there; test/theme-tokens.test.mjs keeps them equal.

export const palette = {
  light: {
    bg: '#F7F7F8',
    surface: '#FFFFFF',
    border: '#E4E4E7',
    fg: '#18181B',
    muted: '#71717A',
    primary: '#4F46E5',
    primaryInk: '#4F46E5',
    accent: '#EA580C',
    accentInk: '#C2410C',
    success: '#16A34A',
    successInk: '#15803D',
    warning: '#D97706',
    warningInk: '#B45309',
    danger: '#DC2626',
    dangerInk: '#B91C1C',
    info: '#0284C7',
    infoInk: '#0369A1',
    gold: '#EAB308',
    goldInk: '#A16207',
  },
  dark: {
    bg: '#0B0B0E',
    surface: '#18181B',
    border: '#27272A',
    fg: '#FAFAFA',
    muted: '#A1A1AA',
    primary: '#6366F1',
    primaryInk: '#A5B4FC',
    accent: '#EA580C',
    accentInk: '#FB923C',
    success: '#16A34A',
    successInk: '#4ADE80',
    warning: '#D97706',
    warningInk: '#FBBF24',
    danger: '#DC2626',
    dangerInk: '#F87171',
    info: '#0284C7',
    infoInk: '#38BDF8',
    gold: '#EAB308',
    goldInk: '#FACC15',
  },
} as const;

export type ThemeName = keyof typeof palette;
export type ThemeColors = { [K in keyof (typeof palette)['light']]: string };

/** `#RRGGBB` + alpha (0–1) as an rgba() string — for canvas, shadows and gradients. */
export function withAlpha(hex: string, alpha: number): string {
  const value = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  if (Number.isNaN(value)) return hex;
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** Confetti for the celebration effects: vivid on either theme. */
export const confetti = ['#EAB308', '#EA580C', '#4F46E5', '#0284C7', '#16A34A', '#DB2777'] as const;

export const rarityColors: Record<string, readonly string[]> = {
  common: ['#0284C7', '#4F46E5'],
  rare: ['#7C3AED', '#9333EA'],
  epic: ['#D97706', '#DC2626'],
  legendary: ['#EAB308', '#EA580C', '#9333EA'],
};

/** Goal colours a student can pick: mid-tone, so they read on light and dark. */
export const goalPalette = ['#4F46E5', '#9333EA', '#0284C7', '#0D9488', '#16A34A', '#D97706', '#EA580C', '#DB2777'] as const;

export const categoryColors = {
  fitness: '#EA580C',
  education: '#4F46E5',
  career: '#0284C7',
  creative: '#9333EA',
  health: '#16A34A',
  finance: '#D97706',
  social: '#DB2777',
  custom: '#0D9488',
} as const;

// Colours saved with goals made in the old dark design: neon tints that vanish
// on a light surface. They are drawn in today's nearest palette colour.
const LEGACY_GOAL_COLORS: Record<string, string> = {
  '#A855F7': '#9333EA',
  '#6C63FF': '#4F46E5',
  '#00D4FF': '#0284C7',
  '#FF6B6B': '#EA580C',
  '#10B981': '#16A34A',
  '#FFD93D': '#D97706',
  '#EC4899': '#DB2777',
  '#F97316': '#EA580C',
  '#8B5CF6': '#7C3AED',
  '#64FFDA': '#0D9488',
  '#F59E0B': '#D97706',
};

/** The colour to draw a goal in: its own, translated if it predates the light theme. */
export function resolveGoalColor(color?: string | null): string {
  if (!color) return goalPalette[0];
  return LEGACY_GOAL_COLORS[color.toUpperCase()] ?? color;
}

// Every level colour is a plain #RRGGBB (callers append an alpha), mid-tone so
// it reads on both the light and the dark surface.
export const levels = [
  { level: 1, points: 0, cumulative: 0, name: 'Beginner', color: '#71717A' },
  { level: 2, points: 100, cumulative: 100, name: 'Getting Started', color: '#0284C7' },
  { level: 3, points: 200, cumulative: 300, name: 'Building Momentum', color: '#4F46E5' },
  { level: 4, points: 300, cumulative: 600, name: 'On a Roll', color: '#7C3AED' },
  { level: 5, points: 400, cumulative: 1000, name: 'Consistent', color: '#9333EA' },
  { level: 6, points: 500, cumulative: 1500, name: 'Dedicated', color: '#D97706' },
  { level: 7, points: 700, cumulative: 2200, name: 'Unstoppable', color: '#DC2626' },
  { level: 8, points: 800, cumulative: 3000, name: 'Master', color: '#EA580C' },
  { level: 9, points: 1000, cumulative: 4000, name: 'Legend', color: '#CA8A04' },
  { level: 10, points: 1500, cumulative: 5500, name: 'Ascended ✨', color: '#DB2777' },
] as const;
