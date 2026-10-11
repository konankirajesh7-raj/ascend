import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const VERSION = 'v1';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

type KeyEntry = { kid: string; key: Buffer };

function invalidKeyring(): Error {
  return new Error(
    'INTEGRATIONS_KEY must be a comma-separated keyring of kid=BASE64URL_32_BYTE_KEY entries',
  );
}

function hasObviousWeakPattern(key: Buffer): boolean {
  if (new Set(key).size < 16) return true;

  for (let period = 1; period <= key.length / 2; period += 1) {
    if (key.length % period !== 0) continue;
    if (key.every((byte, index) => byte === key[index % period])) return true;
  }

  return false;
}

function readKeyring(): KeyEntry[] {
  const configured = process.env.INTEGRATIONS_KEY;
  if (!configured) throw invalidKeyring();

  const rawEntries = configured.split(',');
  if (rawEntries.some((entry) => !entry.trim())) throw invalidKeyring();

  const seenKids = new Set<string>();
  const keyring = rawEntries.map((rawEntry): KeyEntry => {
    const entry = rawEntry.trim();
    const separator = entry.indexOf('=');
    if (separator < 1 || separator !== entry.lastIndexOf('=')) throw invalidKeyring();

    const kid = entry.slice(0, separator);
    const encodedKey = entry.slice(separator + 1);
    if (!KEY_ID_PATTERN.test(kid) || !/^[A-Za-z0-9_-]{43}$/.test(encodedKey)) {
      throw invalidKeyring();
    }

    const key = Buffer.from(encodedKey, 'base64url');
    if (
      key.length !== KEY_BYTES ||
      key.toString('base64url') !== encodedKey ||
      hasObviousWeakPattern(key) ||
      seenKids.has(kid)
    ) {
      throw invalidKeyring();
    }

    seenKids.add(kid);
    return { kid, key };
  });

  return keyring;
}

/** A non-secret readiness check for server-rendered setup screens. */
export function hasValidIntegrationKeyring(): boolean {
  try {
    readKeyring();
    return true;
  } catch {
    return false;
  }
}

function associatedData(version: string, kid: string, iv: Buffer): Buffer {
  return Buffer.from(
    `ascend-integration-secret|${version}|${kid}|${iv.toString('base64url')}`,
    'utf8',
  );
}

function decodeCanonicalBase64Url(value: string): Buffer {
  if (value && !BASE64URL_PATTERN.test(value)) throw new Error('Malformed integration secret envelope');
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.toString('base64url') !== value) throw new Error('Malformed integration secret envelope');
  return decoded;
}

/** Encrypt a third-party integration secret using the active server-side key. */
export function encryptIntegrationSecret(plaintext: string): string {
  if (typeof plaintext !== 'string') throw new TypeError('Integration secret must be a string');

  const { kid, key } = readKeyring()[0];
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(associatedData(VERSION, kid, iv));

  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    kid,
    iv.toString('base64url'),
    ciphertext.toString('base64url'),
    tag.toString('base64url'),
  ].join('.');
}

/** Decrypt an integration secret with any key retained in the server keyring. */
export function decryptIntegrationSecret(envelope: string): string {
  if (typeof envelope !== 'string') throw new TypeError('Integration secret envelope must be a string');

  const keyring = readKeyring();
  const parts = envelope.split('.');
  if (parts.length !== 5 || parts[0] !== VERSION || !KEY_ID_PATTERN.test(parts[1])) {
    throw new Error('Malformed or unsupported integration secret envelope');
  }

  const [version, kid, encodedIv, encodedCiphertext, encodedTag] = parts;
  const iv = decodeCanonicalBase64Url(encodedIv);
  const ciphertext = decodeCanonicalBase64Url(encodedCiphertext);
  const tag = decodeCanonicalBase64Url(encodedTag);
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Malformed integration secret envelope');
  }

  const entry = keyring.find((candidate) => candidate.kid === kid);
  if (!entry) throw new Error(`Unknown integration secret key id: ${kid}`);

  try {
    const decipher = createDecipheriv('aes-256-gcm', entry.key, iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(associatedData(version, kid, iv));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('Integration secret authentication failed');
  }
}
