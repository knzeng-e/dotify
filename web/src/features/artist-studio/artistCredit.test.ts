import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import { getStoredArtistName, latestArtistCredit, storeArtistName } from './artistCredit';

const owner = '0x00000000000000000000000000000000000000Aa';
const runtime = '0x00000000000000000000000000000000000000Bb';
const other = '0x00000000000000000000000000000000000000Cc';
const track = {
  source: 'artist',
  id: `${runtime.toLowerCase()}:0x01`,
  artistAddress: owner.toLowerCase(),
  artist: 'Maya',
  registeredAtBlock: 10
} as CatalogTrack;

afterEach(() => vi.unstubAllGlobals());

describe('Studio credit suggestions', () => {
  it('uses the latest credit from a matching artist account and runtime, regardless of catalog order', () => {
    const later = { ...track, registeredAtBlock: 12, artist: '  Maya & Noé  ' };
    expect(latestArtistCredit([later, track], owner, runtime)).toBe('Maya & Noé');
    expect(latestArtistCredit([track, later], owner, runtime)).toBe('Maya & Noé');
    expect(latestArtistCredit([track, { ...track, artist: 'Maya & Noé' }], owner, runtime)).toBeNull();
  });

  it('ignores missing identity, other artists, unrelated runtimes and placeholder credits', () => {
    expect(latestArtistCredit([track], owner, null)).toBeNull();
    expect(latestArtistCredit([track], owner, other)).toBeNull();
    expect(latestArtistCredit([track], other, runtime)).toBeNull();
    expect(latestArtistCredit([{ ...track, artistAddress: undefined }], owner, runtime)).toBeNull();
    expect(latestArtistCredit([{ ...track, source: 'seed' }], owner, runtime)).toBeNull();
    for (const artist of ['  ', 'Unknown artist', 'Dotify Artist']) {
      expect(latestArtistCredit([{ ...track, artist }], owner, runtime)).toBeNull();
    }
  });

  it('reads the existing device preference only under its own account key', () => {
    const data = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) } });
    storeArtistName(owner, 'Maya');
    expect(data.get(`dotify:artist-name:${owner.toLowerCase()}`)).toBe('Maya');
    expect(getStoredArtistName(owner)).toBe('Maya');
    expect(getStoredArtistName(other)).toBeNull();
    storeArtistName(owner, '   ');
    expect(getStoredArtistName(owner)).toBeNull();
    vi.stubGlobal('window', {});
    expect(() => storeArtistName(owner, 'Maya')).not.toThrow();
    expect(getStoredArtistName(owner)).toBeNull();
  });
});
