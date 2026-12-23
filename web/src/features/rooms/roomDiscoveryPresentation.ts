import type { NearbyResult } from './nearbyTypes';

/** The host is listening too, matching the in-room presence counter. */
export function discoveryPresenceCount(room: Pick<NearbyResult, 'listenerCount'>): number | null {
  return typeof room.listenerCount === 'number' && Number.isSafeInteger(room.listenerCount) && room.listenerCount >= 0 ? room.listenerCount + 1 : null;
}

export function discoveryPresenceLabel(room: Pick<NearbyResult, 'listenerCount' | 'presence'>): string {
  const count = discoveryPresenceCount(room);
  return count === null ? `${room.presence.replace(/\u2013/g, '-')} here` : `${count} listening`;
}

// Keep subscription ownership, report identifiers and proximity out of the
// listening surfaces. The radar owns expiry and removes hidden listings.
type ListedRoom = NearbyResult & { scope?: 'nearby' | 'worldwide' };
function liveRoomSummary(room: ListedRoom) {
  return {
    roomId: room.roomId,
    ...(room.scope === 'nearby' ? { scopeLabel: 'Nearby' } : room.scope === 'worldwide' ? { scopeLabel: 'Worldwide' } : {}),
    ...(room.previewId && !room.isFull && room.connection === 'online' ? { previewId: room.previewId } : {}),
    name: room.roomName?.trim() || room.title,
    invitation: room.introduction?.trim(),
    host: room.hostName,
    title: room.title,
    artist: room.artist,
    imageRef: room.imageRef ?? undefined,
    count: discoveryPresenceCount(room),
    presenceLabel: discoveryPresenceLabel(room),
    unavailable: room.connection === 'reconnecting' ? 'Reconnecting' : room.isFull ? 'Full' : null
  };
}

export type LiveRoom = ReturnType<typeof liveRoomSummary>;

// Preserve radar order within each group. A reconnecting host must not
// displace a joinable invitation from the four visible cards.
export function liveRoomSummaries(rooms: ListedRoom[]) {
  return rooms.map(liveRoomSummary).sort((a, b) => Number(!!a.unavailable) - Number(!!b.unavailable));
}
