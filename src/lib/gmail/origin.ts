/** Resolve only a configured canonical origin, or a loopback dev request. */
export function safeAppOrigin(requestUrl?: string): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const usingRequestFallback = !configured && Boolean(requestUrl);
  let candidate: URL;
  try {
    if (configured) {
      if (/^your[-_]/i.test(configured)) return null;
      candidate = new URL(configured);
      if (candidate.pathname !== '/' || candidate.search || candidate.hash) return null;
    } else if (requestUrl) {
      candidate = new URL(requestUrl);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (candidate.username || candidate.password) return null;
  const host = candidate.hostname.toLowerCase();
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(host);
  if (usingRequestFallback && !local) return null;
  if (host.startsWith('your-') || host.startsWith('your_')) return null;
  if (local) {
    if (process.env.NODE_ENV === 'production' && candidate.protocol !== 'https:') return null;
    return candidate.protocol === 'http:' || candidate.protocol === 'https:' ? candidate.origin : null;
  }
  return candidate.protocol === 'https:' ? candidate.origin : null;
}
