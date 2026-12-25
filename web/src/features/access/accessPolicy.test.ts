import { describe, expect, it } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import { artistReleasesForAccount, isPolicyManagedTrack, trackHasAccess, trackNeedsAccess } from './accessPolicy';

type TrackShape = Pick<CatalogTrack, 'source' | 'id'>;

const managed: TrackShape = { source: 'artist', id: '0xRuntime:0xHash' };
const inactiveManaged = { ...managed, active: false };
const freeLocal: TrackShape = { source: 'artist', id: 'draft-upload' };
const nonArtist: TrackShape = { source: 'seed', id: '0xRuntime:0xHash' };

describe('personal release marker', () => {
  const artist = `0x${'ab'.repeat(20)}` as const;
  const other = `0x${'cd'.repeat(20)}` as const;
  const runtime = `0x${'09'.repeat(20)}` as const;
  const hash = `0x${'12'.repeat(32)}` as const;
  const release = { id: `${runtime}:${hash}`, hash, artistAddress: artist, artist: 'Same name', active: true, source: 'artist' } as CatalogTrack;

  it('matches an original artist across address casing, without granting access or relying on a display name, hash or payout alone', () => {
    const sameHash = { ...release, id: `${other}:${hash}`, artistAddress: other, royaltySplits: [{ label: 'Artist', recipient: artist, bps: 10000 }] };
    expect(artistReleasesForAccount([release, sameHash], `0x${'AB'.repeat(20)}`)).toEqual(new Set([release.id]));
    expect(artistReleasesForAccount([release, sameHash], other)).toEqual(new Set([sameHash.id]));
    expect(artistReleasesForAccount([release, sameHash], null).size).toBe(0);
    expect(trackHasAccess(release, {})).toBe(false);
  });

  it('refuses inactive, ambiguous, incomplete and mismatched identities', () => {
    const zero = `0x${'00'.repeat(20)}` as const;
    const invalid: Partial<CatalogTrack>[] = [
      { active: false },
      { active: undefined },
      { source: 'seed' },
      { artistAddress: undefined },
      { id: 'draft-upload' },
      { id: `${zero}:${hash}` },
      { id: '0x1:' + hash },
      { id: release.id + ':more' },
      { hash: `0x${'34'.repeat(32)}` },
      { hash: '0x1234', id: runtime + ':0x1234' }
    ];
    for (const patch of invalid) expect(artistReleasesForAccount([{ ...release, ...patch }], artist).size).toBe(0);
    expect(artistReleasesForAccount([{ ...release, artistAddress: zero }], zero).size).toBe(0);
    const conflict = { ...release, artistAddress: other };
    for (const entries of [
      [release, conflict],
      [conflict, release]
    ])
      expect(artistReleasesForAccount(entries, artist).size).toBe(0);
  });
});

describe('isPolicyManagedTrack', () => {
  it('is true only for artist tracks with a runtime-qualified id', () => {
    expect(isPolicyManagedTrack(managed)).toBe(true);
  });

  it('is false for artist tracks without a runtime id', () => {
    expect(isPolicyManagedTrack(freeLocal)).toBe(false);
  });

  it('is false for non-artist sources even with a colon id', () => {
    expect(isPolicyManagedTrack(nonArtist)).toBe(false);
  });
});

describe('trackHasAccess', () => {
  it('always grants non-policy-managed tracks', () => {
    expect(trackHasAccess(freeLocal, {})).toBe(true);
    expect(trackHasAccess(nonArtist, {})).toBe(true);
  });

  it('grants a policy-managed track only with an explicit true entry', () => {
    expect(trackHasAccess(managed, {})).toBe(false);
    expect(trackHasAccess(managed, { [managed.id]: false })).toBe(false);
    expect(trackHasAccess(managed, { [managed.id]: true })).toBe(true);
  });

  it('denies inactive policy-managed tracks even when a cached entry is true', () => {
    expect(trackHasAccess(inactiveManaged, { [managed.id]: true })).toBe(false);
  });
});

describe('trackNeedsAccess', () => {
  it('needs access only for a policy-managed track without access', () => {
    expect(trackNeedsAccess(managed, false)).toBe(true);
    expect(trackNeedsAccess(managed, true)).toBe(false);
    expect(trackNeedsAccess(freeLocal, false)).toBe(false);
  });
});
