// ASCEND Design System — Color Tokens & Theme Config

export const colors = {
  // Zone 1 — Landing Page & Auth
  landing: {
    background: '#0A0A1A',
    primary: '#6C63FF',
    accent: '#00D4FF',
    textPrimary: '#FFFFFF',
    textSecondary: '#94A3B8',
    glow: 'rgba(108, 99, 255, 0.4)',
  },
  // Zone 2 — Dashboard
  dashboard: {
    background: '#0D1117',
    primary: '#FF6B6B',
    accent: '#FFD93D',
    success: '#10B981',
    warning: '#F59E0B',
    danger: '#F43F5E',
  },
  // Zone 3 — Goal Builder
  goals: {
    background: '#1A0A2E',
    primary: '#A855F7',
    accent: '#34D399',
    surface: 'rgba(168, 85, 247, 0.1)',
  },
  // Zone 4 — AI Coach
  coach: {
    background: '#0A192F',
    primary: '#64FFDA',
    accent: '#FF79C6',
    coachBubble: 'rgba(100, 255, 218, 0.1)',
    userBubble: 'rgba(108, 99, 255, 0.15)',
  },
  // Zone 5 — Progress & Stats
  progress: {
    background: '#0F172A',
    primary: '#F59E0B',
    accent: '#10B981',
    chartLines: '#22D3EE',
  },
  // Zone 6 — Streaks & Badges (Dynamic)
  badges: {
    common: 'linear-gradient(135deg, #3B82F6, #6366F1)',
    rare: 'linear-gradient(135deg, #8B5CF6, #A855F7)',
    epic: 'linear-gradient(135deg, #F59E0B, #EF4444)',
    legendary: 'linear-gradient(135deg, #FFD700, #FF6B6B, #A855F7)',
  },
} as const;

export const fonts = {
  display: 'Inter, sans-serif',
  body: 'Inter, sans-serif',
  code: 'JetBrains Mono, monospace',
} as const;

export const levels = [
  { level: 1, points: 0, cumulative: 0, name: 'Beginner', color: '#94A3B8' },
  { level: 2, points: 100, cumulative: 100, name: 'Getting Started', color: '#3B82F6' },
  { level: 3, points: 200, cumulative: 300, name: 'Building Momentum', color: '#6366F1' },
  { level: 4, points: 300, cumulative: 600, name: 'On a Roll', color: '#8B5CF6' },
  { level: 5, points: 400, cumulative: 1000, name: 'Consistent', color: '#A855F7' },
  { level: 6, points: 500, cumulative: 1500, name: 'Dedicated', color: '#F59E0B' },
  { level: 7, points: 700, cumulative: 2200, name: 'Unstoppable', color: '#EF4444' },
  { level: 8, points: 800, cumulative: 3000, name: 'Master', color: '#F97316' },
  { level: 9, points: 1000, cumulative: 4000, name: 'Legend', color: '#FFD700' },
  { level: 10, points: 1500, cumulative: 5500, name: 'Ascended ✨', color: 'rainbow' },
] as const;
