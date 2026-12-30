const states = ['review', 'recover', 'setting-up', 'approval', 'allowance', 'scheduled', 'ended'] as const;
export type Reading = { status: (typeof states)[number]; until: number | null; observedAt: number };

export function trackReading(data: unknown, runtime: string, hash: string, now: number): Reading | null {
  const result = data as { observedAt: number; tracks: Array<Reading & { runtime: string; hash: string }> };
  if (!Number.isSafeInteger(result?.observedAt) || result.observedAt > now || now - result.observedAt >= 600000 || !Array.isArray(result.tracks)) return null;
  const matches = result.tracks.filter(t => t?.runtime === runtime.toLowerCase() && t.hash === hash.toLowerCase());
  if (matches.length !== 1) return null;
  const { status, until } = matches[0];
  if (!states.includes(status) || (until !== null && (!Number.isSafeInteger(until) || until <= 0 || until > 8640000000000000))) return null;
  if ((status === 'scheduled' || status === 'setting-up' || status === 'approval' || status === 'allowance') && (!until || until <= now)) return null;
  return { status, until, observedAt: result.observedAt };
}
