'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import Link from 'next/link';
import { ArrowRight, CircleHelp, Inbox, Loader2, MessageCircle, RefreshCw, Trash2 } from 'lucide-react';

interface PublicConfig {
  appId: string;
  configId: string;
  graphApiVersion: string;
}

interface Account {
  id: string;
  display_phone_number: string;
  status: string;
}

interface SetupStatus {
  configured: boolean;
  missingConfiguration: string[];
  publicConfig: PublicConfig | null;
}

interface EmbeddedSignupSession {
  waba_id?: string;
  phone_number_id?: string;
}

interface FacebookLoginResponse {
  authResponse?: { code?: string };
  status?: string;
}

interface FacebookSdk {
  init(options: { appId: string; cookie: boolean; xfbml: boolean; version: string }): void;
  login(
    callback: (response: FacebookLoginResponse) => void,
    options: {
      config_id: string;
      response_type: 'code';
      override_default_response_type: true;
      extras: { featureType: 'whatsapp_business_app_onboarding'; setup: Record<string, never> };
    },
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
  }
}

const SDK_URL = 'https://connect.facebook.net/en_US/sdk.js';
const REQUEST_TIMEOUT_MS = 90_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function responseJson(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json().catch(() => null);
  return isRecord(value) ? value : {};
}

export default function WhatsAppConnections() {
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingRef = useRef<{
    state: string;
    code: string | null;
    session: EmbeddedSignupSession | null;
    submitting: boolean;
    timer: number;
    cleanup: () => void;
  } | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const setupResponse = await fetch('/api/integrations/whatsapp/config', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      });
      const setupPayload = await responseJson(setupResponse);
      if (!setupResponse.ok) throw new Error('Sign in again to manage WhatsApp connections.');
      setSetup(setupPayload as unknown as SetupStatus);

      const accountsResponse = await fetch('/api/integrations/whatsapp/accounts', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal,
      });
      const accountsPayload = await responseJson(accountsResponse);
      if (!accountsResponse.ok) throw new Error('WhatsApp connection storage is not ready yet.');
      setAccounts(Array.isArray(accountsPayload.accounts) ? accountsPayload.accounts as Account[] : []);
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(loadError instanceof Error ? loadError.message : 'Could not load WhatsApp connections.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => void load(controller.signal));
    return () => {
      controller.abort();
      pendingRef.current?.cleanup();
    };
  }, [load]);

  const initializeSdk = useCallback(() => {
    const config = setup?.publicConfig;
    if (!config || !window.FB) return;
    window.FB.init({
      appId: config.appId,
      cookie: true,
      xfbml: false,
      version: config.graphApiVersion,
    });
    setSdkReady(true);
  }, [setup]);

  const connect = async () => {
    if (!setup?.configured || !setup.publicConfig || !sdkReady || !window.FB || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const stateResponse = await fetch('/api/integrations/whatsapp/state', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const statePayload = await responseJson(stateResponse);
      if (!stateResponse.ok || typeof statePayload.state !== 'string') {
        throw new Error('WhatsApp is not ready to connect. Check the server configuration and try again.');
      }

      const pending = {
        state: statePayload.state,
        code: null as string | null,
        session: null as EmbeddedSignupSession | null,
        submitting: false,
        timer: 0,
        cleanup: () => undefined,
      };
      pendingRef.current?.cleanup();
      const finishWithError = (message: string) => {
        pending.cleanup();
        if (pendingRef.current === pending) pendingRef.current = null;
        setBusy(false);
        setError(message);
      };
      let onMessage: (event: MessageEvent) => void = () => undefined;
      const tryComplete = async () => {
        if (!pending.code || !pending.session || pending.submitting) return;
        const wabaId = pending.session.waba_id;
        const phoneNumberId = pending.session.phone_number_id;
        if (!wabaId || !phoneNumberId) {
          finishWithError('Meta did not return a WhatsApp account and number. Please try again.');
          return;
        }

        pending.submitting = true;
        window.clearTimeout(pending.timer);
        window.removeEventListener('message', onMessage);
        try {
          const connectResponse = await fetch('/api/integrations/whatsapp/connect', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              code: pending.code,
              state: pending.state,
              wabaId,
              phoneNumberId,
            }),
          });
          const connectPayload = await responseJson(connectResponse);
          if (!connectResponse.ok) {
            throw new Error(typeof connectPayload.error === 'string'
              ? connectPayload.error
              : 'WhatsApp could not be connected. Please try again.');
          }
          pending.cleanup();
          if (pendingRef.current === pending) pendingRef.current = null;
          setBusy(false);
          setNotice('WhatsApp is connected. The number remains linked to the WhatsApp Business app.');
          await load();
        } catch (connectError) {
          finishWithError(connectError instanceof Error ? connectError.message : 'WhatsApp could not be connected.');
        }
      };
      onMessage = (event: MessageEvent) => {
        if (event.origin !== 'https://www.facebook.com') return;
        let data: unknown = event.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data) as unknown; } catch { return; }
        }
        if (!isRecord(data) || data.type !== 'WA_EMBEDDED_SIGNUP' || !isRecord(data.data)) return;

        if (data.event === 'CANCEL') {
          finishWithError('WhatsApp connection was cancelled.');
          return;
        }
        if (data.event === 'ERROR') {
          finishWithError('Meta could not finish WhatsApp setup. Check your Meta configuration and try again.');
          return;
        }
        if (data.event === 'FINISH') {
          const info = data.data;
          pending.session = {
            waba_id: typeof info.waba_id === 'string' ? info.waba_id : undefined,
            phone_number_id: typeof info.phone_number_id === 'string' ? info.phone_number_id : undefined,
          };
          void tryComplete();
        }
      };
      pending.cleanup = () => {
        window.clearTimeout(pending.timer);
        window.removeEventListener('message', onMessage);
      };
      pendingRef.current = pending;
      window.addEventListener('message', onMessage);
      pending.timer = window.setTimeout(() => {
        finishWithError('WhatsApp setup timed out. Please start the connection again.');
      }, REQUEST_TIMEOUT_MS);

      window.FB.login((response) => {
        const code = response.authResponse?.code;
        if (typeof code === 'string' && code.length > 0 && code.length <= 4096) {
          pending.code = code;
          void tryComplete();
        } else if (response.status === 'unknown') {
          finishWithError('WhatsApp connection was cancelled.');
        }
      }, {
        config_id: setup.publicConfig.configId,
        response_type: 'code',
        override_default_response_type: true,
        extras: {
          featureType: 'whatsapp_business_app_onboarding',
          setup: {},
        },
      });
    } catch (connectError) {
      setBusy(false);
      setError(connectError instanceof Error ? connectError.message : 'Could not start WhatsApp setup.');
    }
  };

  const disconnect = async (accountId: string) => {
    setDisconnecting(accountId);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/integrations/whatsapp/accounts/${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      const payload = await responseJson(response);
      if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'Could not disconnect WhatsApp.');
      setAccounts((current) => current?.filter((account) => account.id !== accountId) ?? []);
      setConfirmDisconnect(null);
      setNotice(payload.unsubscribed === false
        ? 'ASCEND removed the saved connection. Meta could not confirm unsubscribe; review your Meta Business settings.'
        : 'WhatsApp was disconnected from ASCEND. Turn off the ASCEND link in WhatsApp Business app settings if you no longer want coexistence.');
    } catch (disconnectError) {
      setError(disconnectError instanceof Error ? disconnectError.message : 'Could not disconnect WhatsApp.');
    } finally {
      setDisconnecting(null);
    }
  };

  const configured = Boolean(setup?.configured && setup.publicConfig);

  return (
    <section aria-labelledby="whatsapp-heading" className="space-y-5">
      {configured && (
        <Script
          id="facebook-javascript-sdk"
          src={SDK_URL}
          strategy="afterInteractive"
          onReady={initializeSdk}
          onError={() => setError('Meta’s signup script could not load. Check the page security policy and try again.')}
        />
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-surface-3 text-muted">
            <MessageCircle size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="whatsapp-heading" className="font-semibold text-fg">WhatsApp</h2>
            <p className="mt-1 max-w-xl text-sm leading-6 text-muted">
              Connect the WhatsApp Business app number through Meta’s official signup. Your number stays in the Business app; ASCEND only receives the access Meta grants.
            </p>
          </div>
        </div>
        <span className={`inline-flex min-h-8 items-center rounded-full border px-3 text-xs font-medium ${accounts?.length ? 'border-success/30 bg-success/10 text-success-ink' : 'border-border text-muted'}`}>
          {accounts?.length ? `${accounts.length} connected` : 'Not connected'}
        </span>
      </div>

      {!setup && loading && (
        <p role="status" className="flex min-h-12 items-center gap-2 text-sm text-muted">
          <Loader2 size={16} className="animate-spin" aria-hidden="true" /> Checking WhatsApp setup…
        </p>
      )}

      {setup && !configured && (
        <div role="status" className="flex items-start gap-2.5 rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm leading-6 text-warning-ink">
          <CircleHelp size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            WhatsApp is not enabled in this environment. Set these server variables to use Meta signup:{' '}
            {setup.missingConfiguration.map((name, index) => (
              <span key={name}>
                {index > 0 ? ', ' : ''}<code className="rounded bg-surface/70 px-1 py-0.5 text-xs">{name}</code>
              </span>
            ))}. No connection will be attempted until all required values are valid.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void connect()}
          disabled={!configured || !sdkReady || busy || loading}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <MessageCircle size={16} aria-hidden="true" />}
          {busy ? 'Connecting…' : 'Connect my WhatsApp'}
        </button>
        <Link
          href="/whatsapp"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-4 text-sm font-medium text-fg-soft transition-colors hover:bg-surface-2"
        >
          <Inbox size={16} aria-hidden="true" /> Open Messages <ArrowRight size={15} aria-hidden="true" />
        </Link>
        {error && (
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || busy}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-medium text-fg-soft hover:bg-surface-2 disabled:opacity-50"
          >
            <RefreshCw size={14} aria-hidden="true" /> Refresh
          </button>
        )}
      </div>

      {accounts?.length ? (
        <div className="space-y-3" aria-label="Connected WhatsApp numbers">
          {accounts.map((account) => (
            <article key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
              <div className="min-w-0">
                <h3 className="font-semibold text-fg">{account.display_phone_number}</h3>
                <p className="mt-1 text-xs capitalize text-muted">{account.status}</p>
              </div>
              {confirmDisconnect === account.id ? (
                <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Confirm disconnect ${account.display_phone_number}`}>
                  <span className="text-xs text-muted">Remove this number from ASCEND?</span>
                  <button
                    type="button"
                    onClick={() => void disconnect(account.id)}
                    disabled={disconnecting !== null}
                    className="inline-flex min-h-9 items-center rounded-lg bg-danger px-3 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {disconnecting === account.id ? 'Disconnecting…' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(null)}
                    disabled={disconnecting !== null}
                    className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 text-sm text-fg-soft disabled:opacity-50"
                  >Cancel</button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(account.id)}
                  aria-label={`Disconnect ${account.display_phone_number}`}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted hover:bg-danger/10 hover:text-danger-ink"
                >
                  <Trash2 size={15} aria-hidden="true" /> Disconnect
                </button>
              )}
            </article>
          ))}
        </div>
      ) : null}

      {(error || notice) && (
        <p role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'} className={`text-sm leading-6 ${error ? 'text-danger-ink' : 'text-primary-ink'}`}>
          {error ?? notice}
        </p>
      )}

      {configured && !sdkReady && !error && (
        <p role="status" className="text-xs text-muted">Loading Meta’s secure signup…</p>
      )}
    </section>
  );
}
