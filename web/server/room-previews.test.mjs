import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { startSignalingServer } from './signaling.mjs';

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
const search = (socket, schemaVersion = 5, area = world) => request(socket, 'nearby:search', { ...area, schemaVersion, watchId: randomUUID() });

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
  return { server, host, guest, other, roomId };
}

test('browsing a live room sends nothing to its host, even with a request for a retired audio excerpt', async t => {
  const { server, host, guest, other, roomId } = await setup(t);
  assert.equal((await request(host, 'nearby:publish', world)).ok, true);
  const delivered = [];
  host.onAny(event => delivered.push(event));
  const listing = await search(guest);
  assert.equal(listing.results[0].roomId, roomId);
  assert.equal(Object.hasOwn(listing.results[0], 'previewId'), false);
  for (const key of ['audioRef', 'bulletinRef']) assert.equal(Object.hasOwn(listing.results[0], key), false);
  assert.deepEqual(await search(other, 6), { ok: false, code: 'INVALID_AREA' });

  // Exercise the removed event names on real sockets. Round trips on each
  // socket flush queued events without timers or making a guest visible.
  host.emit('preview:publish', { roomId, trackHash: track.hash });
  await search(host);
  const stale = randomUUID();
  guest.emit('preview:start', { roomId, previewId: stale });
  guest.emit('preview:signal', { id: stale, candidate: { candidate: 'candidate:filtered' } });
  guest.emit('preview:playing', { id: stale });
  guest.emit('preview:end', { id: stale });
  await search(guest);
  await search(host);
  assert.equal(server.rooms.get(roomId).listeners.size, 0);
  assert.deepEqual(delivered, []);
  assert.equal((await request(guest, 'room:join', { roomId, displayName: 'Bo' })).ok, true);
  assert.equal(server.rooms.get(roomId).listeners.size, 1);
  assert.equal(
    delivered.some(event => event.startsWith('preview:')),
    false
  );
});
