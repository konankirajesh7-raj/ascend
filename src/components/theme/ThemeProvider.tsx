'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

/**
 * Puts `class="dark"` on <html> when the student picks dark (or picks System
 * and the device is dark). Light is the default. next-themes injects a tiny
 * inline script so the right theme is painted before React hydrates.
 */
export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}
