type AuthenticationHeader = { name?: string; value?: string };

/**
 * Gmail's own DMARC result, aligned to the visible From domain. A sender in
 * From alone is not authenticated and must not authorize automatic planning.
 */
export function hasAlignedGoogleDmarc(
  headers: readonly AuthenticationHeader[] | undefined,
  senderEmail: string | null,
): boolean {
  if (!senderEmail) return false;
  const senderDomain = senderEmail.trim().toLowerCase().split('@').at(-1);
  if (!senderDomain || !/^[a-z0-9.-]+$/.test(senderDomain) || senderDomain.includes('..')) return false;

  return (headers ?? []).some((header) => {
    if (header.name?.toLowerCase() !== 'authentication-results' || typeof header.value !== 'string') return false;
    const value = header.value.slice(0, 4096);
    const authservId = value.split(';', 1)[0]?.trim().toLowerCase();
    if (authservId !== 'mx.google.com') return false;
    if (!/(?:^|;)\s*dmarc=pass(?:\s|;|$)/i.test(value)) return false;
    const fromDomain = value.match(/\bheader\.from\s*=\s*([a-z0-9.-]+)/i)?.[1]?.toLowerCase();
    return fromDomain === senderDomain;
  });
}
