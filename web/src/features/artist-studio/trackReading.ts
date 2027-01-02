import { validCoverage, type TrackCoverage } from './coverage';

const states = ['review', 'recover', 'setting-up', 'approval', 'allowance', 'scheduled', 'ended'] as const;
export type Reading = { status: (typeof states)[number]; until: number | null; observedAt: number; reviewWindow?: 7 | 30 | null; coverage?: TrackCoverage };
const draftStates = ['allowance', 'fits', 'released', 'shortfall', 'review'] as const;
export type DraftReading = {
  status: (typeof draftStates)[number];
  observedAt: number;
  months: 6 | 12;
  bytes: number;
  operations: number;
  renewals: number;
};

function fresh(observedAt: number, now: number) {
  return Number.isSafeInteger(observedAt) && observedAt <= now && now - observedAt < 600000;
}

export function draftReading(data: unknown, runtime: string, now: number): DraftReading | null {
  const result = data as { observedAt: number; drafts: Array<DraftReading & { runtime: string }> };
  if (!fresh(result?.observedAt, now) || !Array.isArray(result.drafts)) return null;
  const matches = result.drafts.filter(d => d?.runtime === runtime.toLowerCase());
  if (matches.length !== 1) return null;
  const { status, months, bytes, operations, renewals } = matches[0];
  if (!draftStates.includes(status) || (months !== 6 && months !== 12)) return null;
  if (![bytes, operations, renewals].every(n => Number.isSafeInteger(n) && n > 0)) return null;
  return { observedAt: result.observedAt, status, months, bytes, operations, renewals };
}

export function trackReading(data: unknown, runtime: string, hash: string, now: number): Reading | null {
  const result = data as { observedAt: number; tracks: Array<Reading & { runtime: string; hash: string }> };
  if (!fresh(result?.observedAt, now) || !Array.isArray(result.tracks)) return null;
  const matches = result.tracks.filter(t => t?.runtime === runtime.toLowerCase() && t.hash === hash.toLowerCase());
  if (matches.length !== 1) return null;
  const { status, until, reviewWindow, coverage } = matches[0];
  if (!states.includes(status) || (until !== null && (!Number.isSafeInteger(until) || until <= 0 || until > 8640000000000000))) return null;
  if ((status === 'scheduled' || status === 'setting-up' || status === 'approval' || status === 'allowance') && (!until || until <= now)) return null;
  if (reviewWindow != null && (!until || until <= now || (reviewWindow !== 7 && reviewWindow !== 30))) return null;
  if (coverage !== undefined && !validCoverage(coverage, status, until)) return null;
  return { status, until, reviewWindow, observedAt: result.observedAt, ...(coverage ? { coverage } : {}) };
}
