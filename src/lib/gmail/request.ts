/** Reject cross-site state-changing calls; same-origin browser requests retain the auth cookie. */
export function isSameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite === 'cross-site') return false;
  const origin = request.headers.get('origin');
  if (!origin) return fetchSite === 'same-origin' || process.env.NODE_ENV !== 'production';
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}
