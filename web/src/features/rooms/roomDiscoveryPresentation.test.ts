import { expect, it } from 'vitest';
import type { NearbyResult } from './nearbyTypes';
import { liveRoomSummaries } from './roomDiscoveryPresentation';

const room: NearbyResult = {
  roomId: 'ABC234',
  discoveryId: '00000000-0000-4000-8000-000000000001',
  expiresInMs: 12000,
  distanceBand: '0–5 km',
  hostName: 'Aya',
  title: 'Marée haute',
  artist: 'Léna M.',
  presence: '1–3',
  isFull: false
};

it('keeps the room identity separate from the track and drops discovery-only state', () => {
  const result = { ...room, roomName: 'Soleil de minuit', introduction: 'Un dernier rayon', listenerCount: 2, owner: {} };
  expect(liveRoomSummaries([result])[0]).toEqual({
    roomId: room.roomId,
    name: result.roomName,
    invitation: result.introduction,
    host: room.hostName,
    title: room.title,
    artist: room.artist,
    count: 3,
    presenceLabel: '3 listening',
    unavailable: null,
    imageRef: undefined
  });
});

it('keeps older presence estimates approximate and falls back to the track for unnamed rooms', () => {
  expect(liveRoomSummaries([room])[0]).toMatchObject({ count: null, presenceLabel: '1-3 here', name: room.title });
});

it('keeps unavailable rooms out of the invitation and counts a solo host once', () => {
  const summaries = liveRoomSummaries([
    { ...room, isFull: true },
    { ...room, connection: 'reconnecting' },
    { ...room, listenerCount: 0 }
  ]);
  expect(summaries.map(item => item.unavailable)).toEqual([null, 'Full', 'Reconnecting']);
  expect(summaries[0].count).toBe(1);
});

it('labels consented discovery scopes without exposing distance or discovery ids', () => {
  const summaries = liveRoomSummaries([
    { ...room, scope: 'nearby' },
    { ...room, scope: 'worldwide' }
  ]);
  expect(summaries.map(r => r.scopeLabel)).toEqual(['Nearby', 'Worldwide']);
  for (const entry of summaries) {
    expect(entry).not.toHaveProperty('distanceBand');
    expect(entry).not.toHaveProperty('discoveryId');
  }
});
