'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, Mail, RefreshCw } from 'lucide-react';

type GmailMessageRow = {
  id: string;
  account_email: string;
  sender_email: string | null;
  sender_name: string | null;
  subject: string | null;
  received_at: string;
  verdict: 'pending' | 'actionable' | 'processing' | 'review';
  notice_id: string | null;
  has_attachments: boolean;
  is_unread: boolean;
  gmail_url: string;
};

type GmailMessagesResponse = { accounts: number; messages: GmailMessageRow[] };

const VERDICT_LABEL: Record<GmailMessageRow['verdict'], string> = {
  pending: 'Checking',
  actionable: 'Potential notice',
  processing: 'Reading notice',
  review: 'Review in Gmail',
};

export default function GmailInbox() {
  const [messages, setMessages] = useState<GmailMessageRow[]>([]);
  const [accounts, setAccounts] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMessages = useCallback(async (signal?: AbortSignal): Promise<GmailMessagesResponse> => {
    const response = await fetch('/api/integrations/google/messages', {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null) as { accounts?: unknown; messages?: unknown; error?: unknown } | null;
    if (!response.ok || !payload || !Array.isArray(payload.messages)) {
      if (response.status === 503) throw new Error('Gmail imports are not available yet. Check the integration setup in Connections.');
      throw new Error(typeof payload?.error === 'string' ? payload.error : 'Gmail imports could not be loaded.');
    }
    return {
      accounts: typeof payload.accounts === 'number' ? payload.accounts : 0,
      messages: payload.messages as GmailMessageRow[],
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchMessages();
      setAccounts(payload.accounts);
      setMessages(payload.messages);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gmail imports could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [fetchMessages]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchMessages(controller.signal)
      .then((payload) => {
        if (controller.signal.aborted) return;
        setAccounts(payload.accounts);
        setMessages(payload.messages);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Gmail imports could not be loaded.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [fetchMessages]);

  return (
    <section aria-labelledby="gmail-inbox-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="gmail-inbox-heading" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Gmail imports
          </h2>
          <p className="mt-1 text-xs text-muted">Message text stays out of this list; open Gmail to read the original.</p>
        </div>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-fg-soft hover:bg-surface-2 disabled:opacity-50"
        >
          {loading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
          Refresh
        </button>
      </div>

      {error && <p role="status" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-warning-ink">{error}</p>}
      {!error && !loading && accounts === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-surface-2/60 p-4 text-sm text-muted">
          No Gmail accounts connected. <Link href="/connections" className="font-semibold text-primary-ink underline underline-offset-2">Connect an account</Link> to import college mail.
        </p>
      )}
      {!error && !loading && accounts > 0 && messages.length === 0 && (
        <p className="rounded-xl border border-dashed border-border bg-surface-2/60 p-4 text-sm text-muted">
          No new Gmail messages need review right now.
        </p>
      )}
      {messages.length > 0 && (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface">
          {messages.map((message) => (
            <li key={message.id} className="flex flex-wrap items-center gap-3 p-3.5 md:p-4">
              <span className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ' + (message.is_unread ? 'bg-primary/10 text-primary-ink' : 'bg-surface-3 text-muted')}>
                <Mail size={17} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold text-fg">{message.subject || '(No subject)'}</p>
                  <span className="rounded-full border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-muted">
                    {VERDICT_LABEL[message.verdict]}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {message.sender_name || message.sender_email || 'Sender unavailable'}
                  {message.account_email && ' · ' + message.account_email}
                  {message.has_attachments && ' · attachment'}
                  {' · ' + new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(message.received_at))}
                </p>
              </div>
              <a
                href={message.gmail_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-fg-soft hover:bg-surface-2"
                aria-label={'Open ' + (message.subject || 'email') + ' from ' + message.account_email + ' in Gmail'}
              >
                Open in Gmail <ExternalLink size={13} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
