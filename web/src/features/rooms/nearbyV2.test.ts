import { describe, expect, it } from 'vitest';
import { coarseNearbyCell, nearbyAreasMatch, nearbyCellDistanceKm, parseNearbyCell, validNearbyArea } from '../../../shared/nearby-v2.mjs';
import { safeNearbyReply } from './nearbyTypes';

const area = (latitude: number, longitude: number, radiusKm = 5) => ({ schemaVersion: 2 as const, cell: coarseNearbyCell(latitude, longitude)!, radiusKm });

describe('Nearby v2 privacy geometry', () => {
  it('rejects response extensions and unbounded relative leases', () => {
    const response = { ok: true, schemaVersion: 2, expiresInMs: 30_000, results: [] };
    expect(safeNearbyReply(response, false)).toBe(true);
    expect(safeNearbyReply({ ...response, cell: area(0, 0).cell }, false)).toBe(false);
    expect(safeNearbyReply({ ...response, results: [null] }, false)).toBe(false);
    expect(safeNearbyReply({ ok: true, expiresInMs: 90001 }, true)).toBe(false);
    expect(safeNearbyReply({ ok: true, expiresInMs: NaN }, true)).toBe(false);
  });
  it('v3 accepts only coarse bands and rejects precise locations and disguised values', () => {
    const item = {
      roomId: 'ABC234',
      discoveryId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      expiresInMs: 45000,
      hostName: 'Host',
      title: 'Track',
      artist: 'Artist',
      presence: '1–3',
      isFull: false,
      distanceBand: '0–5 km'
    };
    const response = { ok: true, schemaVersion: 3, expiresInMs: 45000, results: [item] };
    expect(safeNearbyReply(response, false)).toBe(true);
    for (const distanceBand of ['0.7 km', 5, ['0–5 km'], undefined, '45–50 km'])
      expect(safeNearbyReply({ ...response, results: [{ ...item, distanceBand }] }, false)).toBe(false);
    expect(safeNearbyReply({ ...response, results: [{ ...item, distanceBand: null }] }, false)).toBe(true);
    expect(safeNearbyReply({ ...response, results: [{ ...item, cell: area(0, 0).cell }] }, false)).toBe(false);
    expect(safeNearbyReply({ ...response, schemaVersion: '3' }, false)).toBe(false);
    expect(safeNearbyReply({ ...response, schemaVersion: 2 }, false)).toBe(false);
  });
  it('coarsens different fixes to one cell and rejects inaccurate/out-of-world inputs', () => {
    expect(area(0.001, 0.001).cell).toBe(area(0.009, 0.009).cell);
    for (const [lat, lon] of [
      [91, 0],
      [0, 181],
      [NaN, 0],
      [0, Infinity]
    ])
      expect(coarseNearbyCell(lat, lon)).toBeNull();
  });
  it('v4 admits exact counts and immutable covers only, with no arbitrary URL or legacy shape extension', () => {
    const item = {
      roomId: 'ABC234',
      discoveryId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      expiresInMs: 45000,
      hostName: 'Host',
      title: 'Song',
      artist: 'Artist',
      presence: '4–9',
      isFull: false,
      distanceBand: null,
      listenerCount: 4,
      imageRef: 'ipfs://Qmc1s9HahFvSTuKk23KXpToF8PBaJraj5Re8qKMU1Ntxdq/cover/640.webp'
    };
    const reply = { ok: true, schemaVersion: 4, expiresInMs: 45000, results: [item] };
    expect(safeNearbyReply(reply, false)).toBe(true);
    expect(safeNearbyReply({ ...reply, results: [{ ...item, imageRef: null }] }, false)).toBe(true);
    for (const imageRef of [
      'https://tracking.invalid/cover',
      'data:image/svg+xml,test',
      'ipfs://not-a-cid',
      item.imageRef + '?token=secret',
      item.imageRef + '/../manifest'
    ])
      expect(safeNearbyReply({ ...reply, results: [{ ...item, imageRef }] }, false)).toBe(false);
    for (const listenerCount of [-1, 1.5, 10001, NaN, '4']) expect(safeNearbyReply({ ...reply, results: [{ ...item, listenerCount }] }, false)).toBe(false);
    expect(safeNearbyReply({ ...reply, schemaVersion: 3 }, false)).toBe(false);
  });
  it('rejects unknown fields, lists, old/mixed scales and unsupported radius values', () => {
    const good = area(0, 0);
    expect(validNearbyArea(good)).toBe(true);
    for (const radiusKm of [2, 0, -5, 43, 5.5, Infinity, NaN, '5']) expect(validNearbyArea({ ...good, radiusKm })).toBe(false);
    expect(validNearbyArea({ ...good, position: [0, 0] })).toBe(false);
    expect(validNearbyArea({ ...good, areaCells: [good.cell] })).toBe(false);
    expect(validNearbyArea({ ...good, cell: 'dotify-nearby-v1:1800:1:2' })).toBe(false);
    for (const cell of ['n2:9000:0', 'n2:0:100', 'n2:4500:18000', 'n2:01:1', 'n2:-1:1']) expect(parseNearbyCell(cell)).toBeNull();
  });
  it('crosses cell boundaries without widening host consent', () => {
    expect(nearbyAreasMatch(area(0.0199, 0), area(0.0201, 0))).toBe(true);
    expect(nearbyAreasMatch(area(0, 0, 5), area(0.1, 0, 25))).toBe(false);
    expect(nearbyAreasMatch(area(0, 0, 25), area(0.1, 0, 5))).toBe(false);
    expect(nearbyAreasMatch(area(0, 0, 25), area(0.1, 0, 25))).toBe(true);
  });
  it('handles dateline, high latitude and poles without Mercator distortion', () => {
    expect(nearbyAreasMatch(area(0, 179.999), area(0, -179.999))).toBe(true);
    expect(nearbyAreasMatch(area(80, 20), area(80, 20.05))).toBe(true);
    expect(nearbyAreasMatch(area(80, 20), area(80, 21))).toBe(false);
    expect(nearbyAreasMatch(area(90, 180), area(90, -180))).toBe(true);
    expect(nearbyCellDistanceKm(area(-90, 0).cell, area(90, 0).cell)).toBeGreaterThan(19_000);
  });
});

it('v5 accepts only bounded invitation data and a sequenced server artist flag', () => {
  const item = {
    roomId: 'ABC234',
    discoveryId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    expiresInMs: 45_000,
    hostName: 'Host',
    title: 'Track',
    artist: 'Artist',
    presence: '1–3',
    isFull: false,
    distanceBand: null,
    listenerCount: 1,
    imageRef: null,
    roomName: 'Escale',
    introduction: '',
    artistPresent: true,
    connection: 'online'
  };
  const reply = { ok: true, schemaVersion: 5, sequence: 1, expiresInMs: 45_000, results: [item] };
  const v6 = (patch: object) => ({ ...reply, schemaVersion: 6, results: [{ ...item, ...patch }] });
  const previewId = '11111111-1111-1111-1111-111111111111';
  expect(safeNearbyReply(v6({ previewId }), false)).toBe(true);
  expect(safeNearbyReply(v6({ previewId: null }), false)).toBe(true);
  expect(safeNearbyReply({ ...v6({ previewId }), schemaVersion: 5 }, false)).toBe(false);
  for (const fields of [{}, { previewId: 'invalid' }, { previewId, isFull: true }, { previewId, connection: 'reconnecting' }, { previewId, audioRef: 'x' }])
    expect(safeNearbyReply(v6(fields), false)).toBe(false);
  expect(safeNearbyReply(reply, false)).toBe(true);
  for (const sequence of [undefined, 0, -1, 1.5, Infinity, '1']) expect(safeNearbyReply({ ...reply, sequence }, false)).toBe(false);
  for (const patch of [
    { roomName: 'a'.repeat(61) },
    { introduction: 'a'.repeat(241) },
    { artistPresent: 'true' },
    { connection: 'unverified' },
    { wallet: 'secret' },
    { cell: area(0, 0).cell }
  ])
    expect(safeNearbyReply({ ...reply, results: [{ ...item, ...patch }] }, false)).toBe(false);
  expect(safeNearbyReply({ ...reply, schemaVersion: 4 }, false)).toBe(false);
});
