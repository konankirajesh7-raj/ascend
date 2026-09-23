'use client';

import { useEffect, useRef, useState } from 'react';

// Cloudflare Turnstile, rendered explicitly so the widget only appears once the
// server says it is needed (after three failed logins — plan item P1-07).
// Without NEXT_PUBLIC_TURNSTILE_SITE_KEY this component renders nothing and the
// rate limit remains the only control; see docs/AUTH-SETUP.md.

interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
  theme?: 'light' | 'dark' | 'auto';
  action?: string;
  appearance?: 'always' | 'execute' | 'interaction-only';
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string | undefined;
  remove: (widgetId: string) => void;
  reset: (widgetId?: string) => void;
  ready?: (callback: () => void) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => {
      scriptPromise = null;
      reject(new Error('The verification script could not be loaded.'));
    });

    if (!existing) {
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });

  return scriptPromise;
}

export interface TurnstileWidgetProps {
  /** Receives the token to send with the form. */
  onVerify: (token: string) => void;
  /** Called when the token expires or the challenge fails, so the form can clear it. */
  onInvalidate?: () => void;
  /** Distinguishes the widget in Cloudflare's analytics. */
  action?: string;
  className?: string;
}

export default function TurnstileWidget({
  onVerify,
  onInvalidate,
  action = 'login',
  className,
}: TurnstileWidgetProps) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const containerRef = useRef<HTMLDivElement>(null);
  const [loadError, setLoadError] = useState(false);

  // Latest callbacks without re-rendering the widget on every parent update.
  // Assigned in an effect rather than during render: mutating a ref while
  // rendering is not safe under concurrent React.
  const onVerifyRef = useRef(onVerify);
  const onInvalidateRef = useRef(onInvalidate);

  useEffect(() => {
    onVerifyRef.current = onVerify;
    onInvalidateRef.current = onInvalidate;
  }, [onVerify, onInvalidate]);

  useEffect(() => {
    if (!siteKey) return;

    let widgetId: string | undefined;
    let cancelled = false;

    void loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;

        const render = () => {
          if (cancelled || !containerRef.current || !window.turnstile) return;
          widgetId = window.turnstile.render(containerRef.current, {
            sitekey: siteKey,
            action,
            theme: 'dark',
            callback: (token) => onVerifyRef.current(token),
            'expired-callback': () => onInvalidateRef.current?.(),
            'timeout-callback': () => onInvalidateRef.current?.(),
            'error-callback': () => onInvalidateRef.current?.(),
          });
        };

        if (window.turnstile.ready) window.turnstile.ready(render);
        else render();
      })
      .catch(() => {
        if (!cancelled) setLoadError(true);
      });

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          // The widget was already torn down with its container.
        }
      }
    };
  }, [siteKey, action]);

  if (!siteKey) return null;

  if (loadError) {
    return (
      <div className={className}>
        <div className="p-3 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20">
          <p className="text-xs text-[#F59E0B]">
            The verification check could not load — an extension or network filter is likely
            blocking it. Allow challenges.cloudflare.com and reload the page.
          </p>
        </div>
      </div>
    );
  }

  return <div ref={containerRef} className={className} />;
}
