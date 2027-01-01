import { describe, expect, it } from 'vitest';
import type { CatalogTrack, TrackInfo } from '../../shared/types';
import { listeningRelease, playbackTrack, playbackTrackDetails, roomPlaybackPresentation, roomReleaseDetails } from './playbackPresentation';

const solo = {
  title: 'Solo track',
  artist: 'Solo artist',
  imageRef: 'solo-cover',
  duration: 240,
  accessMode: 'free',
  priceDot: '0',
  description: 'Solo release note'
} as CatalogTrack;
const room = {
  title: 'Room track',
  artist: 'Room artist',
  duration: 120,
  accessMode: 'classic',
  priceDot: '4.2',
  description: 'Room access note'
} as TrackInfo;

describe('playback metadata authority', () => {
  it('uses the complete room snapshot even with a different local selection', () => {
    expect(playbackTrack('listener', room, solo)).toBe(room);
    expect(playbackTrack('listener', room, solo)?.imageRef).toBeUndefined();
  });
  it('never substitutes a solo track while waiting for room metadata', () => {
    expect(playbackTrack('listener', null, solo)).toBeNull();
  });
  it('restores the local track after leaving, even while remote metadata remains', () => {
    expect(playbackTrack('host', room, solo)).toBe(solo);
    expect(playbackTrack('host', null, solo)).toBe(solo);
    expect(playbackTrack('host', room, undefined)).toBe(room);
  });
  it('uses the same authority for access labels and release copy', () => {
    expect(playbackTrackDetails('host', room, solo, { accessMode: 'human-free', priceDot: '1' })).toEqual({
      accessMode: 'free',
      priceDot: '0',
      description: 'Solo release note'
    });
    expect(playbackTrackDetails('listener', room, solo, { accessMode: 'human-free', priceDot: '1' })).toEqual({
      accessMode: 'classic',
      priceDot: '4.2',
      description: 'Room access note'
    });
  });
});

describe('room release discovery', () => {
  const hash = `0x${'1'.repeat(64)}` as const;
  const firstRuntime = '0x0000000000000000000000000000000000000001' as const;
  const secondRuntime = '0x0000000000000000000000000000000000000002' as const;
  const first = { ...solo, source: 'artist', id: `${firstRuntime}:${hash}`, hash } as CatalogTrack;
  const second = { ...first, id: `${secondRuntime}:${hash}`, title: 'Another release' };
  const snapshot = { ...room, hash, runtimeAddress: firstRuntime };

  it('enriches only the room hash/runtime, independently of a personal selection', () => {
    expect(roomReleaseDetails(snapshot, [second, first])).toBe(first);
    expect(roomReleaseDetails(null, [first])).toBeNull();
    expect(roomReleaseDetails({ ...snapshot, title: '' }, [first])).toBeNull();
  });
  it('keeps the host credit until both the room and catalog identify the same recording', () => {
    const shared = { ...snapshot, runtimeAddress: undefined, artist: 'Lou', metadataRef: 'ipfs://Host/metadata.json' };
    const a = { ...first, artist: 'Lou', metadataRef: 'ipfs://First/metadata.json' };
    const b = { ...second, artist: 'Lou', metadataRef: 'ipfs://Second/metadata.json' };
    const resolved = { ...shared, runtimeAddress: secondRuntime };
    const guest = (info: TrackInfo, tracks: CatalogTrack[]) => listeningRelease('listener', 'ABC123', info, a, tracks);
    for (const result of [guest(shared, [a]), guest(shared, [a, b]), guest(resolved, [a]), guest(resolved, [b, b])]) {
      expect(result.currentTrack).toMatchObject({ title: room.title, artist: 'Lou' });
      expect(result.roomDetailsTrack).toMatchObject({ title: room.title, artist: 'Lou', description: room.description });
      expect(result.roomDetailsTrack).not.toHaveProperty('id');
      expect(result.roomDetailsTrack?.metadataRef).toBeUndefined();
      expect(result.favoriteTrack).toBeUndefined();
    }
    const result = guest(resolved, [a, b]);
    expect(result.roomDetailsTrack).toBe(b);
    expect(result.favoriteTrack).toBe(b);
    expect(result.currentTrack).toMatchObject({ title: b.title, artist: b.artist, hash, duration: room.duration });
    expect(result.currentTrack).not.toHaveProperty('id');
    expect(result.currentTrack?.metadataRef).toBeUndefined();
    expect(resolved.title).toBe(room.title);
    expect(guest(shared, [b]).roomDetailsTrack?.title).toBe(room.title);
  });
  it('saves the Room release for a guest and restores the local selection after leaving', () => {
    const tracks = [second, first];
    expect(listeningRelease('listener', 'ABC123', snapshot, second, tracks).favoriteTrack).toBe(first);
    expect(listeningRelease('host', 'ABC123', snapshot, first, tracks).favoriteTrack).toBe(first);
    expect(listeningRelease('host', 'ABC123', snapshot, second, tracks).favoriteTrack).toBeUndefined();
    expect(listeningRelease('host', '', snapshot, second, tracks).favoriteTrack).toBe(second);
    expect(listeningRelease('host', '', snapshot, { ...second, active: false }, tracks).favoriteTrack).toBeUndefined();
    expect(listeningRelease('listener', 'ABC123', snapshot, second, [{ ...first, active: false }]).favoriteTrack).toBeUndefined();
  });
  it('never promotes a missing, ambiguous or host-supplied identity to a favorite', () => {
    const guest = (info: TrackInfo | null, tracks = [first, second]) => listeningRelease('listener', 'ABC123', info, second, tracks).favoriteTrack;
    expect(guest(null)).toBeUndefined();
    const forged = { ...snapshot, runtimeAddress: undefined, id: second.id };
    expect(guest(forged)).toBeUndefined();
    expect(listeningRelease('listener', 'ABC123', forged, first, [first]).currentTrack).not.toHaveProperty('id');
    expect(guest(snapshot, [second])).toBeUndefined();
    expect(guest(forged, [first])).toBeUndefined();
    const local = { ...first, id: 'public-track', audioRef: 'dotify:local:public-track' };
    expect(guest(forged, [local])).toBe(local);
    expect(guest(forged, [local, first])).toBeUndefined();
    expect(roomReleaseDetails(forged, [local])).toBe(local);
    expect(roomReleaseDetails(forged, [{ ...local, audioRef: 'ipfs://other' }])).not.toHaveProperty('id');
    expect(roomReleaseDetails(snapshot, [{ ...first, active: false }])).not.toHaveProperty('id');
    expect(roomReleaseDetails(snapshot, [first, { ...first, hash: '0x4' }])).not.toHaveProperty('id');
    expect(roomReleaseDetails(forged, [local, first])).not.toHaveProperty('id');
  });
  it('keeps a useful host snapshot for missing or ambiguous catalog identity', () => {
    expect(roomReleaseDetails({ ...snapshot, runtimeAddress: undefined }, [first, second])?.title).toBe('Room track');
    expect(roomReleaseDetails({ ...snapshot, runtimeAddress: secondRuntime }, [first])?.title).toBe('Room track');
    expect(roomReleaseDetails({ ...snapshot, hash: '' }, [first])?.title).toBe('Room track');
    // Extra wire fields cannot make an unverified host snapshot a CatalogTrack.
    const extraFields = { ...snapshot, id: 'not-a-catalog-release', royaltySplits: [] };
    expect(roomReleaseDetails(extraFields, [])).not.toHaveProperty('id');
    expect(roomReleaseDetails(extraFields, [])).not.toHaveProperty('royaltySplits');
  });
  it('never promotes room-provided metadata references to artist credits', () => {
    expect(roomReleaseDetails({ ...snapshot, metadataRef: 'https://private.test/key' }, [])?.metadataRef).toBeUndefined();
    const ref = `ipfs://bafy${'a'.repeat(50)}/release.json`;
    expect(roomReleaseDetails({ ...snapshot, metadataRef: ref }, [])?.metadataRef).toBeUndefined();
    expect(roomReleaseDetails(snapshot, [{ ...first, metadataRef: ref }])?.metadataRef).toBe(ref);
  });
});

describe('room playback context', () => {
  it('distinguishes receiving and hosting live audio', () => {
    expect(roomPlaybackPresentation('listener', 'playing', 'online')).toEqual({ label: 'Room live', live: true });
    expect(roomPlaybackPresentation('host', 'playing', 'online')).toEqual({ label: 'Hosting live', live: true });
  });
  it('does not claim live playback on stale signaling or interrupted audio', () => {
    expect(roomPlaybackPresentation('listener', 'playing', 'offline')).toEqual({ label: 'Room · Reconnecting', live: false });
    expect(roomPlaybackPresentation('listener', 'syncing', 'online')).toEqual({ label: 'Room · Syncing with host', live: false });
    expect(roomPlaybackPresentation('listener', 'host-paused', 'online')).toEqual({ label: 'Room · Host paused', live: false });
    expect(roomPlaybackPresentation('listener', 'listener-paused', 'online')).toEqual({ label: 'Room · Paused for you', live: false });
    expect(roomPlaybackPresentation('listener', 'autoplay-blocked', 'online').live).toBe(false);
    expect(roomPlaybackPresentation('listener', 'no-audio', 'online').live).toBe(false);
  });
});
