'use client';

import type { CSSProperties } from 'react';
import { Toaster } from 'sonner';
import { useTheme } from 'next-themes';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

/**
 * Toasts in the app's own colours. On a phone they sit at the top, clear of the
 * bottom navigation and the add button; on a wider screen, bottom-right.
 */
export default function AppToaster() {
  const { resolvedTheme } = useTheme();
  const { isMobile } = useVisualPreferences();

  return (
    <Toaster
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
      position={isMobile ? 'top-center' : 'bottom-right'}
      closeButton
      visibleToasts={3}
      offset={24}
      mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)', left: 12, right: 12 }}
      toastOptions={{ duration: 4500 }}
      style={
        {
          '--normal-bg': 'var(--surface)',
          '--normal-text': 'var(--fg)',
          '--normal-border': 'var(--border)',
          '--border-radius': '12px',
        } as CSSProperties
      }
    />
  );
}
