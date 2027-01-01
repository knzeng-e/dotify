import { describe, expect, it } from 'vitest';
import type { CatalogTrack, TrackInfo } from '../../shared/types';
import { resolvePlaybackContributionTrack, resolveRoomContributionTrack } from './roomContributionTrack';

const runtime = '0xB60e91CcAcD08B6cb0Ddb2E678F90791901e9338';
const hash = `0x${'71'.repeat(32)}` as const;

function track(overrides: Partial<CatalogTrack> = {}): CatalogTrack {
  return {
    id: `${runtime}:${hash}`,
    zone: 'Registry',
    title: 'CALL',
    artist: 'Lord Ekomy',
    audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm8ThP7gtvJxE6sZqcZ6wT3bHeqcTpzyHQZTfarocQeEUJ',
    imageRef: 'ipfs://cover',
    priceDot: '0',
    hash,
    description: '',
    bulletinRef: '',
    metadataRef: 'ipfs://metadata',
    royaltyBps: 10000,
    durationLabel: '3:57',
    accessMode: 'free',
    source: 'artist',
    royaltySplits: [],
    personhoodLevel: 'DIM1',
    encrypted: false,
    active: true,
    ...overrides
  };
}

function roomTrack(overrides: Partial<TrackInfo> = {}): TrackInfo {
  return {
    title: 'CALL',
    artist: 'Lord Ekomy',
    duration: 237,
    updatedAt: 1,
    bulletinRef: '',
    hash,
    runtimeAddress: runtime,
    ...overrides
  };
}

describe('resolveRoomContributionTrack', () => {
  it('resolves a verified runtime and hash case-insensitively', () => {
    const result = resolveRoomContributionTrack(
      [track()],
      roomTrack({ hash: hash.toUpperCase() as `0x${string}`, runtimeAddress: runtime.toUpperCase() as `0x${string}` })
    );

    expect(result).toMatchObject({ state: 'ready', track: { title: 'CALL' } });
  });

  const alternate = '0xB210b0EE476C3FA4A23B3fA88DAb38C593c02b85';
  const other = track({ id: alternate + ':' + hash, artistAddress: alternate });

  it.each([[track()], [track(), other], [track(), { ...other, active: false }], []].map(rows => ({ rows })))(
    'requires the host’s explicit release even for a fresh but incomplete catalog %#',
    ({ rows }) => {
      const snapshot = roomTrack({ runtimeAddress: undefined });
      expect(resolveRoomContributionTrack(rows, snapshot)).toEqual({ state: 'unavailable', reason: 'missing-runtime' });
      expect(snapshot.runtimeAddress).toBeUndefined();
      expect(resolveRoomContributionTrack(rows, snapshot, track())).toMatchObject({ state: 'unavailable' });
    }
  );

  it('enables only the named release and holds while the host selects another', () => {
    const rows = [track(), other];
    const playing = roomTrack({ runtimeAddress: alternate });
    expect(resolveRoomContributionTrack(rows, playing)).toEqual({ state: 'ready', track: other });
    expect(resolveRoomContributionTrack(rows, playing, rows[0])).toEqual({ state: 'unavailable', reason: 'runtime-mismatch' });
    expect(resolveRoomContributionTrack([track()], playing)).toMatchObject({ state: 'unavailable' });
    expect(resolveRoomContributionTrack([track(), { ...other, active: false }], playing)).toMatchObject({ state: 'unavailable' });
    expect(resolveRoomContributionTrack([track(), other, { ...other, active: false }], playing)).toMatchObject({ state: 'unavailable' });
  });

  it.each([
    { runtimeAddress: '0x0' },
    { runtimeAddress: '0x' + '0'.repeat(40) },
    { runtimeAddress: runtime + ' ' },
    { hash: '0x' + '0'.repeat(64) },
    { hash: hash.slice(0, -1) },
    { hash: '0xabcg' }
  ])('does not trust even a matching malformed pair %#', override => {
    const current = roomTrack(override as Partial<TrackInfo>);
    const candidate = track({ id: current.runtimeAddress + ':' + current.hash, hash: current.hash as typeof hash });
    expect(resolveRoomContributionTrack([candidate], current).state).toBe('unavailable');
    expect(resolvePlaybackContributionTrack([candidate], candidate.id, null).state).toBe('unavailable');
  });

  it('rejects a conflicting hash, duplicate rows and local tracks', () => {
    const current = roomTrack();
    for (const rows of [
      [track(), track()],
      [track({ hash: '0x0' })],
      [track({ source: 'seed' })],
      [track({ id: 'local' })],
      [track({ id: runtime + ':' + hash + ':0' })]
    ]) {
      expect(resolveRoomContributionTrack(rows, current).state).toBe('unavailable');
      expect(resolvePlaybackContributionTrack(rows, rows[0].id, null).state).toBe('unavailable');
    }
  });
});

describe('resolvePlaybackContributionTrack', () => {
  it('keeps the exact selected release as the contribution target', () => {
    const selected = track();
    expect(resolvePlaybackContributionTrack([selected], selected.id, null)).toEqual({ state: 'ready', track: selected });
    expect(resolvePlaybackContributionTrack([selected], selected.id, roomTrack())).toEqual({ state: 'ready', track: selected });
    expect(resolvePlaybackContributionTrack([track({ active: false })], selected.id, null).state).toBe('unavailable');
  });
  it('keeps a precise Product playback snapshot if its selected id has left the catalog', () => {
    expect(resolvePlaybackContributionTrack([track()], 'stale-product-selection', roomTrack())).toEqual({ state: 'ready', track: track() });
  });
  it('never sends a tip to the fallback selection or a hash-only playback snapshot', () => {
    const fallback = track({ id: '0x' + 'a'.repeat(40) + ':' + hash });
    const rows = [track(), fallback];
    expect(resolvePlaybackContributionTrack(rows, fallback.id, roomTrack()).state).toBe('unavailable');
    for (const id of ['', track().id, fallback.id]) {
      const current = roomTrack({ runtimeAddress: undefined });
      expect(resolvePlaybackContributionTrack(rows, id, current).state).toBe('unavailable');
      expect(resolvePlaybackContributionTrack([track()], id, current).state).toBe('unavailable');
    }
  });
});
