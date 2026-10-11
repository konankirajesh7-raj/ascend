'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Globe, HelpCircle, Loader2, ShieldCheck } from 'lucide-react';
import { isOfficial } from '@/lib/search/mine';
import type { ResourceLink, Verdict } from '@/lib/ai/resources';

interface Result {
  verdict: Verdict;
  explanation: string;
  sources: ResourceLink[];
}

const VERDICT: Record<Verdict, { label: string; tone: string; Icon: typeof CheckCircle2 }> = {
  confirmed: { label: 'Matches what is published online', tone: 'border-success/30 bg-success/10 text-success-ink', Icon: CheckCircle2 },
  differs: { label: 'Something differs from what is published online', tone: 'border-warning/40 bg-warning/10 text-warning-ink', Icon: AlertTriangle },
  not_found: { label: 'Nothing about it was found online', tone: 'border-border bg-surface text-fg-soft', Icon: HelpCircle },
};

/**
 * "Check online": looks the notice's key facts up on the web. It only
 * reports — the notice and its tasks are never changed from here.
 */
export default function VerifyOnline({ circularId }: { circularId: string }) {
  const [state, setState] = useState<'idle' | 'checking' | 'done'>('idle');
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = async () => {
    setState('checking');
    setError(null);
    try {
      const response = await fetch(`/api/circulars/${circularId}/verify`, { method: 'POST' });
      const body = (await response.json().catch(() => ({}))) as Partial<Result> & { error?: string };
      if (!response.ok || !body.verdict) throw new Error(body.error ?? 'The check could not run right now.');
      setResult({ verdict: body.verdict, explanation: body.explanation ?? '', sources: body.sources ?? [] });
      setState('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The check could not run right now.');
      setState('idle');
    }
  };

  if (state !== 'done' || !result) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-3">
        <Globe size={16} className="text-primary-ink" />
        <p className="min-w-0 flex-1 text-xs text-muted">Not sure it is genuine, or the dates are current? Check it against official sites.</p>
        <button
          type="button"
          onClick={() => void check()}
          disabled={state === 'checking'}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-primary/40 px-3 text-xs font-semibold text-primary-ink hover:bg-primary/10 disabled:opacity-60"
        >
          {state === 'checking' ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
          {state === 'checking' ? 'Checking…' : 'Check online'}
        </button>
        {error && (
          <p role="alert" className="w-full text-xs text-danger-ink">
            {error}
          </p>
        )}
      </div>
    );
  }

  const { label, tone, Icon } = VERDICT[result.verdict];
  // One chip per site: several pages from one aggregator are not several sources.
  const sites = result.sources.filter((source, index, all) => all.findIndex((other) => other.domain === source.domain) === index);
  const official = sites.filter((source) => isOfficial(source.domain)).length;
  return (
    <div className={`space-y-2 rounded-2xl border p-4 ${tone}`} role="status">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Icon size={16} /> {label}
      </p>
      {result.explanation && <p className="text-sm leading-relaxed opacity-90">{result.explanation}</p>}
      {sites.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] uppercase tracking-wide opacity-60">
            Sources · {official} official
          </p>
          <div className="flex flex-wrap gap-1.5">
            {sites.map((source) => (
              <a
                key={source.url}
                href={source.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-2 px-2.5 py-1 text-xs text-fg-soft hover:border-border-strong"
              >
                {isOfficial(source.domain) && <ShieldCheck size={11} className="text-success-ink" aria-label="Official site" />}
                {source.domain}
                <ExternalLink size={10} className="opacity-50" />
              </a>
            ))}
          </div>
        </div>
      )}
      {official === 0 && (
        <p className="text-[11px] opacity-60">No government or university site was among the sources — treat this as a hint, and confirm with your college office.</p>
      )}
    </div>
  );
}
