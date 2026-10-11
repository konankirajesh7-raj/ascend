import 'server-only';

import { createHash } from 'node:crypto';
import { WhatsAppAPI } from 'whatsapp-api-js';
import { Text } from 'whatsapp-api-js/messages';
import type {
  ServerMarkAsReadResponse,
  ServerMediaRetrieveResponse,
  ServerMessageResponse,
} from 'whatsapp-api-js/types';
import { decideWhatsAppReply } from './policy';
import type { WhatsAppPolicyDecision, WhatsAppPolicyInput } from './types';

const GRAPH_HOST = 'graph.facebook.com';
const MEDIA_HOSTS = new Set(['lookaside.fbsbx.com']);
export const DEFAULT_WHATSAPP_MEDIA_LIMIT_BYTES = 20_000_000;
const ABSOLUTE_WHATSAPP_MEDIA_LIMIT_BYTES = 100_000_000;

export class WhatsAppGraphError extends Error {
  readonly status?: number;
  readonly code?: number;

  constructor(
    message: string,
    status?: number,
    code?: number,
  ) {
    super(message);
    this.name = 'WhatsAppGraphError';
    this.status = status;
    this.code = code;
  }
}

export function validateWhatsAppGraphApiVersion(value: string | undefined): string {
  const version = value?.trim();
  if (!version || !/^v\d{2}\.\d$/.test(version)) {
    throw new Error('WHATSAPP_GRAPH_API_VERSION must be set to a version like v24.0.');
  }
  return version;
}

function safeAuthenticatedFetch(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? new URL(input.url) : new URL(input.toString());
    if (
      url.protocol !== 'https:' ||
      (url.hostname !== GRAPH_HOST && !MEDIA_HOSTS.has(url.hostname))
    ) {
      throw new WhatsAppGraphError('WhatsApp returned an untrusted API URL.');
    }
    // The library attaches the access token to fetchMedia URLs. Refuse redirects
    // so it cannot forward a bearer token to a different host.
    return fetcher(input, { ...init, redirect: 'error' });
  };
}

/** A client is created per request so one user's bearer token is never shared with another. */
export function createWhatsAppCloudClient(
  accessToken: string,
  options: { graphApiVersion?: string; fetcher?: typeof fetch } = {},
): WhatsAppAPI {
  const token = accessToken.trim();
  if (!token) throw new Error('A WhatsApp business access token is required.');
  const version = validateWhatsAppGraphApiVersion(
    options.graphApiVersion ?? process.env.WHATSAPP_GRAPH_API_VERSION,
  );
  const fetcher = options.fetcher ?? fetch;
  return new WhatsAppAPI({
    token,
    v: version,
    // This client is for outbound API calls only; webhook signature validation
    // belongs to the webhook adapter, which must use the app secret.
    secure: false,
    ponyfill: { fetch: safeAuthenticatedFetch(fetcher) },
  });
}

function graphError(response: { error: { code: number; message: string } }, status?: number) {
  // Never include Meta's raw error body: it can contain untrusted provider text.
  return new WhatsAppGraphError('WhatsApp Cloud API rejected the request.', status, response.error.code);
}

function hasGraphError(value: { error?: unknown }): value is { error: { code: number; message: string } } {
  const error = value.error;
  return Boolean(error && typeof error === 'object' && 'code' in error && 'message' in error);
}

function assertOneToOneRecipient(recipient: string): string {
  const digits = recipient.replace(/^\+/, '');
  if (!/^[1-9]\d{6,14}$/.test(digits) || recipient.includes('@')) {
    throw new WhatsAppGraphError('WhatsApp sends are limited to individual phone-number recipients.');
  }
  return digits;
}

export type WhatsAppTextSendResult =
  | { kind: 'sent'; messageId: string }
  | { kind: 'not_sent'; decision: WhatsAppPolicyDecision };

export async function sendWhatsAppText(
  input: {
    accessToken: string;
    phoneNumberId: string;
    recipient: string;
    text: string;
    policy: WhatsAppPolicyInput;
  },
  options: { graphApiVersion?: string; fetcher?: typeof fetch } = {},
): Promise<WhatsAppTextSendResult> {
  const body = input.text.trim();
  const recipient = assertOneToOneRecipient(input.recipient);
  if (!/^\d{5,30}$/.test(input.phoneNumberId)) {
    throw new WhatsAppGraphError('WhatsApp phone number ID is invalid.');
  }
  if (!body || body.length > 4096) throw new Error('WhatsApp text must contain 1–4096 characters.');

  const decision = decideWhatsAppReply({
    ...input.policy,
    recipient,
    isOneToOne: input.policy.isOneToOne && recipient === assertOneToOneRecipient(input.recipient),
    candidate: { ...input.policy.candidate, reply: body },
  });
  if (decision.action !== 'send') return { kind: 'not_sent', decision };

  const api = createWhatsAppCloudClient(input.accessToken, options);
  let result: ServerMessageResponse;
  try {
    // The SDK's current recipient-object overload requires BSUID despite `phone`
    // being optional; use its supported phone-number string overload instead.
    result = await api.sendMessage(input.phoneNumberId, recipient, new Text(body, false));
  } catch {
    throw new WhatsAppGraphError('WhatsApp Cloud API could not complete the send request.');
  }
  if (hasGraphError(result)) throw graphError(result);

  const messageId = result.messages?.[0]?.id;
  if (typeof messageId !== 'string' || !messageId.startsWith('wamid.')) {
    throw new WhatsAppGraphError('WhatsApp Cloud API returned an invalid message receipt.');
  }
  return { kind: 'sent', messageId };
}

export async function markWhatsAppMessageRead(
  input: {
    accessToken: string;
    phoneNumberId: string;
    messageId: string;
    showTypingIndicator?: boolean;
  },
  options: { graphApiVersion?: string; fetcher?: typeof fetch } = {},
): Promise<ServerMarkAsReadResponse> {
  if (!/^\d{5,30}$/.test(input.phoneNumberId) || !/^wamid\.[A-Za-z0-9._-]+$/.test(input.messageId)) {
    throw new WhatsAppGraphError('WhatsApp read-receipt identifiers are invalid.');
  }
  const api = createWhatsAppCloudClient(input.accessToken, options);
  const result = await api.markAsRead(
    input.phoneNumberId,
    input.messageId,
    input.showTypingIndicator ? 'text' : undefined,
  );
  if (hasGraphError(result)) throw graphError(result);
  return result;
}

async function readBoundedBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new WhatsAppGraphError('WhatsApp media exceeds the configured download limit.');
  }

  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new WhatsAppGraphError('WhatsApp media exceeds the configured download limit.');
    return bytes;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new WhatsAppGraphError('WhatsApp media exceeds the configured download limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

function isMediaError(value: ServerMediaRetrieveResponse): value is Extract<ServerMediaRetrieveResponse, { error: unknown }> {
  return 'error' in value;
}

export interface DownloadedWhatsAppMedia {
  bytes: Uint8Array;
  mimeType: string;
  sha256: string;
  size: number;
}

/** Downloads only Meta's signed media URL, with a bounded stream and integrity check. */
export async function downloadWhatsAppMedia(
  input: {
    accessToken: string;
    phoneNumberId: string;
    mediaId: string;
    maxBytes?: number;
  },
  options: { graphApiVersion?: string; fetcher?: typeof fetch } = {},
): Promise<DownloadedWhatsAppMedia> {
  if (!/^\d{5,30}$/.test(input.phoneNumberId) || !/^[A-Za-z0-9._-]{1,200}$/.test(input.mediaId)) {
    throw new WhatsAppGraphError('WhatsApp media identifiers are invalid.');
  }
  const maxBytes = input.maxBytes ?? DEFAULT_WHATSAPP_MEDIA_LIMIT_BYTES;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > ABSOLUTE_WHATSAPP_MEDIA_LIMIT_BYTES) {
    throw new RangeError(`WhatsApp media limit must be between 1 and ${ABSOLUTE_WHATSAPP_MEDIA_LIMIT_BYTES} bytes.`);
  }

  const api = createWhatsAppCloudClient(input.accessToken, options);
  let metadata: ServerMediaRetrieveResponse;
  try {
    metadata = await api.retrieveMedia(input.mediaId, input.phoneNumberId);
  } catch {
    throw new WhatsAppGraphError('WhatsApp media metadata could not be retrieved.');
  }
  if (isMediaError(metadata)) throw graphError(metadata);

  const url = new URL(metadata.url);
  if (url.protocol !== 'https:' || !MEDIA_HOSTS.has(url.hostname)) {
    throw new WhatsAppGraphError('WhatsApp returned an untrusted media URL.');
  }
  const advertisedSize = Number(metadata.file_size);
  if (!Number.isSafeInteger(advertisedSize) || advertisedSize < 0 || advertisedSize > maxBytes) {
    throw new WhatsAppGraphError('WhatsApp media exceeds the configured download limit.');
  }

  let response: Response;
  try {
    response = await api.fetchMedia(url.toString());
  } catch {
    throw new WhatsAppGraphError('WhatsApp media could not be downloaded.');
  }
  if (!response.ok) throw new WhatsAppGraphError('WhatsApp media download failed.', response.status);
  const bytes = await readBoundedBytes(response, maxBytes);
  const digest = createHash('sha256').update(bytes).digest();
  const hex = digest.toString('hex');
  const base64 = digest.toString('base64');
  if (metadata.sha256.toLowerCase() !== hex && metadata.sha256 !== base64) {
    throw new WhatsAppGraphError('WhatsApp media integrity verification failed.');
  }

  return { bytes, mimeType: metadata.mime_type, sha256: hex, size: bytes.byteLength };
}

export function isWhatsAppGraphErrorResponse(
  response: ServerMessageResponse | ServerMarkAsReadResponse,
): response is Extract<ServerMessageResponse | ServerMarkAsReadResponse, { error: unknown }> {
  return hasGraphError(response);
}
