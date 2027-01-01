import type { RoomLineupItem, TrackInfo } from '../../shared/types';

// Only these credits can be shared. The audio and manifest references
// belong to the local player, even while the transport is reconnecting.
export function roomCredits(track: TrackInfo): TrackInfo {
  const { runtimeAddress, title, artist, duration, updatedAt, imageRef, priceDot, description, accessMode, hash, personhoodLevel } = track;
  return { runtimeAddress, title, artist, duration, updatedAt, imageRef, priceDot, description, accessMode, hash, personhoodLevel, bulletinRef: '' };
}

// The server normalizes display fields. Ordered IDs identify the queue the
// host requested, including the empty queue after the last song was played.
export function sameLineup(a: RoomLineupItem[], b: RoomLineupItem[]) {
  return a.length === b.length && a.every(({ trackId }, index) => trackId === b[index]?.trackId);
}
