import type { CatalogTrack } from '../../shared/types';
import { isLocalCatalogTrack, publishedRecording, runtimeAddressFromTrackId } from './trackModel';

export function rememberRecentPlay(history: string[], id: string): string[] {
  if (!id || history[0] === id) return history;
  return [id, ...history.filter(previous => previous !== id)].slice(0, 12);
}

export function recentListeningTracks<T extends Pick<CatalogTrack, 'id' | 'active'>>(tracks: readonly T[], history: readonly string[]): T[] {
  const byId = new Map(tracks.filter(track => track.active !== false).map(track => [track.id, track]));
  return [...new Set(history)].flatMap(id => {
    const track = byId.get(id);
    return track ? [track] : [];
  });
}

export function hasReleaseChronology(tracks: readonly Pick<CatalogTrack, 'source' | 'registeredAtBlock'>[]): boolean {
  return tracks.length > 0 && tracks.every(track => track.source === 'artist' && Number.isSafeInteger(track.registeredAtBlock) && track.registeredAtBlock! > 0);
}

/** An exact profile visit must not fall through to a namesake on catalog refresh. */
export function artistProfileTracks(tracks: readonly CatalogTrack[], artistName: string, artistTrackId?: string) {
  const namesakes = tracks.filter(track => track.artist === artistName);
  // A local demo track can belong beside a registered release for the same
  // account only while the account has one unambiguous runtime.
  const soleRuntime = new Map<string, string | null>();
  for (const track of namesakes) {
    const account = track.artistAddress?.toLowerCase();
    const runtime = runtimeAddressFromTrackId(track)?.toLowerCase();
    if (!account || !runtime) continue;
    const previous = soleRuntime.get(account);
    soleRuntime.set(account, previous === undefined || previous === runtime ? runtime : null);
  }
  function artistIdentity(track: CatalogTrack) {
    const account = track.artistAddress?.toLowerCase() ?? '';
    const runtime = isLocalCatalogTrack(track) ? soleRuntime.get(account) : runtimeAddressFromTrackId(track)?.toLowerCase();
    return `${account}:${runtime ?? ''}`;
  }
  const ambiguous = new Set(namesakes.map(artistIdentity)).size > 1;
  const source = namesakes.find(track => track.id === artistTrackId);
  const identity = source && artistIdentity(source);
  const artistTracks = source ? namesakes.filter(track => artistIdentity(track) === identity) : ambiguous || artistTrackId ? [] : namesakes;
  return { artistTracks, source, ambiguous };
}

/** A newer featured track must not redirect a gift. A local demo can show
 * the same artist's registered route only when that runtime is unambiguous. */
export function artistProfileGiftTrack(source: CatalogTrack | undefined, artistTracks: readonly CatalogTrack[], allTracks: readonly CatalogTrack[]) {
  if (!source?.artistAddress) return;
  const account = source.artistAddress.toLowerCase();
  const local = isLocalCatalogTrack(source);
  const target = local ? artistTracks.find(track => runtimeAddressFromTrackId(track)) : source;
  if (!target) return;
  const runtime = runtimeAddressFromTrackId(target)?.toLowerCase();
  const release = publishedRecording(allTracks, runtime, target.hash);
  if (!release || release.id !== target.id || release.artistAddress?.toLowerCase() !== account) return;
  if (
    local &&
    allTracks.some(track => {
      const other = runtimeAddressFromTrackId(track)?.toLowerCase();
      return other && other !== runtime && track.artistAddress?.toLowerCase() === account;
    })
  )
    return;
  return release;
}
