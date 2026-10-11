'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, ChevronLeft, MessageCircle, Paperclip, Search, Send, ShieldAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useUser } from '@/lib/hooks/useUser';

type WhatsAppNumber = {
  id: string;
  display_phone_number: string;
  status: string;
  api_messages_sent_month: number;
  api_messages_month_start: string;
};

type WhatsAppMessage = {
  id?: string;
  wamid: string;
  direction: 'inbound' | 'outbound';
  origin: string;
  message_type: string;
  body: string | null;
  status: string;
  status_error_code?: string | null;
  status_error?: string | null;
  occurred_at: string;
  ai_model?: string | null;
  ai_confidence?: number | null;
  ai_intent?: string | null;
  needs_approval: boolean;
  mediaUrl?: string | null;
};

type Conversation = {
  id: string;
  waNumberId: string;
  displayNumber: string;
  waId: string;
  name: string | null;
  autoReply: boolean;
  mode: 'ai' | 'human' | 'paused';
  humanUntil: string | null;
  language: 'en' | 'te' | 'hi' | null;
  optedOut: boolean;
  lastInboundAt: string | null;
  trustedForNotices: boolean;
  updatedAt: string;
  latestMessage: WhatsAppMessage | null;
  needsApproval: boolean;
  unread: boolean;
};

type ConversationDetails = {
  contact: Conversation;
  number: WhatsAppNumber & {
    default_mode: string;
    persona: Record<string, unknown>;
    share_free_busy: boolean;
    share_class_task_names: boolean;
    human_takeover_minutes: number;
    assistant_signature: string;
  };
  messages: WhatsAppMessage[];
};

type InboxResponse = { numbers: WhatsAppNumber[]; conversations: Conversation[]; error?: string };
type ApiError = { error?: string };

const FILTERS = [
  ['all', 'All'],
  ['approval', 'Needs approval'],
  ['ai', 'AI'],
  ['human', 'Human'],
  ['paused', 'Paused'],
  ['unread', 'Unread'],
] as const;

function dateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }).format(date);
}

function isInsideReplyWindow(lastInboundAt: string | null) {
  if (!lastInboundAt) return false;
  const lastInbound = Date.parse(lastInboundAt);
  return Number.isFinite(lastInbound) && lastInbound <= Date.now() && Date.now() - lastInbound < 24 * 60 * 60_000;
}

function statusIcon(status: string) {
  if (status === 'read' || status === 'delivered') return <CheckCheck size={14} aria-label={status} className={status === 'read' ? 'text-info-ink' : 'text-muted'} />;
  if (status === 'sent') return <Check size={14} aria-label="Sent" className="text-muted" />;
  return <span className="text-[10px] text-muted">{status}</span>;
}

function modeLabel(mode: Conversation['mode']) {
  return mode === 'ai' ? 'AI' : mode === 'human' ? 'Human' : 'Paused';
}

export default function WhatsAppDashboard() {
  const { user, isLoading: authLoading } = useUser();
  const supabase = useMemo(() => createClient(), []);
  const [numbers, setNumbers] = useState<WhatsAppNumber[]>([]);
  const [inboxOwnerId, setInboxOwnerId] = useState<string | null>(null);
  const [selectedNumberId, setSelectedNumberId] = useState('');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedContactId, setSelectedContactId] = useState('');
  const [detailsState, setDetailsState] = useState<{ ownerId: string; data: ConversationDetails } | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [seenAtByContact, setSeenAtByContact] = useState<Record<string, string>>({});
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [composer, setComposer] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [error, setError] = useState('');
  const manualRequestRef = useRef<{ text: string; requestId: string } | null>(null);
  const [notice, setNotice] = useState('');

  const visibleNumbers = inboxOwnerId === user?.id ? numbers : [];
  const visibleConversations = inboxOwnerId === user?.id
    ? conversations.filter((contact) => !selectedNumberId || contact.waNumberId === selectedNumberId)
    : [];
  const details = detailsState && detailsState.ownerId === user?.id && detailsState.data.contact.id === selectedContactId
    ? detailsState.data
    : null;
  const effectiveLoadingInbox = Boolean(user && (loadingInbox || inboxOwnerId !== user.id));
  const selectedNumber = visibleNumbers.find((number) => number.id === selectedNumberId) ?? null;
  const freeCount = selectedNumber && selectedNumber.api_messages_month_start.slice(0, 7) === new Date().toISOString().slice(0, 7)
    ? selectedNumber.api_messages_sent_month
    : 0;

  const refreshInbox = useCallback(async () => {
    if (!user) return;
    const params = new URLSearchParams({ filter, q: search });
    const activeNumberId = inboxOwnerId === user.id ? selectedNumberId : '';
    if (activeNumberId) params.set('numberId', activeNumberId);
    try {
      const response = await fetch(`/api/whatsapp/inbox?${params}`, { cache: 'no-store' });
      const payload = (await response.json()) as InboxResponse;
      if (!response.ok) throw new Error(payload.error ?? 'Could not load WhatsApp conversations.');
      setNumbers(payload.numbers);
      setConversations(payload.conversations);
      setInboxOwnerId(user.id);
      if (!payload.numbers.some((number) => number.id === selectedNumberId)) {
        setSelectedNumberId(payload.numbers[0]?.id ?? '');
      }
      setError('');
    } catch (cause) {
      setNumbers([]);
      setConversations([]);
      setInboxOwnerId(user.id);
      setError(cause instanceof Error ? cause.message : 'Could not load WhatsApp conversations.');
    } finally {
      setLoadingInbox(false);
    }
  }, [filter, inboxOwnerId, search, selectedNumberId, user]);

  const refreshConversation = useCallback(async (contactId: string) => {
    if (!user || !contactId) return;
    try {
      const response = await fetch(`/api/whatsapp/conversations/${contactId}`, { cache: 'no-store' });
      const payload = (await response.json()) as ConversationDetails & ApiError;
      if (!response.ok) throw new Error(payload.error ?? 'Could not load this conversation.');
      setDetailsState({ ownerId: user.id, data: payload });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load this conversation.');
    }
  }, [user]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) return;
    const timer = window.setTimeout(() => void refreshInbox(), 0);
    return () => window.clearTimeout(timer);
  }, [authLoading, refreshInbox, user]);

  useEffect(() => {
    if (!selectedContactId || !user) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void refreshConversation(selectedContactId).finally(() => {
        if (active) setLoadingConversation(false);
      });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [refreshConversation, selectedContactId, user]);

  useEffect(() => {
    if (!user) return;
    const refreshVisibleData = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshInbox();
      if (selectedContactId) void refreshConversation(selectedContactId);
    };
    const timer = window.setInterval(refreshVisibleData, 15_000);
    const channel = supabase
      .channel(`whatsapp-dashboard-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'wa_messages',
        filter: `user_id=eq.${user.id}`,
      }, refreshVisibleData)
      .subscribe();
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [refreshConversation, refreshInbox, selectedContactId, supabase, user]);

  const selectContact = (contact: Conversation) => {
    setSelectedContactId(contact.id);
    setDetailsState(null);
    setLoadingConversation(true);
    setSeenAtByContact((previous) => ({
      ...previous,
      [contact.id]: contact.lastInboundAt ?? new Date().toISOString(),
    }));
    setError('');
    setNotice('');
  };

  const updateContact = async (updates: { mode?: Conversation['mode']; auto_reply?: boolean; language?: Conversation['language']; trusted_for_notices?: boolean }) => {
    if (!selectedContactId) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/whatsapp/conversations/${selectedContactId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      const payload = (await response.json()) as { contact?: Conversation } & ApiError;
      if (!response.ok) throw new Error(payload.error ?? 'Could not update contact settings.');
      await Promise.all([refreshInbox(), refreshConversation(selectedContactId)]);
      setNotice('Contact settings saved.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update contact settings.');
    } finally {
      setBusy(false);
    }
  };

  const sendAction = async (body: { action: 'send' | 'approve' | 'edit' | 'discard'; messageId?: string; text?: string }) => {
    if (!selectedContactId) return;
    // Sending the same text again (a retry after a timeout) reuses its request
    // id, so the server can tell a retry from a second message.
    const previous = manualRequestRef.current;
    const requestId = body.action === 'send'
      ? previous && previous.text === body.text
        ? previous.requestId
        : crypto.randomUUID()
      : null;
    if (requestId && body.text) manualRequestRef.current = { text: body.text, requestId };
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/whatsapp/conversations/${selectedContactId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestId ? { ...body, requestId } : body),
      });
      const payload = (await response.json()) as { sent?: boolean; discarded?: boolean; saved?: boolean } & ApiError;
      if (!response.ok) throw new Error(payload.error ?? 'Could not process this reply.');
      setNotice(payload.discarded
        ? 'Draft discarded.'
        : payload.saved === false
          ? 'Reply sent. Human mode is on; the history may take a moment to update.'
          : 'Reply sent. Human mode is on for this contact.');
      if (body.action === 'send') {
        setComposer('');
        manualRequestRef.current = null;
      }
      if (body.messageId) setDraftEdits((previous) => {
        const next = { ...previous };
        delete next[body.messageId!];
        return next;
      });
      await Promise.all([refreshInbox(), refreshConversation(selectedContactId)]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not process this reply.');
    } finally {
      setBusy(false);
    }
  };

  const openContact = (contact: Conversation) => {
    setSelectedNumberId(contact.waNumberId);
    selectContact(contact);
  };

  if (authLoading) return <div className="p-6 text-sm text-muted">Loading Messages…</div>;
  if (!user) return <div className="p-6 text-sm text-muted">Sign in to view WhatsApp messages.</div>;

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-ink">WhatsApp</p>
          <h1 className="mt-1 text-2xl font-bold text-fg">Messages</h1>
          <p className="mt-1 text-sm text-muted">Your private 1:1 conversations. Groups are never shown or replyable.</p>
        </div>
        {selectedNumber && (
          <div className="min-w-48 rounded-xl border border-border bg-surface p-3">
            <div className="flex justify-between gap-3 text-xs text-muted">
              <span>Free monthly messages</span><span>{freeCount} / 1,000</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-3" role="meter" aria-label="Monthly WhatsApp messages" aria-valuemin={0} aria-valuemax={1000} aria-valuenow={Math.min(freeCount, 1000)}>
              <div className={`h-full rounded-full ${freeCount >= 900 ? 'bg-warning' : 'bg-success'}`} style={{ width: `${Math.min(100, freeCount / 10)}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-muted">AI drafts after 900; API replies stop at 1,000.</p>
          </div>
        )}
      </header>

      {error && <div role="alert" className="rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger-ink">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-success/30 bg-success/5 px-4 py-3 text-sm text-success-ink">{notice}</div>}

      {visibleNumbers.length === 0 && !effectiveLoadingInbox ? (
        <div className="rounded-2xl border border-border bg-surface p-8 text-center">
          <MessageCircle size={28} className="mx-auto text-muted" aria-hidden="true" />
          <h2 className="mt-3 font-semibold text-fg">No connected WhatsApp number</h2>
          <p className="mt-1 text-sm text-muted">Connect a number from Connections to see its private 1:1 messages here.</p>
        </div>
      ) : (
        <div className="grid min-h-[68vh] overflow-hidden rounded-2xl border border-border bg-surface md:grid-cols-[19rem_minmax(0,1fr)]">
          <aside className={`min-w-0 border-border md:border-r ${selectedContactId ? 'hidden md:block' : ''}`} aria-label="Conversations">
            <div className="space-y-3 border-b border-border p-3">
              <label className="sr-only" htmlFor="whatsapp-number">WhatsApp number</label>
              <select id="whatsapp-number" value={selectedNumberId} onChange={(event) => { setSelectedNumberId(event.target.value); setSelectedContactId(''); setDetailsState(null); }} className="min-h-10 w-full rounded-lg border border-border bg-bg px-3 text-sm text-fg">
                {visibleNumbers.map((number) => <option key={number.id} value={number.id}>{number.display_phone_number}</option>)}
              </select>
              <form className="relative" onSubmit={(event) => { event.preventDefault(); setSearch(searchInput.trim().slice(0, 100)); }}>
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search name, number or message" aria-label="Search conversations" className="min-h-10 w-full rounded-lg border border-border bg-bg py-2 pl-9 pr-3 text-sm text-fg placeholder:text-muted" />
              </form>
              <div className="flex gap-1 overflow-x-auto pb-1" aria-label="Filter conversations">
                {FILTERS.map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key} className={`min-h-8 shrink-0 rounded-full px-3 text-xs ${filter === key ? 'bg-primary/15 font-semibold text-primary-ink' : 'bg-surface-2 text-muted hover:text-fg'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div className="max-h-[58vh] overflow-y-auto md:max-h-[calc(68vh-8.5rem)]">
              {effectiveLoadingInbox && visibleConversations.length === 0 ? <p className="p-5 text-sm text-muted">Loading conversations…</p> : null}
              {!effectiveLoadingInbox && visibleConversations.length === 0 ? <p className="p-5 text-sm text-muted">No conversations match this view.</p> : null}
              {visibleConversations.map((contact) => {
                const seenAt = seenAtByContact[contact.id];
                const unread = contact.unread && (!seenAt || Date.parse(contact.lastInboundAt ?? '') > Date.parse(seenAt));
                const preview = contact.latestMessage?.body || (contact.latestMessage ? `Sent ${contact.latestMessage.message_type}` : 'No messages yet');
                return (
                  <button key={contact.id} type="button" onClick={() => openContact(contact)} aria-current={selectedContactId === contact.id ? 'true' : undefined} className={`block w-full border-b border-border p-3 text-left transition-colors hover:bg-surface-2 ${selectedContactId === contact.id ? 'bg-primary/5' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <span className={`truncate text-sm ${unread ? 'font-bold text-fg' : 'font-semibold text-fg-soft'}`}>{contact.name || `+${contact.waId.replace(/^\+/, '')}`}</span>
                      <span className="shrink-0 text-[10px] text-muted">{contact.latestMessage ? dateLabel(contact.latestMessage.occurred_at) : ''}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                      {contact.needsApproval && <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-warning-ink">Approval</span>}
                      <p className="min-w-0 flex-1 truncate text-xs text-muted">{preview}</p>
                      <span className="shrink-0 text-[10px] text-muted">{modeLabel(contact.mode)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className={`flex min-w-0 flex-col ${selectedContactId ? '' : 'hidden md:flex'}`} aria-label="Message conversation">
            {!selectedContactId ? (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-muted">
                <MessageCircle size={30} aria-hidden="true" />
                <p className="mt-3 text-sm">Choose a conversation to see messages.</p>
              </div>
            ) : loadingConversation && !details ? (
              <div className="p-6 text-sm text-muted">Loading conversation…</div>
            ) : details ? (
              <>
                <div className="flex flex-wrap items-center gap-3 border-b border-border p-3 sm:p-4">
                  <button type="button" onClick={() => { setSelectedContactId(''); setLoadingConversation(false); }} className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg text-muted hover:bg-surface-2 md:hidden" aria-label="Back to conversations"><ChevronLeft size={20} /></button>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold text-fg">{details.contact.name || `+${details.contact.waId.replace(/^\+/, '')}`}</h2>
                    <p className="text-xs text-muted">{details.number.display_phone_number} · +{details.contact.waId.replace(/^\+/, '')}</p>
                  </div>
                  <label className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-2.5 text-xs text-fg-soft">
                    <input type="checkbox" checked={details.contact.autoReply} disabled={busy || details.contact.optedOut} onChange={(event) => void updateContact({ auto_reply: event.target.checked })} className="accent-primary" />
                    Auto-reply
                  </label>
                  <label className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-2.5 text-xs text-fg-soft" title="This setting is only for notice auto-planning; it does not enable replies.">
                    <input type="checkbox" checked={details.contact.trustedForNotices} disabled={busy} onChange={(event) => void updateContact({ trusted_for_notices: event.target.checked })} className="accent-primary" />
                    Trust for auto-planning
                  </label>
                  <label className="sr-only" htmlFor="contact-mode">Reply mode</label>
                  <select id="contact-mode" value={details.contact.mode} disabled={busy} onChange={(event) => void updateContact({ mode: event.target.value as Conversation['mode'] })} className="min-h-10 rounded-lg border border-border bg-bg px-2.5 text-xs text-fg">
                    <option value="ai">AI mode</option><option value="human">Human · 2 hours</option><option value="paused">Paused</option>
                  </select>
                  {details.contact.mode === 'human' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void updateContact({ mode: 'ai' })}
                      className="min-h-10 rounded-lg border border-primary/30 px-3 text-xs font-semibold text-primary-ink hover:bg-primary/10 disabled:opacity-50"
                    >
                      Give back to AI
                    </button>
                  )}
                  <label className="sr-only" htmlFor="contact-language">Reply language</label>
                  <select id="contact-language" value={details.contact.language ?? ''} disabled={busy} onChange={(event) => void updateContact({ language: (event.target.value || null) as Conversation['language'] })} className="min-h-10 rounded-lg border border-border bg-bg px-2.5 text-xs text-fg">
                    <option value="">Auto language</option><option value="en">English</option><option value="te">తెలుగు</option><option value="hi">हिन्दी</option>
                  </select>
                </div>

                {details.contact.optedOut && <div className="flex items-center gap-2 border-b border-warning/30 bg-warning/5 px-4 py-2 text-xs text-warning-ink"><ShieldAlert size={15} /> This contact opted out. Auto-replies and API replies are disabled.</div>}
                <div className="flex-1 space-y-3 overflow-y-auto bg-bg/50 p-3 sm:p-5" aria-live="polite">
                  {details.messages.map((message) => (
                    <div key={message.wamid} className={`flex ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:max-w-[75%] ${message.direction === 'outbound' ? 'rounded-br-md bg-primary/10 text-fg' : 'rounded-bl-md border border-border bg-surface text-fg'}`}>
                        {message.body && <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>}
                        {message.mediaUrl && <a href={message.mediaUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-2 rounded-lg border border-border bg-surface/70 px-3 py-2 text-xs font-medium text-primary-ink"><Paperclip size={14} /> Open {message.message_type}</a>}
                        {!message.body && !message.mediaUrl && <p className="text-sm text-muted">{message.message_type} message</p>}
                        <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1.5 text-[10px] text-muted">
                          {message.origin === 'your_phone' && <span>From your phone</span>}
                          {message.origin === 'ascend_ai' && <span className="rounded bg-info/10 px-1.5 py-0.5 text-info-ink">ASCEND AI</span>}
                          {message.ai_confidence != null && <span>{Math.round(message.ai_confidence * 100)}% confidence{message.ai_intent ? ` · ${message.ai_intent}` : ''}</span>}
                          <time dateTime={message.occurred_at}>{dateLabel(message.occurred_at)}</time>
                          {message.direction === 'outbound' && statusIcon(message.status)}
                          {message.status === 'failed' && message.status_error_code && <span className="text-danger-ink">{message.status_error_code}{message.status_error ? ` · ${message.status_error}` : ''}</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                  {details.messages.length === 0 && <p className="py-10 text-center text-sm text-muted">No messages in this conversation yet.</p>}
                </div>

                <div className="space-y-3 border-t border-border p-3 sm:p-4">
                  {details.messages.filter((message) => message.needs_approval).map((draft) => (
                    <div key={draft.wamid} className="rounded-xl border border-warning/30 bg-warning/5 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-warning-ink">Draft needs your approval{draft.ai_confidence != null ? ` · ${Math.round(draft.ai_confidence * 100)}% confidence` : ''}</p>
                        <button type="button" disabled={busy} onClick={() => void sendAction({ action: 'discard', messageId: draft.id })} className="min-h-8 rounded-lg px-2 text-xs text-muted hover:bg-surface-2">Discard</button>
                      </div>
                      <textarea aria-label="Edit suggested reply" value={draftEdits[draft.wamid] ?? draft.body ?? ''} onChange={(event) => setDraftEdits((previous) => ({ ...previous, [draft.wamid]: event.target.value.slice(0, 4096) }))} rows={2} className="w-full resize-y rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg" />
                      <div className="mt-2 flex justify-end gap-2">
                        <button type="button" disabled={busy || !(draftEdits[draft.wamid] ?? draft.body ?? '').trim()} onClick={() => void sendAction({ action: 'edit', messageId: draft.id, text: draftEdits[draft.wamid] ?? draft.body ?? '' })} className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium text-fg-soft hover:bg-surface-2">Edit &amp; send</button>
                        <button type="button" disabled={busy} onClick={() => void sendAction({ action: 'approve', messageId: draft.id })} className="min-h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-primary/90">Approve</button>
                      </div>
                    </div>
                  ))}
                  {isInsideReplyWindow(details.contact.lastInboundAt) && freeCount < 1000 ? (
                    <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); if (!busy && composer.trim()) void sendAction({ action: 'send', text: composer }); }}>
                      <label htmlFor="whatsapp-reply" className="sr-only">Write a reply</label>
                      <textarea id="whatsapp-reply" value={composer} onChange={(event) => setComposer(event.target.value.slice(0, 4096))} placeholder="Write a reply…" rows={2} disabled={busy} className="min-h-11 min-w-0 flex-1 resize-y rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-fg placeholder:text-muted" />
                      <button type="submit" disabled={busy || !composer.trim()} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"><Send size={16} /><span className="hidden sm:inline">Send</span></button>
                    </form>
                  ) : (
                    <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">{freeCount >= 1000 ? 'Free API message allowance used. Reply from your WhatsApp app.' : 'The 24-hour reply window has closed. Reply from your WhatsApp app.'}</p>
                  )}
                </div>
              </>
            ) : <div className="p-6 text-sm text-muted">Conversation unavailable.</div>}
          </main>
        </div>
      )}
    </section>
  );
}
