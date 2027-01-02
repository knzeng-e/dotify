import type { AccessMode, CatalogTrack, Mode, RoomArtist, SocketStatus, TrackInfo } from '../../shared/types';
import { playbackStatusLabel, type AudioStatus } from './playbackStatus';
import { isLocalCatalogTrack, publishedRecording, runtimeAddressFromTrackId } from '../catalog/trackModel';

/** Public discovery only: never use this enrichment as an access/payment decision. */
export function roomReleaseDetails(roomTrack: TrackInfo | null, tracks: CatalogTrack[]): CatalogTrack | TrackInfo | null {
  if (!roomTrack?.title.trim()) return null;
  const hash = roomTrack.hash?.toLowerCase();
  if (roomTrack.runtimeAddress !== undefined) return publishedRecording(tracks, roomTrack.runtimeAddress, hash) ?? roomSnapshot(roomTrack);
  // Device-only tracks have no publisher. They can still be found locally
  // without inventing a registered artist or a route for money.
  const matches = hash ? tracks.filter(track => track.hash?.toLowerCase() === hash) : [];
  const local = matches.length === 1 ? matches[0] : undefined;
  if (local && local.active !== false && isLocalCatalogTrack(local)) return local;
  return roomSnapshot(roomTrack);
}

// The host can share a description, never an artist manifest or catalog id.
function roomSnapshot(roomTrack: TrackInfo, credit?: CatalogTrack): TrackInfo {
  return {
    title: credit?.title ?? roomTrack.title,
    artist: credit?.artist ?? roomTrack.artist,
    duration: roomTrack.duration,
    updatedAt: roomTrack.updatedAt,
    imageRef: roomTrack.imageRef,
    hash: roomTrack.hash,
    runtimeAddress: roomTrack.runtimeAddress,
    bulletinRef: '',
    description: roomTrack.description,
    accessMode: roomTrack.accessMode,
    priceDot: roomTrack.priceDot,
    personhoodLevel: roomTrack.personhoodLevel
  };
}

/** Only a catalog release can be saved. During a Room switch the guest's
 * solo selection is unrelated, and the host's selection can lead the stream. */
export function listeningRelease(mode: Mode, roomId: string, trackInfo: TrackInfo | null, selectedTrack: CatalogTrack | undefined, tracks: CatalogTrack[]) {
  const roomDetailsTrack = roomId ? roomReleaseDetails(trackInfo, tracks) : null;
  const release = roomDetailsTrack && 'id' in roomDetailsTrack && roomDetailsTrack.active !== false ? roomDetailsTrack : undefined;
  // A runtime can arrive after the host's (possibly abbreviated) credit.
  // Update just the guest's text, keeping the stream's timing and swipe identity.
  const currentTrack = mode === 'listener' && roomId && trackInfo ? roomSnapshot(trackInfo, release) : playbackTrack(mode, trackInfo, selectedTrack);
  if (!roomId) return { currentTrack, roomDetailsTrack, favoriteTrack: mode === 'host' && selectedTrack?.active !== false ? selectedTrack : undefined };
  const matchesPlayer = mode === 'listener' || !selectedTrack || release?.id === selectedTrack.id;
  return { currentTrack, roomDetailsTrack, favoriteTrack: matchesPlayer ? release : undefined };
}

/** Room metadata is a complete snapshot, never a patch over a solo selection. */
export function playbackTrack(mode: Mode, trackInfo: TrackInfo | null, selectedTrack: CatalogTrack | undefined) {
  // Leaving a room restores the local transport before its last remote
  // metadata is cleared. The local selection must own that transition too.
  return mode === 'listener' ? trackInfo : (selectedTrack ?? trackInfo);
}

// The host can select the next song before a room update arrives. Compare
// both identities before attributing either credit to a verified visitor.
export function announcedOnTrack(track: CatalogTrack | TrackInfo | null, visit?: RoomArtist | null) {
  if (!track || !visit || !track.hash || track.hash.toLowerCase() !== visit.hash.toLowerCase()) return null;
  const runtime = 'id' in track ? runtimeAddressFromTrackId(track) : track.runtimeAddress;
  return runtime?.toLowerCase() === visit.runtime.toLowerCase() ? visit : null;
}

/** Change only the displayed credit of this exact recording. Keep the catalog
 * object (including ownership, payment and bookmark identity) untouched. */
export function withRoomCredit<T extends CatalogTrack | TrackInfo | null>(track: T, visit?: RoomArtist | null): T {
  const artist = announcedOnTrack(track, visit);
  return artist && track ? { ...track, artist: artist.name, title: artist.title } : track;
}

export function playbackTrackDetails(
  mode: Mode,
  trackInfo: TrackInfo | null,
  selectedTrack: CatalogTrack | undefined,
  fallback: { accessMode: AccessMode; priceDot: string } = { accessMode: 'human-free', priceDot: '0' }
) {
  const track = playbackTrack(mode, trackInfo, selectedTrack);
  return {
    accessMode: track?.accessMode ?? fallback.accessMode,
    priceDot: track?.priceDot ?? fallback.priceDot,
    description: track?.description
  };
}

export function roomPlaybackPresentation(mode: Mode, status: AudioStatus, socketStatus: SocketStatus) {
  const role = mode === 'host' ? 'Hosting' : 'Room';
  if (socketStatus !== 'online') return { label: `${role} · Reconnecting`, live: false };
  if (status === 'playing') return { label: mode === 'host' ? 'Hosting live' : 'Room live', live: true };
  const detail = playbackStatusLabel(status, mode);
  return { label: detail && detail !== 'Hosting' ? `${role} · ${detail}` : role, live: false };
}
