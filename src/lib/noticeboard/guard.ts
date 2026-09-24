import { isIP } from 'node:net';
import { lookup } from 'node:dns/promises';

/**
 * Fetching a URL a student typed, from our server, is the classic SSRF hole:
 * "http://169.254.169.254/" or a name that resolves to 10.0.0.5 would make us
 * read our own cloud's internals. So: HTTPS only, default port, no
 * credentials, every DNS answer must be a public address, redirects are
 * followed by hand with the same checks at each hop, and bodies are capped.
 */

export class BlockedUrlError extends Error {}

const USER_AGENT = 'ASCEND-NoticeBot/1.0 (+https://ascend-one-topaz.vercel.app; reads public college notice boards for students)';

function ipv4Private(address: string) {
  const [a, b] = address.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    a >= 224 // multicast and reserved
  );
}

/** True for any address a public web page cannot live at. */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return ipv4Private(address);
  if (version === 6) {
    const lower = address.toLowerCase();
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return ipv4Private(mapped[1]);
    return (
      lower === '::' ||
      lower === '::1' ||
      /^f[cd]/.test(lower) || // unique local fc00::/7
      /^fe[89ab]/.test(lower) || // link-local fe80::/10
      /^ff/.test(lower) || // multicast
      lower.startsWith('64:ff9b:') || // NAT64 can reach IPv4 internals
      lower.startsWith('2001:db8') // documentation
    );
  }
  return true;
}

/** Throws unless the URL is a plain public HTTPS address. */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError('That is not a valid web address.');
  }
  if (url.protocol !== 'https:') throw new BlockedUrlError('Only https:// addresses can be watched.');
  if (url.username || url.password) throw new BlockedUrlError('Addresses with a login in them cannot be watched.');
  if (url.port && url.port !== '443') throw new BlockedUrlError('Only the standard https port can be used.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new BlockedUrlError('That address is not a public website.');
  } else {
    if (!host.includes('.') || /\.(local|internal|localhost|lan|home|corp)$/i.test(host) || host === 'localhost') {
      throw new BlockedUrlError('That address is not a public website.');
    }
    let answers: { address: string }[];
    try {
      answers = await lookup(host, { all: true, verbatim: true });
    } catch {
      throw new BlockedUrlError('That website could not be found.');
    }
    if (!answers.length || answers.some((answer) => isPrivateAddress(answer.address))) {
      throw new BlockedUrlError('That address is not a public website.');
    }
  }
  return url;
}

/** Reads at most `maxBytes` of a response body; more is an error, not a truncation. */
async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new BlockedUrlError('That page is too large.');
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new BlockedUrlError('That page is too large.');
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

export interface Fetched {
  url: URL;
  status: number;
  contentType: string;
  body: Uint8Array;
}

/** GET a public URL, re-checking every redirect hop. */
export async function safeFetch(raw: string | URL, options: { maxBytes: number; timeoutMs?: number; accept?: string }): Promise<Fetched> {
  let url = await assertPublicUrl(raw);
  const deadline = AbortSignal.timeout(options.timeoutMs ?? 12_000);
  for (let hop = 0; hop < 4; hop += 1) {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: deadline,
      headers: { 'User-Agent': USER_AGENT, Accept: options.accept ?? 'text/html,application/pdf;q=0.9,*/*;q=0.5' },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new BlockedUrlError('The site redirected nowhere.');
      url = await assertPublicUrl(new URL(location, url));
      continue;
    }
    return {
      url,
      status: response.status,
      contentType: (response.headers.get('content-type') ?? '').toLowerCase(),
      body: await readCapped(response, options.maxBytes),
    };
  }
  throw new BlockedUrlError('The site redirected too many times.');
}

/* -------------------------------------------------------------------------- */
/* robots.txt                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * The Disallow rules that apply to us: our own group if the file names us,
 * otherwise the "*" group. Allow lines win when longer, as Google reads them.
 */
export function robotsRules(text: string): { allow: string[]; disallow: string[] } {
  const groups: { agents: string[]; allow: string[]; disallow: string[] }[] = [];
  let current: (typeof groups)[number] | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, '').trim();
    const match = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!match) continue;
    const key = match[1].toLowerCase();
    const value = match[2].trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === 'disallow' && value) current.disallow.push(value);
    if (key === 'allow' && value) current.allow.push(value);
  }
  const ours = groups.find((group) => group.agents.some((agent) => agent !== '*' && 'ascend-noticebot'.includes(agent)));
  const any = groups.find((group) => group.agents.includes('*'));
  const chosen = ours ?? any;
  return { allow: chosen?.allow ?? [], disallow: chosen?.disallow ?? [] };
}

function ruleMatches(rule: string, path: string) {
  const pattern = rule
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
    .replace(/\\\$$/, '$');
  return new RegExp(`^${pattern}`).test(path);
}

export function robotsAllows(rules: { allow: string[]; disallow: string[] }, path: string) {
  const longest = (list: string[]) => list.filter((rule) => ruleMatches(rule, path)).reduce((max, rule) => Math.max(max, rule.length), -1);
  const blocked = longest(rules.disallow);
  return blocked < 0 || longest(rules.allow) >= blocked;
}

/** A missing or unreadable robots.txt allows everything, as crawlers treat it. */
export async function checkRobots(url: URL): Promise<boolean> {
  try {
    const robots = await safeFetch(new URL('/robots.txt', url), { maxBytes: 200_000, timeoutMs: 6_000, accept: 'text/plain' });
    if (robots.status >= 400) return true;
    return robotsAllows(robotsRules(new TextDecoder().decode(robots.body)), `${url.pathname}${url.search}`);
  } catch (error) {
    if (error instanceof BlockedUrlError) throw error;
    return true;
  }
}
