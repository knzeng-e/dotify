import { exactKeys } from '../shared/nearby-v2.mjs';
import { roomReleaseKey } from './room-track.mjs';
// Public invitation text is optional and ephemeral. Only the room host writes it.
export function roomProfile(value) {
  if (
    !exactKeys(value, ['name', 'introduction']) ||
    typeof value.name !== 'string' ||
    typeof value.introduction !== 'string' ||
    value.name.length > 60 ||
    value.introduction.length > 240
  )
    return null;
  const clean = text =>
    text
      .replace(/\p{Cc}/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  return { name: clean(value.name), introduction: clean(value.introduction) };
}
export function currentRoomArtist(room) {
  const track = room.track;
  const release = roomReleaseKey(track?.runtimeAddress, track?.hash);
  if (!release || !room.hostId) return null;
  const visit = [...(room.lifeMembers?.values() ?? [])].find(
    member => member.socketId && room.listeners.has(member.socketId) && member.artist && roomReleaseKey(member.artist.runtime, member.artist.hash) === release
  );
  return visit?.artist ?? null;
}

export function announcedArtistPresent(room) {
  return currentRoomArtist(room) !== null;
}
