import type { CatalogTrack, TrackInfo } from '../../shared/types';
import { publishedRecording, runtimeAddressFromTrackId } from '../catalog/trackModel';

export type RoomContributionTrackResolution =
  | { state: 'ready'; track: CatalogTrack }
  | { state: 'unavailable'; reason: 'missing-track' | 'missing-runtime' | 'runtime-mismatch' };

/** A room can share audio without a payout address. Never choose a recipient
 * from a name, recording hash, or the guest's own catalog selection. */
export function resolveRoomContributionTrack(
  tracks: CatalogTrack[],
  roomTrack: TrackInfo | null,
  hostSelection?: CatalogTrack
): RoomContributionTrackResolution {
  if (!roomTrack?.hash) return { state: 'unavailable', reason: 'missing-track' };
  if (!roomTrack.runtimeAddress) return { state: 'unavailable', reason: 'missing-runtime' };
  const track = publishedRecording(tracks, roomTrack.runtimeAddress, roomTrack.hash);
  if (!track || (hostSelection && hostSelection.id !== track.id)) return { state: 'unavailable', reason: 'runtime-mismatch' };
  return { state: 'ready', track };
}

/** A Product refresh can lose the selected id but keep the precise playing
 * release. If a different card is already on screen, wait for the two to agree. */
export function resolvePlaybackContributionTrack(
  tracks: CatalogTrack[],
  selectedTrackId: string,
  currentTrack: TrackInfo | null
): RoomContributionTrackResolution {
  const selected = tracks.find(track => track.id === selectedTrackId);
  if (currentTrack) return resolveRoomContributionTrack(tracks, currentTrack, selected);
  const track = selected && publishedRecording(tracks, runtimeAddressFromTrackId(selected), selected.hash);
  return track ? { state: 'ready', track } : { state: 'unavailable', reason: 'missing-track' };
}
