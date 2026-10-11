import { randomUUID } from 'node:crypto';
import { after } from 'next/server';
import { load } from 'cheerio';
import { z } from 'zod';
import { autoPlan } from '@/lib/autoplan/run';
import { parseAutomation, isTrustedSender } from '@/lib/autoplan/settings';
import { createCircular } from '@/lib/circulars/server';
import { decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { GoogleApiError, gmailMessageBodyRequest, gmailRequest, googleOAuthConfig, refreshGoogleAccessToken } from './google';
import { isEligibleGmailMessage, type GmailAccountFilter, type GmailMessageMetadata } from './filter';
import { hasAlignedGoogleDmarc } from './authentication';
import { hasAcademicContext } from './triage-rules';
import { localGmailVerdict, triageGmailBatch, type GmailVerdict } from './triage';

type Admin = ReturnType<typeof createAdminClient>;

interface GmailAccountRow {
  id: string;
  user_id: string;
  email: string;
  encrypted_refresh_token: string;
  history_id: string | null;
  history_page_token: string | null;
  history_pending_ids: string[];
  filter: unknown;
  status: string;
  sync_lock_token: string | null;
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
}

interface GmailMessage {
  id: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPart;
}

interface GmailHistoryRecord {
  messagesAdded?: Array<{ message?: { id?: string } }>;
  messages?: Array<{ id?: string }>;
}

interface GmailHistoryResponse {
  history?: GmailHistoryRecord[];
  historyId?: string;
  nextPageToken?: string;
}

interface EmailMessageRow {
  id: string;
  account_id: string;
  user_id: string;
  gmail_message_id: string;
  thread_id: string | null;
  sender_email: string | null;
  sender_name: string | null;
  subject: string | null;
  received_at: string;
  label_ids: string[];
  is_unread: boolean;
  has_attachments: boolean;
  verdict: GmailVerdict;
  notice_id: string | null;
  triaged_at: string | null;
  last_error: string | null;
}

const MAX_FIRST_SYNC = 50;
const MAX_HISTORY_MESSAGES = 50;
const MAX_PENDING_HISTORY_IDS = 100_000;
const MAX_METADATA_CONCURRENCY = 8;
const MAX_ACTIONABLE_PER_RUN = 2;
const LEASE_MS = 6 * 60_000;
const INITIAL_WINDOW_MS = 14 * 24 * 60 * 60_000;
const ATTACHMENT_MAX_FILES = 8;
const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
const ACCEPTED_ATTACHMENTS = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
const CONFIG_ERROR = 'Gmail sync is not configured on this server.';
const RECONNECT_ERROR = 'Reconnect this Gmail account to resume syncing.';

const domainSchema = z.string().trim().toLowerCase()
  .transform((value) => value.replace(/^@/, '').replace(/^\*\./, ''))
  .pipe(z.string().max(253).regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/));

function parseFilter(raw: unknown): GmailAccountFilter {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const filter = raw as Record<string, unknown>;
  const domains = Array.isArray(filter.college_domains) ? filter.college_domains : [];
  return {
    includePrimary: filter.primary !== false && filter.include_primary !== false,
    collegeDomains: domains.slice(0, 20).flatMap((value) => {
      const parsed = domainSchema.safeParse(value);
      return parsed.success ? [parsed.data] : [];
    }),
  };
}

function collegeDomains(filter: GmailAccountFilter): string[] {
  return [...new Set(['ac.in', 'edu.in', ...(filter.collegeDomains ?? [])])].slice(0, 22);
}

function gmailSearchQuery(sinceSeconds: number, filter: GmailAccountFilter) {
  const included = [
    ...(filter.includePrimary === false ? [] : ['category:primary']),
    ...collegeDomains(filter).map((domain) => `from:(${domain})`),
  ];
  const source = included.length === 1 ? included[0] : `{${included.join(' ')}}`;
  return `after:${sinceSeconds} -category:promotions -category:social -in:spam -in:trash ${source}`;
}

function cleanHeaderValue(value: string | undefined, limit: number): string {
  return typeof value === 'string'
    ? value.slice(0, limit).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim()
    : '';
}

function decodeMimeHeader(value: string): string {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (whole, charset: string, encoding: string, content: string) => {
    try {
      const bytes = encoding.toLowerCase() === 'b'
        ? Buffer.from(content, 'base64')
        : Buffer.from(content.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'binary');
      return new TextDecoder(charset, { fatal: false }).decode(bytes);
    } catch {
      return whole;
    }
  });
}

function parseFrom(rawValue: string): { email: string | null; name: string | null } {
  const value = decodeMimeHeader(cleanHeaderValue(rawValue, 2048));
  const angle = value.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  const address = (angle?.[2] ?? value).trim().toLowerCase();
  if (!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(address) || address.length > 320) {
    return { email: null, name: null };
  }
  const name = angle?.[1]?.replace(/^"|"$/g, '').trim().slice(0, 320) || null;
  return { email: address, name };
}

function headerValue(headers: GmailHeader[] | undefined, name: string): string {
  const match = headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return cleanHeaderValue(match?.value, name.toLowerCase() === 'subject' ? 2000 : 2048);
}

function receivedAt(message: GmailMessage): string {
  const milliseconds = Number(message.internalDate);
  return Number.isFinite(milliseconds) && milliseconds > 0
    ? new Date(milliseconds).toISOString()
    : new Date().toISOString();
}

function flattenHistoryIds(history: GmailHistoryRecord[] | undefined): string[] {
  const ids = new Set<string>();
  for (const record of history ?? []) {
    for (const added of record.messagesAdded ?? []) {
      if (typeof added.message?.id === 'string' && added.message.id.length <= 255) ids.add(added.message.id);
    }
    // Some Gmail responses omit messagesAdded even when the history record
    // was requested with messageAdded; `messages` remains a safe fallback.
    for (const message of record.messages ?? []) {
      if (typeof message.id === 'string' && message.id.length <= 255) ids.add(message.id);
    }
  }
  return [...ids];
}

async function mapLimit<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

function readHeaderMetadata(message: GmailMessage): GmailMessageMetadata & {
  threadId: string | null;
  senderEmail: string | null;
  senderName: string | null;
  receivedAt: string;
  unread: boolean;
  hasAttachments: boolean;
} {
  const headers = message.payload?.headers;
  const from = headerValue(headers, 'From');
  const sender = parseFrom(from);
  const labels = Array.isArray(message.labelIds) ? message.labelIds.filter((id) => typeof id === 'string').slice(0, 100) : [];
  let hasAttachments = false;
  const inspect = (part?: GmailPart) => {
    if (!part) return;
    if (part.filename && part.body?.attachmentId) hasAttachments = true;
    part.parts?.forEach(inspect);
  };
  inspect(message.payload);
  return {
    id: message.id,
    threadId: typeof message.threadId === 'string' ? message.threadId.slice(0, 255) : null,
    from,
    senderEmail: sender.email,
    senderName: sender.name,
    subject: decodeMimeHeader(headerValue(headers, 'Subject')).slice(0, 2000),
    snippet: cleanHeaderValue(message.snippet, 5000),
    labelIds: labels,
    internalDate: message.internalDate ?? '',
    receivedAt: receivedAt(message),
    unread: labels.includes('UNREAD'),
    hasAttachments,
  };
}

function excludedMarker(accountId: string, userId: string, messageId: string): EmailMessageRow {
  return {
    id: randomUUID(),
    account_id: accountId,
    user_id: userId,
    gmail_message_id: messageId,
    thread_id: null,
    sender_email: null,
    sender_name: null,
    subject: null,
    received_at: new Date().toISOString(),
    label_ids: [],
    is_unread: false,
    has_attachments: false,
    verdict: 'not_actionable',
    notice_id: null,
    triaged_at: new Date().toISOString(),
    last_error: null,
  };
}

async function existingMessageIds(db: Admin, accountId: string, ids: string[]) {
  const existing = new Set<string>();
  for (let offset = 0; offset < ids.length; offset += 400) {
    const { data, error } = await db.from('email_messages')
      .select('gmail_message_id')
      .eq('account_id', accountId)
      .in('gmail_message_id', ids.slice(offset, offset + 400));
    if (error) throw new Error('Gmail message state could not be read.');
    for (const row of data ?? []) existing.add(row.gmail_message_id as string);
  }
  return existing;
}

async function fetchMetadata(accessToken: string, account: GmailAccountRow, userId: string, messageId: string, filter: GmailAccountFilter) {
  try {
    const message = await gmailRequest<GmailMessage>(accessToken, `/users/me/messages/${encodeURIComponent(messageId)}`, {
      format: 'metadata',
      metadataHeaders: ['From', 'Subject', 'Date'],
    }, 12_000);
    const metadata = readHeaderMetadata(message);
    const eligible = isEligibleGmailMessage(metadata, filter);
    return {
      gmail_message_id: messageId,
      account_id: account.id,
      user_id: userId,
      thread_id: metadata.threadId,
      sender_email: eligible ? metadata.senderEmail : null,
      sender_name: eligible ? metadata.senderName : null,
      subject: eligible ? metadata.subject : null,
      received_at: metadata.receivedAt,
      label_ids: metadata.labelIds,
      is_unread: metadata.unread,
      has_attachments: eligible && metadata.hasAttachments,
      verdict: eligible ? localGmailVerdict(metadata) : 'not_actionable',
      notice_id: null,
      triaged_at: eligible && localGmailVerdict(metadata) !== 'not_actionable' ? null : new Date().toISOString(),
      last_error: null,
      metadata,
      eligible,
    };
  } catch (error) {
    // A message deleted between list/history and metadata lookup is a completed
    // event, not a reason to retry the same history page forever.
    if (error instanceof GoogleApiError && error.status === 404) {
      return { ...excludedMarker(account.id, userId, messageId), metadata: null, eligible: false };
    }
    throw error;
  }
}

async function listInitialMessages(accessToken: string, filter: GmailAccountFilter, now: Date) {
  const seconds = Math.floor((now.getTime() - INITIAL_WINDOW_MS) / 1000);
  const query = gmailSearchQuery(seconds, filter);
  const response = await gmailRequest<{ messages?: Array<{ id?: string }>; nextPageToken?: string }>(
    accessToken,
    '/users/me/messages',
    { q: query, maxResults: String(MAX_FIRST_SYNC), includeSpamTrash: 'false' },
  );
  return (response.messages ?? []).flatMap((message) =>
    typeof message.id === 'string' && message.id.length <= 255 ? [message.id] : [],
  ).slice(0, MAX_FIRST_SYNC);
}

async function getHistoryPage(accessToken: string, account: GmailAccountRow): Promise<GmailHistoryResponse | { fullResync: true }> {
  try {
    return await gmailRequest<GmailHistoryResponse>(accessToken, '/users/me/history', {
      ...(account.history_page_token
        ? { pageToken: account.history_page_token }
        : { startHistoryId: account.history_id ?? '' }),
      maxResults: '500',
      historyTypes: ['messageAdded'],
    });
  } catch (error) {
    if (error instanceof GoogleApiError && error.status === 404) return { fullResync: true };
    throw error;
  }
}

async function triageMetadata(
  messages: Array<GmailMessageMetadata & { eligible: boolean }>,
  userId: string,
  filter: GmailAccountFilter,
) {
  const results = new Map<string, GmailVerdict | 'pending'>();
  const domains = collegeDomains(filter);
  const eligible = messages.filter((message) =>
    message.eligible && hasAcademicContext(message, domains) && localGmailVerdict(message) !== 'not_actionable',
  );
  for (const message of messages) {
    if (
      !message.eligible ||
      !hasAcademicContext(message, domains) ||
      localGmailVerdict(message) === 'not_actionable'
    ) {
      results.set(message.id, 'not_actionable');
    }
  }
  const batch = eligible.slice(0, 10);
  if (batch.length) {
    const verdicts = await triageGmailBatch(batch, userId);
    for (const [id, verdict] of verdicts) results.set(id, verdict);
  }
  eligible.slice(10).forEach((message) => results.set(message.id, 'pending'));
  return results;
}

async function loadPendingMetadata(db: Admin, accessToken: string, account: GmailAccountRow, filter: GmailAccountFilter) {
  const { data, error } = await db.from('email_messages')
    .select('id,gmail_message_id')
    .eq('account_id', account.id)
    .eq('user_id', account.user_id)
    .eq('verdict', 'pending')
    .order('received_at', { ascending: true })
    .limit(10);
  if (error) throw new Error('Pending Gmail messages could not be read.');
  const rows = (data ?? []) as { id: string; gmail_message_id: string }[];
  const fetched = await mapLimit(rows, MAX_METADATA_CONCURRENCY, (row) =>
    fetchMetadata(accessToken, account, account.user_id, row.gmail_message_id, filter).then((message) => ({ row, message })),
  );
  return fetched;
}

function base64UrlBytes(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(normalized, 'base64');
}

function gatherTextParts(part: GmailPart | undefined, output: { plain: string[]; html: string[]; attachments: GmailPart[] }) {
  if (!part) return;
  const type = part.mimeType?.toLowerCase().split(';')[0].trim();
  if (part.filename && part.body?.attachmentId && ACCEPTED_ATTACHMENTS.has(type ?? '')) {
    output.attachments.push(part);
  } else if (type === 'text/plain' && part.body?.data) {
    output.plain.push(base64UrlBytes(part.body.data).toString('utf8'));
  } else if (type === 'text/html' && part.body?.data) {
    output.html.push(base64UrlBytes(part.body.data).toString('utf8'));
  }
  part.parts?.forEach((child) => gatherTextParts(child, output));
}

function htmlToText(source: string): string {
  const $ = load(source.slice(0, 1_000_000));
  $('script,style,head,noscript,svg,iframe').remove();
  return ($('body').text() || $.root().text())
    .replace(/\u00a0/g, ' ')
    .replace(/[\t\r\f\v ]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim()
    .slice(0, 30_000);
}

function safePathSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120) || 'file';
}

async function downloadAttachments(
  db: Admin,
  accessToken: string,
  account: GmailAccountRow,
  messageId: string,
  parts: GmailPart[],
): Promise<string[]> {
  const paths: string[] = [];
  let totalBytes = 0;
  for (const part of parts.slice(0, ATTACHMENT_MAX_FILES)) {
    const attachmentId = part.body?.attachmentId;
    const type = part.mimeType?.toLowerCase().split(';')[0].trim() ?? '';
    if (!attachmentId || !ACCEPTED_ATTACHMENTS.has(type)) continue;
    try {
      const attachment = await gmailMessageBodyRequest(
        accessToken,
        `/users/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
        29_000_000,
      ) as { data?: unknown; size?: unknown };
      if (typeof attachment.data !== 'string' || attachment.data.length > 29_000_000) continue;
      const bytes = base64UrlBytes(attachment.data);
      totalBytes += bytes.byteLength;
      if (!bytes.length || totalBytes > ATTACHMENT_MAX_BYTES) break;
      const path = `${account.user_id}/gmail/${account.id}/${safePathSegment(messageId)}/${safePathSegment(attachmentId)}`;
      const { error } = await db.storage.from('circulars').upload(path, bytes, {
        contentType: type,
        upsert: true,
      });
      if (!error) paths.push(path);
    } catch {
      // A damaged or unsupported attachment must not prevent text triage.
    }
  }
  return paths;
}

async function readActionableMessage(
  db: Admin,
  account: GmailAccountRow,
  row: { id: string; gmail_message_id: string; sender_email: string | null; subject: string | null },
  accessToken: string,
) {
  const { data: claimed, error: claimError } = await db.from('email_messages')
    .update({ verdict: 'processing', processing_started_at: new Date().toISOString(), last_error: null })
    .eq('id', row.id)
    .eq('account_id', account.id)
    .eq('user_id', account.user_id)
    .eq('verdict', 'actionable')
    .is('notice_id', null)
    .select('id')
    .maybeSingle();
  if (claimError || !claimed) return false;

  try {
    const message = await gmailMessageBodyRequest(
      accessToken,
      `/users/me/messages/${encodeURIComponent(row.gmail_message_id)}?format=full`,
    ) as GmailMessage;
    const authenticatedSender = hasAlignedGoogleDmarc(message.payload?.headers, row.sender_email);
    const content = { plain: [] as string[], html: [] as string[], attachments: [] as GmailPart[] };
    gatherTextParts(message.payload, content);
    const bodyText = content.plain.join('\n\n').trim().slice(0, 30_000) || htmlToText(content.html.join('\n'));
    const noticeText = [
      row.sender_email ? `From: ${row.sender_email}` : null,
      row.subject ? `Subject: ${row.subject}` : null,
      bodyText || null,
    ].filter(Boolean).join('\n\n').slice(0, 30_000);
    const paths = await downloadAttachments(db, accessToken, account, row.gmail_message_id, content.attachments);
    if (!bodyText && !paths.length) {
      await db.from('email_messages').update({
        verdict: 'review',
        processing_started_at: null,
        last_error: 'No readable notice text or supported attachment was found.',
      }).eq('id', row.id);
      return false;
    }

    const circular = await createCircular(db, account.user_id, {
      paths,
      text: noticeText || null,
      source: 'gmail',
    });

    if (circular.status === 'ready') {
      const { data: profile } = await db.from('profiles').select('automation').eq('id', account.user_id).maybeSingle();
      const settings = parseAutomation(profile?.automation);
      await autoPlan(db, account.user_id, circular.id, {
        trusted: authenticatedSender && isTrustedSender(row.sender_email ?? '', settings),
        via: 'Gmail',
      });
    }

    const { error: linkError } = await db.from('email_messages').update({
      notice_id: circular.id,
      verdict: circular.status === 'failed' ? 'review' : 'actionable',
      processing_started_at: null,
      last_error: circular.error?.slice(0, 500) ?? null,
      triaged_at: new Date().toISOString(),
    }).eq('id', row.id).eq('account_id', account.id).eq('user_id', account.user_id);
    if (linkError) throw new Error('The Gmail notice link could not be saved.');
    return true;
  } catch (error) {
    // Keep the mail eligible for a later bounded retry without exposing its body.
    await db.from('email_messages').update({
      verdict: 'actionable',
      processing_started_at: null,
      last_error: 'Could not read this message. It will be retried during a later sync.',
    }).eq('id', row.id).eq('account_id', account.id).eq('user_id', account.user_id);
    if (error instanceof GoogleApiError && error.status === 404) {
      await db.from('email_messages').update({
        verdict: 'not_actionable',
        processing_started_at: null,
        last_error: null,
      }).eq('id', row.id);
    }
    return false;
  }
}

async function scheduleActionableProcessing(db: Admin, account: GmailAccountRow, accessToken: string, limit: number) {
  if (limit <= 0) return;
  const staleClaim = await db.from('email_messages')
    .update({ verdict: 'actionable', processing_started_at: null })
    .eq('account_id', account.id)
    .eq('user_id', account.user_id)
    .eq('verdict', 'processing')
    .is('notice_id', null)
    .lt('processing_started_at', new Date(Date.now() - 15 * 60_000).toISOString());
  if (staleClaim.error) return;

  const { data, error } = await db.from('email_messages')
    .select('id,gmail_message_id,sender_email,subject')
    .eq('account_id', account.id)
    .eq('user_id', account.user_id)
    .eq('verdict', 'actionable')
    .is('notice_id', null)
    .order('received_at', { ascending: true })
    .limit(limit);
  if (error || !data?.length) return;

  type ActionableRow = { id: string; gmail_message_id: string; sender_email: string | null; sender_name: string | null; subject: string | null };
  const rows = data as ActionableRow[];
  const domains = collegeDomains(parseFilter(account.filter));
  const allowed = rows.filter((row) => hasAcademicContext({
    id: row.gmail_message_id,
    from: row.sender_email ? `${row.sender_name ?? ''} <${row.sender_email}>` : '',
    subject: row.subject ?? '',
    snippet: '',
    labelIds: [],
    internalDate: '',
  }, domains));
  const allowedIds = new Set(allowed.map((row) => row.id));
  const blockedIds = rows.filter((row) => !allowedIds.has(row.id)).map((row) => row.id);
  if (blockedIds.length) {
    const { error: blockError } = await db.from('email_messages')
      .update({ verdict: 'not_actionable', processing_started_at: null, last_error: null })
      .eq('account_id', account.id)
      .eq('user_id', account.user_id)
      .eq('verdict', 'actionable')
      .in('id', blockedIds);
    if (blockError) return;
  }

  after(async () => {
    for (const row of allowed.slice(0, limit)) {
      await readActionableMessage(db, account, row, accessToken);
    }
  });
}

async function sendReconnectNotification(db: Admin, userId: string, email: string) {
  try {
    const recipient = (await loadRecipientMap(db, [userId])).get(userId);
    if (!recipient) return;
    await dispatchNotification(db, {
      recipient,
      type: 'integration_issue',
      title: 'Reconnect Gmail',
      body: `ASCEND can no longer sync ${email}. Reconnect it in Connections.`,
      url: '/connections',
      data: { integration: 'google' },
    });
  } catch {
    // Reconnect status remains visible in Connections if notifications are down.
  }
}

export interface GmailSyncResult {
  ok: boolean;
  skipped?: 'not_found' | 'not_active' | 'already_syncing' | 'not_configured';
  scanned?: number;
  actionable?: number;
  queued_for_read?: number;
  error?: string;
}

/** Sync one mailbox using a lease so manual sync and the frequent cron cannot overlap. */
export async function syncGmailAccount(
  db: Admin,
  userId: string,
  accountId: string,
  options: { reason?: 'initial' | 'manual' | 'cron'; processLimit?: number; now?: Date } = {},
): Promise<GmailSyncResult> {
  const now = options.now ?? new Date();
  const { data: accountRow, error: accountError } = await db.from('email_accounts')
    .select('id,user_id,email,encrypted_refresh_token,history_id,history_page_token,history_pending_ids,filter,status,sync_lock_token')
    .eq('id', accountId)
    .eq('user_id', userId)
    .maybeSingle();
  if (accountError || !accountRow) return { ok: false, skipped: 'not_found' };
  const account = accountRow as GmailAccountRow;
  if (account.status !== 'active') return { ok: false, skipped: 'not_active' };

  const config = googleOAuthConfig();
  if (!config) return { ok: false, skipped: 'not_configured', error: CONFIG_ERROR };

  const lockToken = randomUUID();
  const lockUntil = new Date(now.getTime() + LEASE_MS).toISOString();
  const { data: claimed, error: lockError } = await db.from('email_accounts')
    .update({ sync_lock_token: lockToken, sync_lock_until: lockUntil, last_sync_attempt_at: now.toISOString() })
    .eq('id', accountId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${now.toISOString()}`)
    .select('id')
    .maybeSingle();
  if (lockError || !claimed) return { ok: false, skipped: 'already_syncing' };

  let syncSucceeded = false;
  let finalError: string | null = null;
  let reauthNeeded = false;
  try {
    let refreshToken: string;
    try {
      refreshToken = decryptIntegrationSecret(account.encrypted_refresh_token);
    } catch {
      reauthNeeded = true;
      finalError = RECONNECT_ERROR;
      return { ok: false, error: RECONNECT_ERROR };
    }

    let tokens;
    try {
      tokens = await refreshGoogleAccessToken(config, refreshToken);
    } catch (error) {
      if (error instanceof GoogleApiError && error.reason === 'invalid_grant') {
        reauthNeeded = true;
        finalError = RECONNECT_ERROR;
        return { ok: false, error: RECONNECT_ERROR };
      }
      finalError = 'Google could not be reached. Try syncing again later.';
      return { ok: false, error: finalError };
    }

    const accessToken = tokens.access_token;
    const profile = await gmailRequest<{ emailAddress?: string; historyId?: string }>(accessToken, '/users/me/profile');
    if (!profile.historyId) throw new Error('Google did not return mailbox history.');

    const filter = parseFilter(account.filter);
    let ids: string[] = [];
    let nextHistoryId = account.history_id;
    let nextHistoryPageToken = account.history_page_token;
    let nextHistoryPendingIds = Array.isArray(account.history_pending_ids) ? [...account.history_pending_ids] : [];
    let shouldUpdateHistory = false;

    if (!account.history_id || options.reason === 'initial') {
      ids = await listInitialMessages(accessToken, filter, now);
      // Start at the profile cursor captured before the bounded lookback. New
      // mail arriving during the scan is picked up by the next history pass.
      nextHistoryId = profile.historyId;
      nextHistoryPageToken = null;
      nextHistoryPendingIds = [];
      shouldUpdateHistory = true;
    } else {
      if (nextHistoryPendingIds.length) {
        ids = nextHistoryPendingIds.slice(0, MAX_HISTORY_MESSAGES);
        nextHistoryPendingIds = nextHistoryPendingIds.slice(MAX_HISTORY_MESSAGES);
        shouldUpdateHistory = true;
      } else {
        const page = await getHistoryPage(accessToken, account);
        if ('fullResync' in page) {
          ids = await listInitialMessages(accessToken, filter, now);
          nextHistoryId = profile.historyId;
          nextHistoryPageToken = null;
          nextHistoryPendingIds = [];
          shouldUpdateHistory = true;
        } else {
          const allIds = flattenHistoryIds(page.history);
          const have = await existingMessageIds(db, accountId, allIds);
          const missing = allIds.filter((id) => !have.has(id));
          if (missing.length > MAX_PENDING_HISTORY_IDS) {
            throw new Error('This Gmail history page exceeds the safe processing limit.');
          }
          ids = missing.slice(0, MAX_HISTORY_MESSAGES);
          nextHistoryPendingIds = missing.slice(MAX_HISTORY_MESSAGES);
          if (nextHistoryPendingIds.length === 0) {
            if (page.nextPageToken) {
              nextHistoryPageToken = page.nextPageToken;
            } else {
              nextHistoryId = page.historyId ?? profile.historyId;
              nextHistoryPageToken = null;
            }
          }
          shouldUpdateHistory = true;
        }
      }
    }

    ids = [...new Set(ids)].slice(0, account.history_id && options.reason !== 'initial' ? MAX_HISTORY_MESSAGES : MAX_FIRST_SYNC);
    const existing = await existingMessageIds(db, accountId, ids);
    const newIds = ids.filter((id) => !existing.has(id));
    const fetched = await mapLimit(newIds, MAX_METADATA_CONCURRENCY, (id) => fetchMetadata(accessToken, account, userId, id, filter));
    const pendingFetched = await loadPendingMetadata(db, accessToken, account, filter);
    const structured = [
      ...pendingFetched.flatMap(({ message }) => message.metadata ? [{ ...message.metadata, eligible: message.eligible }] : []),
      ...fetched.flatMap((item) => item.metadata ? [{ ...item.metadata, eligible: item.eligible }] : []),
    ];
    const verdicts = await triageMetadata(structured, userId, filter);
    const discoveredAt = new Date().toISOString();
    for (const { row, message } of pendingFetched) {
      if (!message.metadata) {
        await db.from('email_messages').update({ verdict: 'not_actionable', triaged_at: discoveredAt, last_error: null }).eq('id', row.id);
        continue;
      }
      const verdict = verdicts.get(message.metadata.id) ?? 'pending';
      if (verdict !== 'pending') {
        await db.from('email_messages').update({
          verdict,
          triaged_at: discoveredAt,
          last_error: null,
        }).eq('id', row.id).eq('verdict', 'pending');
      }
    }
    const rows = fetched.map((item) => {
      const verdict = item.metadata ? verdicts.get(item.metadata.id) ?? item.verdict : 'not_actionable';
      return {
        account_id: accountId,
        user_id: userId,
        gmail_message_id: item.gmail_message_id,
        thread_id: item.thread_id,
        sender_email: item.sender_email,
        sender_name: item.sender_name,
        subject: item.subject,
        received_at: item.received_at,
        label_ids: item.label_ids,
        is_unread: item.is_unread,
        has_attachments: item.has_attachments,
        verdict,
        notice_id: null,
        triaged_at: verdict === 'pending' ? null : discoveredAt,
        last_error: null,
      };
    });
    if (rows.length) {
      const { error } = await db.from('email_messages').upsert(rows, {
        onConflict: 'account_id,gmail_message_id',
        ignoreDuplicates: true,
      });
      if (error) throw new Error('Gmail message metadata could not be saved.');
    }

    const update: Record<string, unknown> = {
      last_sync_at: new Date().toISOString(),
      last_error: null,
    };
    if (shouldUpdateHistory) {
      update.history_id = nextHistoryId;
      update.history_page_token = nextHistoryPageToken;
      update.history_pending_ids = nextHistoryPendingIds;
    }
    const { error: updateError } = await db.from('email_accounts')
      .update(update)
      .eq('id', accountId)
      .eq('user_id', userId)
      .eq('sync_lock_token', lockToken);
    if (updateError) throw new Error('Gmail sync state could not be saved.');

    syncSucceeded = true;
    const processLimit = options.processLimit ?? MAX_ACTIONABLE_PER_RUN;
    await scheduleActionableProcessing(db, account, accessToken, Math.min(MAX_ACTIONABLE_PER_RUN, Math.max(0, processLimit)));
    return {
      ok: true,
      scanned: rows.length,
      actionable: rows.filter((row) => row.verdict === 'actionable').length,
      queued_for_read: Math.min(MAX_ACTIONABLE_PER_RUN, Math.max(0, processLimit)),
    };
  } catch (error) {
    finalError = error instanceof GoogleApiError && error.status === 401
      ? RECONNECT_ERROR
      : 'Gmail sync failed. Try again later.';
    if (error instanceof GoogleApiError && error.status === 401) reauthNeeded = true;
    console.warn('[gmail] sync request failed:', error instanceof GoogleApiError ? error.status : 'unexpected error');
    return { ok: false, error: finalError };
  } finally {
    const values: Record<string, unknown> = {
      sync_lock_token: null,
      sync_lock_until: null,
    };
    if (finalError) values.last_error = finalError;
    if (syncSucceeded) values.last_sync_at = new Date().toISOString();
    if (reauthNeeded) values.status = 'needs_reauth';
    await db.from('email_accounts')
      .update(values)
      .eq('id', accountId)
      .eq('user_id', userId)
      .eq('sync_lock_token', lockToken);
    if (reauthNeeded && finalError === RECONNECT_ERROR) {
      await sendReconnectNotification(db, userId, account.email);
    }
  }
}

/** Runs a small oldest-first slice; the next frequent tick continues where it left off. */
export async function syncDueGmailAccounts(db: Admin, options: { limit?: number; now?: Date } = {}) {
  const now = options.now ?? new Date();
  const deadline = now.getTime() + 210_000;
  const { data, error } = await db.from('email_accounts')
    .select('id,user_id')
    .eq('status', 'active')
    .or(`sync_lock_until.is.null,sync_lock_until.lt.${now.toISOString()}`)
    .order('last_sync_attempt_at', { ascending: true, nullsFirst: true })
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(Math.min(4, Math.max(1, options.limit ?? 4)));
  if (error) throw new Error('Gmail accounts could not be selected for sync.');

  const selected = (data ?? []).slice(0, 4);
  if (Date.now() >= deadline) return { accounts: 0, synced: 0, skipped: 0 };
  const results = await Promise.all(selected.map((account) => syncGmailAccount(db, account.user_id as string, account.id as string, {
      reason: 'cron',
      processLimit: 1,
      now,
  })));
  return {
    accounts: results.length,
    synced: results.filter((result) => result.ok).length,
    skipped: results.filter((result) => !result.ok).length,
  };
}
