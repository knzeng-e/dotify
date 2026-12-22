import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import { catalogAccessAfterRefresh, reconcilePolicies, readReleasePolicy, sameReleasePolicy, withReleasePolicy } from './releasePolicy';

const artist = `0x${'ab'.repeat(20)}` as const;
const runtime = `0x${'12'.repeat(20)}` as const;
const hash = `0x${'cd'.repeat(32)}` as const;
const free = {
  id: `${runtime}:${hash}`,
  source: 'artist',
  artistAddress: artist,
  hash,
  title: 'Echo',
  active: true,
  accessMode: 'free',
  priceDot: '0',
  pricePlanck: 0n,
  personhoodLevel: 'DIM1'
} as CatalogTrack;
const paid = { artist, active: true, accessMode: 1, pricePlanck: 4_210_000_000_000_000_000n, requiredPersonhood: 0 };

afterEach(() => vi.useRealTimers());
describe('exact release policy readback', () => {
  it('updates only the release in the requested runtime, preserving newer editorial fields', async () => {
    const readTrack = vi.fn(async () => paid);
    const verified = await readReleasePolicy({ readTrack }, free);
    expect(readTrack).toHaveBeenCalledExactlyOnceWith(runtime, hash);
    expect(verified).toMatchObject({ priceDot: '4.21', accessMode: 'classic', pricePlanck: paid.pricePlanck });
    expect(sameReleasePolicy(free, verified!)).toBe(false);
    const other = { ...free, id: `${artist}:${hash}` };
    expect(withReleasePolicy(other, verified!)).toBe(other);
    expect(withReleasePolicy({ ...free, title: 'Updated' }, verified!)).toMatchObject({ title: 'Updated', priceDot: '4.21' });
  });
  it('rejects mismatched artists, malformed modes, empty quotes and mismatched hashes', async () => {
    for (const patch of [{ artist: runtime }, { accessMode: 99 }, { pricePlanck: 0n }, { accessMode: 0, requiredPersonhood: 9 }]) {
      expect(await readReleasePolicy({ readTrack: async () => ({ ...paid, ...patch }) }, free)).toBeNull();
    }
    const reader = { readTrack: vi.fn() };
    expect(await readReleasePolicy(reader, { ...free, hash: '0x1234' })).toBeNull();
    expect(reader.readTrack).not.toHaveBeenCalled();
  });
  it('returns an inactive record to Studio and never fabricates confirmation on timeout', async () => {
    expect(await readReleasePolicy({ readTrack: async () => ({ ...paid, active: false }) }, free)).toMatchObject({ active: false });
    vi.useFakeTimers();
    const pending = readReleasePolicy({ readTrack: () => new Promise(() => {}) }, free);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await pending).toBeNull();
  });
});

it('checks conflicting replicas even after a matching page and handles a round trip to the initial price', async () => {
  const reader = { readTrack: vi.fn(async () => paid) };
  const expected = (await readReleasePolicy(reader, free))!;
  const known = new Map([[free.id, expected]]);
  expect(await reconcilePolicies([expected], known, reader)).toEqual({ tracks: [expected], unconfirmed: new Set() });
  reader.readTrack.mockRejectedValueOnce(new Error('Host busy'));
  expect(await reconcilePolicies([free], known, reader)).toEqual({ tracks: [expected], unconfirmed: new Set([free.id]) });
  reader.readTrack.mockResolvedValueOnce({ ...paid, accessMode: 2, pricePlanck: 0n });
  const {
    tracks: [changed]
  } = await reconcilePolicies([free], known, reader);
  expect(changed).toEqual(free);
  expect(await reconcilePolicies([expected], new Map([[free.id, changed]]), reader)).toEqual({ tracks: [expected], unconfirmed: new Set() });
});

it('keeps another playing purchase while dropping obsolete access and switching accounts', () => {
  const other = { ...free, id: 'other', accessMode: 'classic' as const };
  const nowPaid = { ...free, accessMode: 'classic' as const, priceDot: '4.21', pricePlanck: paid.pricePlanck };
  const before = { other: true, [free.id]: true };
  expect(catalogAccessAfterRefresh([other, nowPaid], [other, free], before)).toEqual({ other: true, [free.id]: false });
  expect(catalogAccessAfterRefresh([other, nowPaid], [], before)).toEqual({ other: false, [free.id]: false });
});
