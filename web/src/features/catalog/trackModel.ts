// Catalog track model - pure mappings and identity helpers for catalog tracks.
//
// Extracted from App.tsx (mappers) and de-duplicated from useCatalog/ReleasesTab
// (runtime-id parsing) so track-shape logic lives in one tested place.

import type { AccessMode, CatalogTrack, TrackInfo } from '../../shared/types';

/** Price shown/charged for a track: single price for Classic or dual access, zero otherwise. */
export function priceDotForAccessMode(accessMode: AccessMode, priceDot: string): string {
  return accessMode === 'classic' || accessMode === 'subscription' ? priceDot : '0';
}

/** The local (pre-IPFS) audio reference for a track hash. */
export function localAudioRef(hash: string): string {
  return `dotify:local:${hash}`;
}

/** Project a catalog track into the lighter TrackInfo broadcast/shared shape. */
export function catalogTrackToTrackInfo(track: CatalogTrack): TrackInfo {
  return {
    title: track.title,
    artist: track.artist,
    hash: track.hash,
    runtimeAddress: runtimeAddressFromTrackId(track) ?? undefined,
    bulletinRef: track.bulletinRef,
    duration: track.duration ?? 0,
    updatedAt: Date.now(),
    imageRef: track.imageRef,
    audioRef: track.audioRef,
    metadataRef: track.metadataRef,
    description: track.description,
    accessMode: track.accessMode,
    priceDot: track.priceDot,
    personhoodLevel: track.personhoodLevel
  };
}

/**
 * Whether a track belongs to the given artist. Prefers the on-chain artist
 * address when present, falling back to the display name for local/demo tracks.
 */
export function isTrackManagedByArtist(track: CatalogTrack, artistAddress: `0x${string}`, artistName: string): boolean {
  if (track.source !== 'artist') return false;
  if (track.artistAddress) return track.artistAddress.toLowerCase() === artistAddress.toLowerCase();
  return track.artist === artistName;
}

/**
 * The artist runtime address encoded in a policy-managed track id
 * (`<runtime>:<hash>`), or null for free/local tracks without a runtime id.
 */
export function runtimeAddressFromTrackId(track: Pick<CatalogTrack, 'source' | 'id'>): `0x${string}` | null {
  if (track.source !== 'artist' || !track.id.includes(':')) return null;
  return track.id.split(':')[0] as `0x${string}`;
}

/** A recording can be published more than once. An active-only index, even
 * when fresh, cannot prove which artist the host selected from a hash. */
export function publishedRecording(tracks: readonly CatalogTrack[], runtime: string | null | undefined, hash: string | undefined): CatalogTrack | undefined {
  if (!runtime || !/^0x[0-9a-f]{40}$/i.test(runtime) || /^0x0+$/i.test(runtime)) return;
  if (!hash || !/^0x[0-9a-f]{64}$/i.test(hash) || /^0x0+$/i.test(hash)) return;
  const id = (runtime + ':' + hash).toLowerCase();
  const matches = tracks.filter(track => track.id.toLowerCase() === id);
  const match = matches[0];
  if (matches.length !== 1 || match.source !== 'artist' || match.active === false || match.hash?.toLowerCase() !== hash.toLowerCase()) return;
  return match;
}

/** A missing runtime alone does not establish that a song is local. */
export function isLocalCatalogTrack(track: CatalogTrack): boolean {
  return !track.id.includes(':') && (track.source === 'seed' || (track.source === 'artist' && track.audioRef?.startsWith('dotify:local:')));
}
