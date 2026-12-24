// Support summary - the "artists backed / paid track records" rollup shown in the
// wallet modal and the account view. Pure: derived from the catalog and the
// per-track paid-access map, no DOM or chain deps. Previously computed inline in
// App.tsx; extracted so the listener shell and the artist shell share one source.

import type { CatalogTrack } from '../../shared/types';

export type SupportedArtist = {
  artist: string;
  artistAddress?: `0x${string}`;
  trackId: string;
  trackCount: number;
};

export type SupportSummary = {
  paidTracks: CatalogTrack[];
  supportedArtists: SupportedArtist[];
};

/**
 * Roll up the tracks a wallet has paid to support and the artists behind them.
 * Artists are keyed by address when present, else by (lowercased) name, so the
 * same artist is not double-counted across casings.
 */
export function deriveSupportSummary(catalogTracks: CatalogTrack[], paidAccessByTrackId: Record<string, boolean>): SupportSummary {
  const paidTrackIds = Object.entries(paidAccessByTrackId)
    .filter(([, granted]) => granted)
    .map(([id]) => id);

  if (!paidTrackIds.length) return { paidTracks: [], supportedArtists: [] };
  const tracks = new Map(catalogTracks.map(track => [track.id, track]));
  const paidTracks = paidTrackIds.map(id => tracks.get(id)).filter((track): track is CatalogTrack => Boolean(track));

  const supportedArtists = Array.from(
    paidTracks
      .reduce((artistsByKey, track) => {
        // Keep a real release for the profile route, including when two
        // artists share a name or a name happens to look like an address.
        const key = track.artistAddress ? 'address:' + track.artistAddress.toLowerCase() : 'name:' + track.artist.toLowerCase();
        const existing = artistsByKey.get(key);
        artistsByKey.set(key, {
          artist: track.artist,
          artistAddress: track.artistAddress,
          trackId: track.id,
          trackCount: (existing?.trackCount ?? 0) + 1
        });
        return artistsByKey;
      }, new Map<string, SupportedArtist>())
      .values()
  );

  return { paidTracks, supportedArtists };
}
