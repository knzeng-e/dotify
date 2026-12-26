// Access policy - pure track-access predicates.
//
// A track is "policy-managed" when it is an artist-published track that carries
// a runtime-qualified id (`<runtime>:<hash>`); those sit behind an on-chain
// access policy. Free/local tracks (no runtime id) are always playable in full.
// These helpers centralize the predicate that was previously duplicated across
// App.tsx, useCatalog.ts, and PlayerView.tsx.

import type { CatalogTrack } from '../../shared/types';

/** True when the track sits behind an artist runtime access policy. */
export function isPolicyManagedTrack(track: Pick<CatalogTrack, 'source' | 'id'>): boolean {
  return track.source === 'artist' && track.id.includes(':');
}

/**
 * Personalize the listening action from the original artist on an active
 * release. This set can't unlock a source. Play still checks the runtime
 * and, for protected audio, requests a signed grant for this exact release.
 */
export function artistReleasesForAccount(tracks: readonly CatalogTrack[], address: `0x${string}` | null): ReadonlySet<string> {
  const releases = new Set<string>();
  if (!address || !/^0x[\da-f]{40}$/i.test(address) || /^0x0+$/i.test(address)) return releases;
  const account = address.toLowerCase();
  const seen = new Map<string, string>();
  for (const track of tracks) {
    if (!isPolicyManagedTrack(track)) continue;
    const id = track.id.toLowerCase();
    const first = seen.get(id);
    if (first) {
      // One conflicting row must not label another account's card as ours.
      releases.delete(first);
      continue;
    }
    seen.set(id, track.id);
    if (track.active !== true || track.artistAddress?.toLowerCase() !== account) continue;
    const identity = /^(0x[\da-f]{40}):(0x[\da-f]{64})$/.exec(id);
    if (!identity || /^0x0+$/.test(identity[1]) || identity[2] !== track.hash?.toLowerCase()) continue;
    releases.add(track.id);
  }
  return releases;
}

/**
 * Whether the given access map grants this track to the current listener.
 * Non-policy-managed tracks are always granted; policy-managed tracks require
 * an explicit `true` entry in the access map.
 */
export function trackHasAccess(track: Pick<CatalogTrack, 'source' | 'id' | 'active'>, accessByTrackId: Record<string, boolean>): boolean {
  if (track.active === false) return false;
  if (!isPolicyManagedTrack(track)) return true;
  return accessByTrackId[track.id] === true;
}

/** Whether the listener should be shown the unlock affordance. */
export function trackNeedsAccess(track: Pick<CatalogTrack, 'source' | 'id' | 'active'>, hasAccess: boolean): boolean {
  return isPolicyManagedTrack(track) && !hasAccess;
}
