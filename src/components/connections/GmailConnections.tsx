'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, Check, CircleHelp, Loader2, Mail, RefreshCw, Trash2 } from 'lucide-react';

const ACCOUNTS_ENDPOINT = '/api/integrations/google/accounts';
const CONNECT_ENDPOINT = '/api/integrations/google/start';

type AccountFilter = {
  primary: boolean;
  college_domains: string[];
};

type GmailAccount = {
  id: string;
  email: string;
  status: string;
  filter: AccountFilter;
  last_synced_at: string | null;
  last_error: string | null;
  syncing: boolean;
};

type GmailConnectionsProps = {
  missingConfiguration: readonly string[];
};

const fieldClass =
  'min-h-11 w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm text-fg outline-none placeholder:text-subtle focus:border-primary focus:ring-2 focus:ring-primary/20';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function parseAccount(value: unknown): GmailAccount | null {
  if (!isRecord(value)) return null;
  const id = readText(value.id);
  const email = readText(value.email);
  if (!id || !email) return null;

  const rawFilter = isRecord(value.filter) ? value.filter : {};
  const rawDomains = rawFilter.college_domains ?? rawFilter.collegeDomains;
  const collegeDomains = Array.isArray(rawDomains)
    ? rawDomains.filter((domain): domain is string => typeof domain === 'string')
    : [];

  return {
    id,
    email,
    status: readText(value.status) ?? 'unknown',
    filter: {
      primary:
        typeof rawFilter.primary === 'boolean'
          ? rawFilter.primary
          : typeof rawFilter.include_primary === 'boolean'
            ? rawFilter.include_primary
            : true,
      college_domains: collegeDomains,
    },
    last_synced_at: readText(value.last_synced_at ?? value.lastSyncedAt),
    last_error: readText(value.last_error ?? value.lastError),
    syncing: value.syncing === true,
  };
}

async function readResponse(response: Response): Promise<unknown> {
  return response.json().catch(() => null) as Promise<unknown>;
}

function responseError(body: unknown, fallback: string): string {
  if (!isRecord(body)) return fallback;
  return readText(body.error) ?? readText(body.message) ?? fallback;
}

async function loadAccounts(signal?: AbortSignal): Promise<GmailAccount[]> {
  const all: GmailAccount[] = [];
  let offset = 0;
  for (let page = 0; page < 1000; page += 1) {
    const response = await fetch(`${ACCOUNTS_ENDPOINT}?offset=${offset}`, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
      headers: { Accept: 'application/json' },
    });
    const body = await readResponse(response);
    if (!response.ok)
      throw new Error(responseError(body, 'Could not load Gmail accounts. Try again.'));
    if (!isRecord(body) || !Array.isArray(body.accounts)) {
      throw new Error('The Gmail accounts response was not recognised. Refresh and try again.');
    }

    const accounts = body.accounts.map(parseAccount);
    if (accounts.some((account) => account === null)) {
      throw new Error('Some Gmail account details could not be read. Refresh and try again.');
    }
    all.push(...accounts as GmailAccount[]);

    if (body.next_offset === null) return all;
    if (typeof body.next_offset !== 'number' || body.next_offset <= offset) {
      throw new Error('The Gmail account pages could not be read. Refresh and try again.');
    }
    offset = body.next_offset;
  }
  throw new Error('This account has too many connected Gmail mailboxes to list at once.');
}

async function mutateAccount(
  accountId: string,
  method: 'PATCH' | 'POST' | 'DELETE',
  body?: unknown
): Promise<unknown> {
  const response = await fetch(
    `${ACCOUNTS_ENDPOINT}/${encodeURIComponent(accountId)}${method === 'POST' ? '/sync' : ''}`,
    {
      method,
      credentials: 'same-origin',
      headers:
        body === undefined
          ? { Accept: 'application/json' }
          : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }
  );
  const result = await readResponse(response);
  if (!response.ok)
    throw new Error(responseError(result, 'That Gmail action could not be completed. Try again.'));
  return result;
}

function statusPresentation(status: string) {
  const normalised = status.toLowerCase().replaceAll('-', '_');
  if (['active', 'connected', 'ready', 'idle'].includes(normalised)) {
    return {
      label: 'Connected',
      className: 'border-primary/30 bg-primary/10 text-primary-ink',
      needsReconnect: false,
    };
  }
  if (['syncing', 'pending'].includes(normalised)) {
    return {
      label: 'Syncing',
      className: 'border-info/30 bg-info/10 text-info-ink',
      needsReconnect: false,
    };
  }
  if (
    ['needs_reauth', 'reauth_required', 'reconnect_required', 'reconnect', 'invalid_grant', 'expired'].includes(
      normalised
    )
  ) {
    return {
      label: 'Reconnect needed',
      className: 'border-warning/40 bg-warning/10 text-warning-ink',
      needsReconnect: true,
    };
  }
  if (['error', 'failed', 'sync_error'].includes(normalised)) {
    return {
      label: 'Needs attention',
      className: 'border-danger/30 bg-danger/10 text-danger-ink',
      needsReconnect: false,
    };
  }
  return {
    label: status.replaceAll('_', ' '),
    className: 'border-border bg-surface-2 text-muted',
    needsReconnect: false,
  };
}

function formatLastSync(value: string | null): string {
  if (!value) return 'Not synced yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Last sync time unavailable';
  return `Last synced ${new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)}`;
}

function parseDomains(value: string): string[] | null {
  const entries = value
    .split(/[\s,;]+/)
    .map((entry) => entry.trim().toLowerCase().replace(/^@/, '').replace(/^\*\./, ''))
    .filter(Boolean);
  const unique = [...new Set(entries)];
  const validDomain = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
  if (unique.length > 20 || unique.some((entry) => !validDomain.test(entry))) return null;
  return unique;
}

function AccountCard({
  account,
  onRefresh,
  onSyncQueued,
  onDisconnected,
}: {
  account: GmailAccount;
  onRefresh: () => void;
  onSyncQueued: () => void;
  onDisconnected: (id: string, revocationWarning: boolean) => void;
}) {
  const [primary, setPrimary] = useState(account.filter.primary);
  const [domains, setDomains] = useState(account.filter.college_domains.join('\n'));
  const [busy, setBusy] = useState<'save' | 'sync' | 'disconnect' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterError, setFilterError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const status = account.syncing
    ? { label: 'Syncing', className: 'border-info/30 bg-info/10 text-info-ink', needsReconnect: false }
    : statusPresentation(account.status);
  const primaryId = `gmail-primary-${account.id}`;
  const domainsId = `gmail-domains-${account.id}`;
  const domainHintId = `${domainsId}-hint`;
  const domainErrorId = `${domainsId}-error`;
  const isSyncing = account.syncing || ['syncing', 'pending'].includes(account.status.toLowerCase());

  const saveFilter = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const collegeDomains = parseDomains(domains);
    if (!collegeDomains) {
      setFilterError('Enter up to 20 domains such as college.edu.in, separated by commas or new lines.');
      setError(null);
      setNotice(null);
      return;
    }

    setBusy('save');
    setFilterError(null);
    setError(null);
    setNotice(null);
    try {
      await mutateAccount(account.id, 'PATCH', {
        filter: { primary, college_domains: collegeDomains },
      });
      setNotice('Gmail filters saved.');
      onRefresh();
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : 'Could not save Gmail filters.'
      );
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setBusy('sync');
    setError(null);
    setNotice(null);
    try {
      await mutateAccount(account.id, 'POST');
      onSyncQueued();
      setNotice('Sync requested. The status will update when Gmail finishes processing.');
      onRefresh();
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : 'Could not sync this Gmail account.'
      );
    } finally {
      setBusy(null);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    setError(null);
    try {
      const result = await mutateAccount(account.id, 'DELETE');
      onDisconnected(account.id, isRecord(result) && result.revoked === false);
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : 'Could not disconnect this Gmail account.'
      );
      setBusy(null);
      setConfirmDisconnect(false);
    }
  };

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-card md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
            <Mail size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="break-all font-semibold text-fg">{account.email}</h3>
            <p className="mt-1 text-xs text-muted">{formatLastSync(account.last_synced_at)}</p>
          </div>
        </div>
        <span
          className={`inline-flex min-h-7 items-center rounded-full border px-2.5 text-xs font-medium capitalize ${status.className}`}
        >
          {status.label}
        </span>
      </div>

      {account.last_error && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-xs leading-5 text-warning-ink">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{account.last_error}</span>
        </p>
      )}

      <form
        onSubmit={(event) => void saveFilter(event)}
        className="space-y-3 border-t border-border pt-4"
      >
        <h4 className="text-sm font-semibold text-fg">Mail to include</h4>
        <label
          htmlFor={primaryId}
          className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-fg-soft"
        >
          <input
            id={primaryId}
            type="checkbox"
            checked={primary}
            onChange={(event) => {
              setPrimary(event.target.checked);
              setFilterError(null);
            }}
            className="h-4 w-4 rounded border-border-strong bg-surface text-primary-ink focus:ring-primary/50"
          />
          Primary category mail
        </label>
        <div>
          <label htmlFor={domainsId} className="mb-1.5 block text-xs font-medium text-fg-soft">
            Additional college domains
          </label>
          <textarea
            id={domainsId}
            rows={2}
            value={domains}
            onChange={(event) => {
              setDomains(event.target.value);
              setFilterError(null);
            }}
            aria-describedby={`${domainHintId}${filterError ? ` ${domainErrorId}` : ''}`}
            aria-invalid={Boolean(filterError)}
            className={fieldClass}
            placeholder="engineering.example.edu.in"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <p id={domainHintId} className="mt-1 text-xs leading-5 text-muted">
            One per line or comma-separated. Standard .ac.in and .edu.in college mail is included
            automatically.
          </p>
          {filterError && (
            <p id={domainErrorId} role="alert" className="mt-1 text-xs text-danger-ink">
              {filterError}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy !== null}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === 'save' ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={15} aria-hidden="true" />
            )}
            Save filters
          </button>
          <button
            type="button"
            onClick={() => void syncNow()}
            disabled={busy !== null || status.needsReconnect || isSyncing}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-border-strong bg-surface px-3.5 text-sm font-medium text-fg-soft transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === 'sync' ? (
              <Loader2 size={15} className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={15} aria-hidden="true" />
            )}
            Sync now
          </button>
          {status.needsReconnect && (
            <a
              href={CONNECT_ENDPOINT}
              className="inline-flex min-h-10 items-center rounded-xl border border-warning/40 px-3.5 text-sm font-semibold text-warning-ink hover:bg-warning/10"
            >
              Reconnect
            </a>
          )}
          {!confirmDisconnect ? (
            <button
              type="button"
              onClick={() => setConfirmDisconnect(true)}
              disabled={busy !== null}
              aria-label={`Disconnect ${account.email}`}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium text-muted hover:bg-danger/10 hover:text-danger-ink disabled:opacity-50"
            >
              <Trash2 size={15} aria-hidden="true" /> Disconnect
            </button>
          ) : (
            <span
              className="flex flex-wrap items-center gap-2"
              role="group"
              aria-label={`Confirm disconnect ${account.email}`}
            >
              <span className="text-xs text-muted">Stop syncing this account?</span>
              <button
                type="button"
                onClick={() => void disconnect()}
                disabled={busy !== null}
                className="inline-flex min-h-10 items-center rounded-xl bg-danger px-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {busy === 'disconnect' ? 'Disconnecting…' : 'Confirm'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                disabled={busy !== null}
                className="inline-flex min-h-10 items-center rounded-xl border border-border px-3 text-sm text-fg-soft hover:bg-surface-2 disabled:opacity-50"
              >
                Cancel
              </button>
            </span>
          )}
        </div>
      </form>

      {(error || notice) && (
        <p
          role={error ? 'alert' : 'status'}
          aria-live={error ? 'assertive' : 'polite'}
          className={`text-xs leading-5 ${error ? 'text-danger-ink' : 'text-primary-ink'}`}
        >
          {error ?? notice}
        </p>
      )}
    </article>
  );
}

export default function GmailConnections({ missingConfiguration }: GmailConnectionsProps) {
  const configured = missingConfiguration.length === 0;
  const searchParams = useSearchParams();
  const result = searchParams.get('gmail');
  const [accounts, setAccounts] = useState<GmailAccount[] | null>(null);
  const [loading, setLoading] = useState(configured);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [disconnectWarning, setDisconnectWarning] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const connectionMessages: Record<string, string> = {
    connected: 'Gmail is connected. The first sync is starting in the background.',
    configure_oauth: 'Set the Google OAuth client and canonical app URL on the server before connecting Gmail.',
    configure_encryption: 'Set the integration encryption key on the server before connecting Gmail.',
    oauth_state_invalid: 'This Gmail connection expired or could not be verified. Please try again.',
    oauth_cancelled: 'Gmail connection was cancelled.',
    sign_in_again: 'Sign in to ASCEND again, then reconnect Gmail.',
    connection_failed: 'Gmail could not be connected. Check the server setup and try again.',
  };
  const connectionMessage = result
    ? connectionMessages[result] ?? 'Gmail connection could not be completed.'
    : null;

  useEffect(() => {
    if (!result) return;
    window.history.replaceState({}, '', window.location.pathname);
  }, [result]);

  useEffect(() => {
    if (!configured) return;

    const controller = new AbortController();
    void loadAccounts(controller.signal)
      .then(setAccounts)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : 'Could not load Gmail accounts.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [configured, reloadVersion]);

  useEffect(() => {
    if (!accounts?.some((account) => account.syncing)) return;
    const interval = window.setInterval(() => setReloadVersion((version) => version + 1), 3000);
    return () => window.clearInterval(interval);
  }, [accounts]);

  const retry = () => {
    setLoading(true);
    setLoadError(null);
    setReloadVersion((version) => version + 1);
  };

  return (
    <section aria-labelledby="gmail-heading" className="space-y-4">
      {connectionMessage && (
        <p role="status" className="rounded-xl border border-border bg-surface-2 p-3 text-sm leading-5 text-fg-soft">
          {connectionMessage}
        </p>
      )}
      {disconnectWarning && (
        <p role="alert" className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm leading-5 text-warning-ink">
          The ASCEND connection was removed, but Google did not confirm revocation. Remove ASCEND under your Google Account’s third-party connections.
        </p>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
            <Mail size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="gmail-heading" className="font-semibold text-fg">
              Gmail
            </h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
              Connect mailboxes to find college notices and deadlines. ASCEND requests read-only
              access; you can connect more than one account.
            </p>
          </div>
        </div>
        {configured ? (
          <a
            href={CONNECT_ENDPOINT}
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover"
          >
            <Mail size={16} aria-hidden="true" /> Connect Gmail
          </a>
        ) : (
          <button
            type="button"
            disabled
            aria-describedby="gmail-setup-help"
            className="inline-flex min-h-10 shrink-0 cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white opacity-50"
          >
            <Mail size={16} aria-hidden="true" /> Connect Gmail
          </button>
        )}
      </div>

      {!configured && (
        <div
          id="gmail-setup-help"
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm leading-6 text-warning-ink"
        >
          <CircleHelp size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Gmail is not ready in this environment. The server needs{' '}
            {missingConfiguration.map((name) => (
              <code key={name} className="mx-0.5 rounded bg-surface/70 px-1 py-0.5 text-xs">
                {name}
              </code>
            ))}{' '}
            configured before accounts can be connected. No mailbox data is being imported.
          </p>
        </div>
      )}

      {configured && loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger-ink"
        >
          <p>{loadError}</p>
          <button
            type="button"
            onClick={retry}
            disabled={loading}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-danger/30 px-3 font-medium hover:bg-danger/10 disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden="true" /> Try again
          </button>
        </div>
      )}

      {configured && loading && accounts === null && (
        <p
          className="flex min-h-20 items-center justify-center gap-2 text-sm text-muted"
          role="status"
          aria-live="polite"
        >
          <Loader2 size={17} className="animate-spin" aria-hidden="true" /> Loading connected
          accounts…
        </p>
      )}

      {configured && accounts?.length === 0 && !loadError && (
        <div className="rounded-xl border border-dashed border-border-strong bg-surface-2/60 px-4 py-6 text-center">
          <Mail size={22} className="mx-auto text-muted" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-fg">No Gmail accounts connected</p>
          <p className="mt-1 text-xs leading-5 text-muted">
            Your mail stays in Gmail until you connect an account.
          </p>
        </div>
      )}

      {configured && accounts && accounts.length > 0 && (
        <section aria-label="Connected Gmail accounts" className="space-y-3">
          {accounts.map((account) => (
            <AccountCard
              key={account.id}
              account={account}
              onRefresh={retry}
              onSyncQueued={() => setAccounts((current) => current?.map((item) =>
                item.id === account.id ? { ...item, syncing: true } : item,
              ) ?? null)}
              onDisconnected={(id, revocationWarning) => {
                setAccounts((current) => current?.filter((item) => item.id !== id) ?? []);
                setDisconnectWarning(revocationWarning);
              }}
            />
          ))}
        </section>
      )}

      {configured && loading && accounts !== null && (
        <p className="text-right text-xs text-muted" role="status" aria-live="polite">
          Refreshing account status…
        </p>
      )}
    </section>
  );
}
