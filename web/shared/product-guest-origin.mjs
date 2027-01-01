const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const privateSuffixes = new Set([
  'arpa',
  'corp',
  'example',
  'home',
  'internal',
  'intranet',
  'invalid',
  'lan',
  'local',
  'localdomain',
  'localhost',
  'onion',
  'private',
  'test'
]);

// Evidence is collected offline. Check the exact input before persisting it,
// without resolving a guest's address or normalizing away sensitive URL parts.
export function isProductGuestOrigin(value) {
  if (typeof value !== 'string' || value.length > 240) return false;
  try {
    const { hostname } = new globalThis.URL(value);
    // A DNS alias can still contain the literal address in its labels.
    if (value !== `https://${hostname}` || /(?:^|\D)(?:\d{1,3}\.){3}\d{1,3}(?:\D|$)/.test(hostname)) return false;
    const labels = hostname.split('.');
    const suffix = labels.at(-1);
    return labels.length > 1 && labels.every(label => dnsLabel.test(label)) && /^[a-z]{2,63}$/.test(suffix) && !privateSuffixes.has(suffix);
  } catch {
    return false;
  }
}
