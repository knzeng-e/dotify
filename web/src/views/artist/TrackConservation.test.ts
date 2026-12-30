import { it, expect } from 'vitest';
import { draftReading, trackReading } from '../../features/artist-studio/trackReading';
const now = Date.UTC(2026, 11, 30);
const row = { runtime: '0xabc', hash: '0xdef', status: 'scheduled', until: now + 86400000 };
const value = { tracks: [row], observedAt: now };
const read = (data: unknown) => trackReading(data, '0xABC', '0xDEF', now);
it('allows a first draft only for one current artist with a fresh budget', () => {
  const draft = { runtime: '0xabc', months: 6, status: 'allowance', renewals: 12, operations: 20, bytes: 100 };
  const check = (drafts: unknown[], observedAt = now) => draftReading({ drafts, observedAt }, '0xABC', now);
  expect(check([draft])?.status).toBe('allowance');
  expect(check([draft], now - 600000)).toBeNull();
  expect(check([draft, draft])).toBeNull();
  for (const invalid of [{ runtime: '0x456' }, { months: 1 }, { operations: -1 }, { status: 'scheduled' }, { bytes: null }]) {
    expect(check([{ ...draft, ...invalid }])).toBeNull();
  }
});
it('distinguishes an artist approval request from a confirmed registration', () => {
  expect(read({ ...value, tracks: [{ ...row, reviewWindow: 7 }] })?.reviewWindow).toBe(7);
  expect(read({ ...value, tracks: [{ ...row, reviewWindow: 5 }] })).toBeNull();
  expect(read({ ...value, tracks: [{ ...row, status: 'approval' }] })?.status).toBe('approval');
  expect(read({ ...value, tracks: [{ ...row, status: 'approval', until: now }] })).toBeNull();
});
it('matches only the selected runtime and content and rejects duplicate records', () => {
  expect(read(value)?.status).toBe('scheduled');
  expect(read({ ...value, tracks: [row, row] })).toBeNull();
  expect(trackReading(value, '0xaaa', '0xdef', now)).toBeNull();
  expect(trackReading(value, '0xabc', '0x000', now)).toBeNull();
});
it('does not present a stale or malformed report as protection', () => {
  for (const observedAt of [now - 600000, now + 1, NaN]) expect(read({ ...value, observedAt })).toBeNull();
  for (const until of [null, now, NaN]) expect(read({ ...value, tracks: [{ ...row, until }] })).toBeNull();
  expect(read({ ...value, tracks: [{ ...row, status: 'paid' }] })).toBeNull();
  expect(read({ ...value, tracks: [{ ...row, status: 'recover' }] })?.status).toBe('recover');
});
