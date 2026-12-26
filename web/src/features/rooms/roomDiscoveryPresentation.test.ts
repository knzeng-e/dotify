import { expect, it } from 'vitest';
import type { NearbyResult } from './nearbyTypes';
import { listeningSlides, liveRoomSummaries } from './roomDiscoveryPresentation';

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

it('puts the local session in the same sequence without duplicating a listing or borrowing its track or offer', () => {
  const listing = {
    ...room,
    roomName: 'Les veillées',
    introduction: 'La nuit ensemble',
    previewId: 'offer',
    artistPresent: true,
    connection: 'online' as const
  };
  const invitations = liveRoomSummaries([listing, { ...room, roomId: 'ABC235' }]);
  const current = { id: room.roomId, track: { title: 'Les nuits', artist: 'Jo' }, host: 'Ada', hosting: false, people: 2, artistPresent: false, listing };
  const result = listeningSlides(invitations, current);
  expect(result.map(entry => entry.roomId)).toEqual([room.roomId, 'ABC235']);
  expect(result[0]).toMatchObject({
    title: 'Les nuits',
    artist: 'Jo',
    name: listing.roomName,
    invitation: listing.introduction,
    count: 2,
    artistPresent: false,
    unavailable: null
  });
  expect(result[0]).not.toHaveProperty('previewId');
  expect(listeningSlides(invitations)).toBe(invitations);
  expect(invitations[0]).not.toHaveProperty('previewId');
});

it('keeps a private return slide local, even while reconnecting, and ignores an unrelated public profile', () => {
  const invitations = liveRoomSummaries([room]);
  const slides = listeningSlides(invitations, {
    id: 'PRIVATE',
    track: null,
    host: null,
    hosting: true,
    people: null,
    artistPresent: false,
    listing: { ...room, roomName: 'Unrelated' }
  });
  expect(slides[0]).toMatchObject({ name: 'Listening together', presenceLabel: 'Reconnecting', unavailable: null });
  expect(invitations).toHaveLength(1);
  expect(invitations[0].roomId).toBe(room.roomId);
});
