import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { startSignalingServer } from './signaling.mjs';
import { createRoomPreviews } from './room-previews.mjs';
import { PREVIEW_MS, PREVIEW_SETUP_MS } from '../shared/room-preview.mjs';
import { coarseNearbyCell } from '../shared/nearby-v2.mjs';

const world = { schemaVersion: 2, worldwide: true };
const track = { hash: 'song-a', title: 'Song', artist: 'Artist', accessMode: 'classic', audioRef: 'private', bulletinRef: 'private' };
const request = (socket, event, data) => socket.timeout(2000).emitWithAck(event, data);
const next = (socket, event) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Expected ' + event)), 2500);
    socket.once(event, payload => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
const search = (socket, schemaVersion = 6, area = world) => request(socket, 'nearby:search', { ...area, schemaVersion, watchId: randomUUID() });
const offer = { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=sendonly\r\n' };
const answer = { type: 'answer', sdp: offer.sdp.replace('sendonly', 'recvonly') };

async function setup(t) {
  const server = startSignalingServer({
    port: 0,
    host: '127.0.0.1',
    maxListenersPerRoom: 2,
    turnCapabilitySecret: 'test-preview-secret-longer-than-thirty-two-characters',
    logger: () => {}
  });
  const port = await server.listen();
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await server.close();
  });
  async function client() {
    const socket = io('http://127.0.0.1:' + port, { transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    await next(socket, 'connect');
    return socket;
  }
  const [host, guest, other] = await Promise.all([client(), client(), client()]);
  const { roomId } = await request(host, 'room:create', { track });
  host.emit('player:state', { playing: true });
  const publish = (socket = host, trackHash = track.hash) => request(socket, 'preview:publish', { roomId, trackHash });
  const start = (socket, previewId) => request(socket, 'preview:start', { roomId, previewId });
  async function open() {
    assert.equal((await request(host, 'nearby:publish', world)).ok, true);
    const { previewId } = await publish();
    const response = await search(guest);
    assert.ok(previewId);
    assert.equal(response.results[0].previewId, previewId);
    return previewId;
  }
  return { server, host, guest, other, roomId, publish, start, open, client };
}

test('only an actual, matching v6 discovery can pair, with no membership, private material, or relay grant', async t => {
  const { host, guest, other, server, roomId, publish, start } = await setup(t);
  assert.equal((await publish()).ok, false);
  await request(host, 'nearby:publish', world);
  assert.equal((await publish(guest)).ok, false);
  assert.equal((await publish(host, 'wrong')).ok, false);
  const legacy = await search(other, 5);
  assert.ok(!Object.hasOwn(legacy.results[0], 'previewId'));
  const watchId = randomUUID();
  const before = await request(guest, 'nearby:search', { schemaVersion: 6, worldwide: true, watchId });
  assert.equal(before.results[0].previewId, null);
  const updated = next(guest, 'nearby:updated');
  const { previewId } = await publish();
  const result = (await updated).reply.results[0];
  assert.equal(result.previewId, previewId);
  assert.doesNotMatch(JSON.stringify(result), /private|song-a|audioRef|bulletinRef/);
  assert.equal((await start(other, previewId)).ok, false);
  assert.equal((await start(guest, randomUUID())).ok, false);
  const requested = next(host, 'preview:request');
  const { id } = await start(guest, previewId);
  assert.deepEqual(await requested, { id, previewId });
  assert.equal((await start(guest, previewId)).ok, false);
  assert.equal(server.rooms.get(roomId).listeners.size, 0);
  assert.equal((await request(guest, 'room:turn-capability', {})).code, 'ROOM_MEMBERSHIP_REQUIRED');
  assert.equal((await request(guest, 'room:profile:get', {})).ok, false);
  const incoming = next(guest, 'preview:signal');
  other.emit('preview:end', { id });
  other.emit('preview:signal', { id, description: offer });
  guest.emit('preview:signal', { id, description: answer });
  host.emit('preview:signal', { id, description: offer });
  assert.deepEqual(await incoming, { id, description: offer });
  const back = next(host, 'preview:signal');
  guest.emit('preview:signal', { id, description: answer });
  assert.deepEqual(await back, { id, description: answer });
  const ended = next(host, 'preview:end');
  guest.emit('nearby:unwatch', { watchId });
  assert.deepEqual(await ended, { id });
  assert.equal((await start(guest, previewId)).ok, false);
});

test('an opted-in nearby room cannot be sampled from a worldwide watch or outside its radius', async t => {
  const { host, guest, other, publish, start } = await setup(t);
  const area = { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 5 };
  await request(host, 'nearby:publish', area);
  const { previewId } = await publish();
  await search(other);
  await search(other, 6, { ...area, cell: coarseNearbyCell(30, 12) });
  assert.equal((await start(other, previewId)).ok, false);
  await search(guest, 6, area);
  const { id } = await start(guest, previewId);
  assert.ok(id);
  const ended = next(guest, 'preview:end');
  await request(host, 'nearby:off', {});
  assert.deepEqual(await ended, { id });
  assert.equal((await start(guest, previewId)).ok, false);
});

test('refreshing the same range keeps consent, widening it withdraws live audio', async t => {
  const { host, guest, publish, start } = await setup(t);
  const area = { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 5 };
  await request(host, 'nearby:publish', area);
  const { previewId } = await publish();
  await request(host, 'nearby:publish', area);
  await search(guest, 6, area);
  const { id } = await start(guest, previewId);
  assert.ok(id);
  const ended = next(guest, 'preview:end');
  await request(host, 'nearby:publish', { ...area, radiusKm: 10 });
  assert.deepEqual(await ended, { id });
  assert.equal((await start(guest, previewId)).ok, false);
});

for (const reason of ['stop', 'pause', 'track', 'hold', 'disconnect', 'join', 'non-audio']) {
  test('preview closes on ' + reason, async t => {
    const { host, guest, open, roomId, publish, start } = await setup(t);
    const previewId = await open();
    const { id } = await start(guest, previewId);
    assert.ok(id);
    const ended = next(guest, 'preview:end');
    if (reason === 'stop') await publish(host, null);
    if (reason === 'pause') host.emit('player:state', { playing: false });
    if (reason === 'hold') {
      assert.equal((await request(host, 'nearby:hold', {})).ok, true);
      assert.equal((await publish()).ok, false);
    }
    if (reason === 'track') host.emit('room:track', { ...track, hash: 'song-b' });
    if (reason === 'disconnect') host.disconnect();
    if (reason === 'join') assert.equal((await request(guest, 'room:join', { roomId, displayName: 'Now here' })).ok, true);
    if (reason === 'non-audio') host.emit('preview:signal', { id, description: { ...offer, sdp: offer.sdp + 'm=video 9 UDP/TLS/RTP/SAVPF 111\r\n' } });
    assert.deepEqual(await ended, { id });
    if (reason !== 'non-audio') assert.equal((await start(guest, previewId)).ok, false);
  });
}

test('real listeners have priority over the bounded preview peers', async t => {
  const { open, guest, other, client, roomId, start } = await setup(t);
  const id = await open();
  const member = await client();
  await search(other);
  await search(member);
  assert.ok((await start(guest, id)).ok);
  assert.ok((await start(other, id)).ok);
  assert.equal((await start(member, id)).code, 'BUSY');
  const ended = next(guest, 'preview:end');
  assert.ok((await request(member, 'room:join', { roomId, displayName: 'Here' })).ok);
  await ended;
  assert.equal((await start(guest, id)).code, 'BUSY');
  assert.equal((await start(member, id)).ok, false);
});

test('the setup deadline and one playing deadline cannot be extended by repeated notices', () => {
  let now = 0;
  const handlers = new Map();
  const socket = id => ({ id, connected: true, data: {}, on: (key, fn) => handlers.set(id + key, fn), emit: () => {} });
  const listener = socket('l'),
    host = socket('h');
  const ended = [];
  host.emit = (key, payload) => {
    if (key === 'preview:end') ended.push(payload.id);
  };
  const service = createRoomPreviews({
    rooms: new Map([['ABCDEF', { hostId: 'h', listeners: new Map() }]]),
    nearby: { allowPreviewRequest: () => true, canPreview: () => true },
    getSocket: () => host,
    maxListeners: 1,
    now: () => now
  });
  service.register(host);
  service.register(listener);
  let id;
  const start = () =>
    handlers.get('lpreview:start')({ roomId: 'ABCDEF', previewId: 'p' }, reply => {
      id = reply.id;
    });
  start();
  now += PREVIEW_SETUP_MS;
  service.prune();
  assert.deepEqual(ended, [id]);
  start();
  handlers.get('hpreview:signal')({ id, description: offer });
  handlers.get('lpreview:signal')({ id, description: answer });
  handlers.get('hpreview:playing')({ id });
  now += PREVIEW_MS - 1;
  handlers.get('hpreview:playing')({ id });
  service.prune();
  assert.equal(ended.length, 1);
  now++;
  service.prune();
  assert.equal(ended[1], id);
  service.close();
});
