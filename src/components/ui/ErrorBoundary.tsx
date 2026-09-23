'use client';

import React from 'react';
import { AlertTriangle, RotateCcw, Send, Copy, Check } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

type CaughtError = Error & { digest?: string };

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Shown in the message and in the report, e.g. "Today's Routines". */
  section?: string;
  className?: string;
  /** Rendered instead of the default card when provided. */
  fallback?: (error: CaughtError, reset: () => void) => React.ReactNode;
  /** Runs after the user presses Try again — refetch hooks live here. */
  onReset?: () => void;
}

interface ErrorBoundaryState {
  error: CaughtError | null;
  copied: boolean;
}

/**
 * Per-section error isolation (plan P7-22). Wrapping each widget separately
 * means one failing query degrades that card instead of blanking the route.
 */
export default class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null, copied: false };

  static getDerivedStateFromError(error: CaughtError): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: CaughtError, info: React.ErrorInfo) {
    console.error(`[ASCEND] ${this.props.section ?? 'Section'} crashed:`, error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null, copied: false });
    this.props.onReset?.();
  };

  private report = () => {
    const { error } = this.state;
    if (!error) return `ASCEND error\n\nNo details captured.`;
    return [
      `Section: ${this.props.section ?? 'Unknown'}`,
      `Message: ${error.message}`,
      error.digest ? `Digest: ${error.digest}` : null,
      `Page: ${typeof window === 'undefined' ? 'n/a' : window.location.pathname}`,
      `When: ${new Date().toISOString()}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  private copyDetails = async () => {
    try {
      await navigator.clipboard.writeText(this.report());
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  render() {
    const { error } = this.state;
    const { children, fallback, section, className } = this.props;

    if (!error) return children;
    if (fallback) return fallback(error, this.reset);

    // Only offer the mailto route when a support address is actually
    // configured; otherwise copying the details is the honest fallback.
    const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;
    const mailto = supportEmail
      ? `mailto:${supportEmail}?subject=${encodeURIComponent(
          `ASCEND issue: ${section ?? 'app'}`
        )}&body=${encodeURIComponent(this.report())}`
      : null;

    return (
      <div
        role="alert"
        className={cn(
          'rounded-2xl border border-rose-500/25 bg-rose-500/[0.07] p-5',
          'flex flex-col gap-3',
          className
        )}
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-rose-200">
          <AlertTriangle size={16} />
          <span>{section ? `${section} didn't load` : "This section didn't load"}</span>
        </div>

        <p className="text-xs leading-relaxed text-white/65">
          Something broke on our side, not yours. The rest of the page still works — try
          reloading this part, and send us the details if it keeps happening.
        </p>

        {error.digest && (
          <p className="font-mono text-[11px] text-white/35">Reference: {error.digest}</p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={this.reset}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/20"
          >
            <RotateCcw size={14} /> Try again
          </button>

          {mailto ? (
            <a
              href={mailto}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Send size={14} /> Report this
            </a>
          ) : (
            <button
              type="button"
              onClick={() => void this.copyDetails()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white"
            >
              {this.state.copied ? <Check size={14} /> : <Copy size={14} />}
              {this.state.copied ? 'Details copied' : 'Copy error details'}
            </button>
          )}
        </div>
      </div>
    );
  }
}
