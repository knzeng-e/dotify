import { describe, expect, it } from 'vitest';
import { E2E_ROOM_PROTECTED_TRACK as registered } from '../../e2e/roomJoinMock';
import type { CatalogTrack } from '../../shared/types';
import { artistProfileGiftTrack, artistProfileTracks, hasReleaseChronology, recentListeningTracks, rememberRecentPlay } from './discoveryShelves';

describe('discovery shelves', () => {
  it('deduplicates actual plays and bounds in-memory history', () => {
    const history = ['a', 'b'];
    expect(rememberRecentPlay(history, 'a')).toBe(history);
    expect(rememberRecentPlay(history, 'b')).toEqual(['b', 'a']);
    expect(rememberRecentPlay(history, '')).toBe(history);
    expect(
      rememberRecentPlay(
        Array.from({ length: 12 }, (_, i) => String(i)),
        'new'
      )
    ).toHaveLength(12);
    expect(history).toEqual(['a', 'b']);
  });
  it('omits missing and inactive releases instead of inventing catalog records', () => {
    expect(recentListeningTracks([{ id: 'a' }, { id: 'b', active: false }, { id: 'c' }], ['c', 'b', 'missing', 'a', 'c'])).toEqual([{ id: 'c' }, { id: 'a' }]);
  });
  it('requires real registration blocks for the novelty label', () => {
    expect(hasReleaseChronology([])).toBe(false);
    expect(hasReleaseChronology([{ source: 'artist' }])).toBe(false);
    expect(hasReleaseChronology([{ source: 'seed', registeredAtBlock: 10 }])).toBe(false);
    expect(hasReleaseChronology([{ source: 'artist', registeredAtBlock: 0 }])).toBe(false);
    expect(hasReleaseChronology([{ source: 'artist', registeredAtBlock: 10 }])).toBe(true);
  });
  it('keeps artists with the same name and recording separate as the catalog changes', () => {
    const a: CatalogTrack = { ...registered, id: '0xA:0x01', artist: 'Lou', artistAddress: '0xAA' };
    const b = { ...a, id: '0xB:0x01', artistAddress: '0xBB' as const };
    const other = { ...b, id: '0xB:0x02', artistAddress: '0xbb' as const };
    expect(artistProfileTracks([a, b], 'Lou').artistTracks).toEqual([]);
    expect(artistProfileTracks([a, b, other], 'Lou', b.id)).toEqual({ artistTracks: [b, other], source: b, ambiguous: true });
    expect(artistProfileTracks([a], 'Lou', b.id).artistTracks).toEqual([]);
    const partial = [a, b, other].map(track => ({ ...track, artistAddress: undefined }));
    expect(artistProfileTracks(partial, 'Lou', b.id).artistTracks).toEqual(partial.slice(1));
    const local = { ...partial[0], id: 'room-demo', audioRef: 'dotify:local:room-demo' };
    expect(artistProfileTracks([local], 'Lou').artistTracks).toEqual([local]);
  });
  it('keeps a newer namesake with the same claimed account and hash out of the selected runtime’s profile', () => {
    const a: CatalogTrack = { ...registered, id: '0xA:0x01', hash: '0x01', artist: 'Lou', artistAddress: '0xAA', registeredAtBlock: 20 };
    const b = { ...a, id: '0xB:0x01', artistAddress: '0xaa' as const, registeredAtBlock: 10 };
    const local = { ...a, id: 'room-demo', audioRef: 'dotify:local:room-demo' };
    expect(artistProfileTracks([a, b], 'Lou', b.id)).toEqual({ source: b, ambiguous: true, artistTracks: [b] });
    expect(artistProfileTracks([a, local, b], 'Lou', b.id).artistTracks).toEqual([b]);
    expect(artistProfileTracks([a, local, b], 'Lou', local.id).artistTracks).toEqual([local]);
    expect(artistProfileTracks([a, b], 'Lou').artistTracks).toEqual([]);
    const sibling = { ...b, id: '0xb:0x02', hash: '0x02' as const };
    expect(artistProfileTracks([a, b, sibling], 'Lou', b.id).artistTracks).toEqual([b, sibling]);
    expect(artistProfileTracks([local, b, sibling], 'Lou', local.id).artistTracks).toEqual([local, b, sibling]);
    expect(artistProfileTracks([b, { ...sibling, artistAddress: '0xBB' }], 'Lou', b.id).artistTracks).toEqual([b]);
  });
  it('pins gifts to the source recording and checks inactive conflicts before offering the route', () => {
    const hash = `0x${'1'.repeat(64)}` as const;
    const a: CatalogTrack = {
      ...registered,
      id: `0x${'a'.repeat(40)}:${hash}`,
      hash,
      artist: 'Lou',
      artistAddress: `0x${'c'.repeat(40)}`,
      registeredAtBlock: 20
    };
    const b = { ...a, id: `0x${'b'.repeat(40)}:${hash}`, registeredAtBlock: 10 };
    const local = { ...b, id: 'room-demo', audioRef: 'dotify:local:room-demo' };
    const gift = (tracks: CatalogTrack[], id?: string) => {
      const { source, artistTracks } = artistProfileTracks(
        tracks.filter(track => track.active !== false),
        'Lou',
        id
      );
      return artistProfileGiftTrack(source, artistTracks, tracks);
    };
    expect(gift([a, b], b.id)).toBe(b);
    expect(gift([a, b])).toBeUndefined();
    expect(gift([b, { ...b, active: false }], b.id)).toBeUndefined();
    expect(gift([local], local.id)).toBeUndefined();
    expect(gift([local, b], local.id)).toBe(b);
    expect(gift([local, b, { ...a, active: false }], local.id)).toBeUndefined();
    expect(gift([{ ...local, audioRef: 'ipfs://other' }, b], local.id)).toBeUndefined();
  });
});
