// Integration tests for the Dotify signaling server (Ticket 04).
// Run with: npm run test:signal
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { SIGNAL_LIMITS, boundedDescription, boundedCandidate } from './signaling-boundaries.mjs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Fetch as EngineFetch } from 'engine.io-client';
import { io as ioClient } from 'socket.io-client';
import { isSignalingOriginAllowed, readConfigFromEnv, startSignalingServer } from './signaling.mjs';
import { projectSignalingEvent } from './signaling-log.mjs';
import { coarseNearbyCell } from '../shared/nearby-v2.mjs';
import {
  clientKey,
  createWindowLimiter,
  sanitizeText,
  normalizeRoomId,
  sanitizeAddress,
  sanitizeChatText,
  sanitizeReactionEmoji,
  sanitizeTrack,
  sanitizeTrackHash,
  sanitizePlayerState,
  snapshotPlayerState
} from './signaling-utils.mjs';

let server;
let port;
let clients;
const turnCapabilitySecret = 'room-capability-secret-with-at-least-32-bytes';

function connectClient() {
  const client = ioClient(`http://127.0.0.1:${port}`, { transports: ['websocket'] });
  clients.push(client);
  return client;
}

function connectFetchClient() {
  const client = ioClient(`http://127.0.0.1:${port}`, {
    transports: [EngineFetch],
    upgrade: false
  });
  clients.push(client);
  return client;
}

function once(socket, event) {
  return new Promise(resolve => socket.once(event, resolve));
}

function emitAck(socket, event, payload) {
  return new Promise(resolve => socket.emit(event, payload, resolve));
}

async function createRoom(hostSocket, payload = {}) {
  await once(hostSocket, 'connect');
  return emitAck(hostSocket, 'room:create', { displayName: 'Host', ...payload });
}

beforeEach(async () => {
  server = startSignalingServer({
    port: 0,
    host: '127.0.0.1',
    maxListenersPerRoom: 2,
    turnCapabilitySecret,
    sweepIntervalMs: 40,
    logger: () => {}
  });
  port = await server.listen();
  clients = [];
});

afterEach(async () => {
  for (const client of clients) client.disconnect();
  await server.close();
});

describe('signaling server', () => {
  it('reads native missing-origin allowance from env without widening origins', () => {
    const config = readConfigFromEnv({
      SIGNAL_ORIGINS: 'https://dotify.example',
      SIGNAL_ALLOW_MISSING_ORIGIN: 'true'
    });

    assert.deepEqual(config.origins, ['https://dotify.example']);
    assert.equal(config.allowMissingOrigin, true);
    assert.equal(isSignalingOriginAllowed(undefined, config), true);
    assert.equal(isSignalingOriginAllowed('', config), true);
    assert.equal(isSignalingOriginAllowed('null', config), false);
    assert.equal(isSignalingOriginAllowed('https://evil.example', config), false);
    assert.equal(isSignalingOriginAllowed('https://dotify.example', config), true);
  });

  it('creates a room and lets a listener join by code without any credential', async () => {
    const host = connectClient();
    const created = await createRoom(host, { hostAddress: '0x1111111111111111111111111111111111111111', track: { title: 'Night Drive', artist: 'Ada' } });
    assert.equal(created.ok, true);
    assert.match(created.roomId, /^[A-Z2-9]{6}$/);
    assert.equal(typeof created.hostResumeToken, 'string');
    assert.ok(created.hostResumeToken.length >= 32);

    const listener = connectClient();
    await once(listener, 'connect');
    const joined = await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    assert.equal(joined.ok, true);
    assert.equal(joined.hostName, 'Host');
    assert.equal(joined.listenerCount, 1);
    assert.equal(joined.playbackMode, 'full');
    assert.equal(joined.track.title, 'Night Drive');
    assert.equal(joined.hostResumeToken, undefined);
  });

  for (const nearbyEnabled of [false, true]) {
    it(`never globally enumerates rooms with Nearby ${nearbyEnabled ? 'enabled' : 'disabled'}, while direct links keep working`, async () => {
      await server.close();
      server = startSignalingServer({ port: 0, host: '127.0.0.1', nearbyEnabled, logger: () => {} });
      port = await server.listen();
      const observer = connectClient();
      const updates = [];
      observer.on('rooms:updated', value => updates.push(value));
      await once(observer, 'connect');
      const host = connectClient();
      const created = await createRoom(host, { track: { title: 'Private listening moment', artist: 'Ada' } });
      const list = () => new Promise(resolve => observer.emit('rooms:list', resolve));
      assert.deepEqual(await list(), []);
      const area = { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 5 };
      if (nearbyEnabled) assert.deepEqual((await emitAck(observer, 'nearby:search', area)).results, []);
      const published = await emitAck(host, 'nearby:publish', area);
      assert.equal(published.ok, nearbyEnabled);
      if (nearbyEnabled) {
        const found = await emitAck(observer, 'nearby:search', area);
        assert.equal(found.results.length, 1);
        assert.equal(found.results[0].roomId, created.roomId);
        const outside = { ...area, cell: coarseNearbyCell(40, 0) };
        assert.deepEqual((await emitAck(observer, 'nearby:search', outside)).results, []);
      } else assert.equal(published.code, 'DISABLED');
      assert.deepEqual(await list(), []);
      const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
      assert.deepEqual(status.rooms, []);
      assert.equal(JSON.stringify(status).includes(created.roomId), false);
      assert.equal(JSON.stringify(status).includes('Private listening moment'), false);
      const joined = await emitAck(observer, 'room:join', { roomId: created.roomId });
      assert.equal(joined.ok, true);
      assert.equal(joined.track.title, 'Private listening moment');
      if (nearbyEnabled) {
        assert.equal((await emitAck(host, 'nearby:off', {})).ok, true);
        assert.deepEqual((await emitAck(observer, 'nearby:search', area)).results, []);
        const other = connectClient();
        await once(other, 'connect');
        assert.equal((await emitAck(other, 'room:join', { roomId: created.roomId })).ok, true);
      }
      assert.deepEqual(await list(), []);
      assert.ok(updates.length > 0);
      assert.ok(updates.every(value => Array.isArray(value) && value.length === 0));
    });
  }

  const nearby = { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 5 };
  const worldwide = { schemaVersion: 2, worldwide: true };
  for (const [scope, area] of Object.entries({ nearby, worldwide })) {
    it(`only the authenticated host can retain or withdraw a ${scope} listing on reconnect`, async () => {
      const host = connectClient();
      const { roomId, hostResumeToken } = await createRoom(host);
      const observer = connectClient();
      await once(observer, 'connect');
      assert.equal((await emitAck(host, 'nearby:publish', area)).ok, true);
      const [initial] = (await emitAck(observer, 'nearby:search', area)).results;
      assert.equal((await emitAck(observer, 'room:resume', { roomId, hostResumeToken })).code, 'HOST_ALREADY_CONNECTED');
      const disconnected = once(server.io.sockets.sockets.get(host.id), 'disconnect');
      host.disconnect();
      await disconnected;
      const spoof = await emitAck(observer, 'room:resume', { roomId, hostResumeToken: 'invalid'.repeat(6) });
      assert.equal(spoof.code, 'INVALID_HOST_RESUME_TOKEN');
      assert.deepEqual(await emitAck(observer, 'nearby:off', {}), { ok: false, code: 'HOST_REQUIRED' });
      assert.deepEqual((await emitAck(observer, 'nearby:search', area)).results, []);
      const watch = { ...area, schemaVersion: 5, watchId: randomUUID() };
      assert.equal((await emitAck(observer, 'nearby:search', watch)).results[0].connection, 'reconnecting');

      const returning = connectClient();
      await once(returning, 'connect');
      const response = await emitAck(returning, 'room:resume', { roomId, hostResumeToken, resumeDiscovery: scope });
      assert.equal(response.ok, true);
      assert.equal(response.resumedDiscovery, scope);
      assert.doesNotMatch(JSON.stringify(response), /hostResumeToken|cell|radiusKm|discoveryId/);
      const [retained] = (await emitAck(observer, 'nearby:search', watch)).results;
      assert.equal(retained.connection, 'online');
      assert.equal(retained.discoveryId, initial.discoveryId);
      assert.equal((await emitAck(observer, 'nearby:search', area)).results[0].roomId, roomId);
      assert.deepEqual(await new Promise(resolve => observer.emit('rooms:list', resolve)), []);
      assert.equal((await emitAck(observer, 'room:join', { roomId })).ok, true);
      assert.deepEqual(await emitAck(observer, 'nearby:off', {}), { ok: false, code: 'HOST_REQUIRED' });
      assert.deepEqual(await emitAck(returning, 'nearby:off', {}), { ok: true });
      assert.deepEqual(await emitAck(returning, 'nearby:off', {}), { ok: true });
    });
  }

  for (const [reason, area, extra] of [
    ['missing', nearby, {}],
    ['missing for Worldwide', worldwide, {}],
    ['malformed', nearby, { resumeDiscovery: ['nearby'] }],
    ['accompanied by extra fields', nearby, { resumeDiscovery: 'nearby', radiusKm: 42 }],
    ['switched to Worldwide', nearby, { resumeDiscovery: 'worldwide' }],
    ['switched to Nearby', worldwide, { resumeDiscovery: 'nearby' }]
  ]) {
    it(`resumes the Room privately when discovery consent is ${reason}`, async () => {
      const host = connectClient();
      const { roomId, hostResumeToken } = await createRoom(host);
      assert.equal((await emitAck(host, 'nearby:publish', area)).ok, true);
      assert.equal((await emitAck(host, 'nearby:hold', {})).ok, true);
      const disconnected = once(server.io.sockets.sockets.get(host.id), 'disconnect');
      host.disconnect();
      await disconnected;
      const returning = connectClient();
      await once(returning, 'connect');
      const resumed = await emitAck(returning, 'room:resume', { roomId, hostResumeToken, ...extra });
      assert.equal(resumed.ok, true);
      assert.equal(Object.hasOwn(resumed, 'resumedDiscovery'), false);
      returning.emit('host:heartbeat');
      assert.equal((await emitAck(returning, 'nearby:hold', {})).ok, false);
      const observer = connectClient();
      await once(observer, 'connect');
      for (const query of [nearby, worldwide]) {
        for (const schemaVersion of [2, 3, 4, 5]) {
          const search = { ...query, schemaVersion, ...(schemaVersion === 5 ? { watchId: randomUUID() } : {}) };
          assert.deepEqual((await emitAck(observer, 'nearby:search', search)).results, []);
        }
      }
      assert.equal((await emitAck(observer, 'room:join', { roomId })).ok, true);
    });
  }

  it('issues relay proof only to current room participants', async () => {
    const outsider = connectClient();
    await once(outsider, 'connect');
    const rejected = await emitAck(outsider, 'room:turn-capability', {});
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, 'ROOM_MEMBERSHIP_REQUIRED');

    const host = connectClient();
    const created = await createRoom(host);
    const granted = await emitAck(host, 'room:turn-capability', {});
    assert.equal(granted.ok, true);
    assert.ok(granted.expiresAt > Date.now());

    const [encodedPayload, encodedSignature] = granted.capability.split('.');
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    const expectedSignature = createHmac('sha256', turnCapabilitySecret).update(encodedPayload).digest('base64url');
    assert.equal(encodedSignature, expectedSignature);
    assert.equal(payload.aud, 'dotify-turn');
    assert.equal(payload.roomId, created.roomId);
    assert.equal(payload.participantId, host.id);
    assert.equal(payload.role, 'host');
    assert.ok(payload.exp - payload.iat <= 5 * 60);
  });

  it('keeps a Product-style Fetch polling host connected without a WebSocket upgrade', async () => {
    const host = connectFetchClient();
    const created = await createRoom(host, { track: { title: 'Mobile room', artist: 'Ada' } });

    assert.equal(created.ok, true);
    assert.equal(host.io.engine.transport.name, 'polling');
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(host.connected, true);
    assert.equal(host.io.engine.transport.name, 'polling');
    assert.equal(server.rooms.get(created.roomId).hostId, host.id);
  });

  it('keeps room identities private while direct-code guests receive protected playback metadata', async () => {
    const host = connectClient();
    const created = await createRoom(host, {
      hostAddress: '0xAbCd00000000000000000000000000000000Ef12',
      track: { title: 'Aurora', artist: 'Ada', accessMode: 'classic' }
    });
    const body = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.deepEqual(body.rooms, []);
    assert.equal(JSON.stringify(body).includes(created.roomId), false);
    assert.equal(JSON.stringify(body).includes('0xAbCd00000000000000000000000000000000Ef12'), false);
    assert.equal(JSON.stringify(body).includes(created.hostResumeToken), false);

    const guest = connectClient();
    await once(guest, 'connect');
    const joined = await emitAck(guest, 'room:join', { roomId: created.roomId });
    assert.equal(joined.ok, true);
    assert.equal(joined.track.accessMode, 'classic');
    assert.equal(joined.hostAddress, undefined);
    assert.equal(joined.playbackMode, 'full');
    assert.ok(joined.expiresAt > Date.now());
    assert.equal(joined.hostResumeToken, undefined);
  });

  it('keeps source and manifest refs out of public summaries, join replies, and track broadcasts', async () => {
    const sourceRef = 'dotify:enc:ipfs://private-source-cid';
    const metadataRef = 'ipfs://manifest-that-reveals-source';
    const bulletinRef = 'bulletin://rights-manifest';
    const host = connectClient();
    const created = await createRoom(host, {
      track: { title: 'Source protected', artist: 'Ada', audioRef: sourceRef, metadataRef, bulletinRef, accessMode: 'free' }
    });

    const publicObserver = connectClient();
    const rooms = await once(publicObserver, 'rooms:updated');
    assert.deepEqual(rooms, [], 'connecting without a bounded search never enumerates rooms');
    assert.equal(JSON.stringify(rooms).includes(sourceRef), false);
    assert.equal(JSON.stringify(rooms).includes(metadataRef), false);
    assert.equal(JSON.stringify(rooms).includes(bulletinRef), false);

    const listener = connectClient();
    await once(listener, 'connect');
    const joined = await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });
    assert.equal(joined.track.accessMode, 'free');
    assert.equal(joined.track.audioRef, undefined);
    assert.equal(joined.track.metadataRef, undefined);
    assert.equal(joined.track.bulletinRef, '');
    assert.equal(JSON.stringify(joined).includes(sourceRef), false);

    const nextSourceRef = 'dotify:enc:ipfs://another-private-source';
    const trackChanged = once(listener, 'room:track');
    host.emit('room:track', {
      title: 'Next source',
      artist: 'Ada',
      audioRef: nextSourceRef,
      metadataRef: 'ipfs://next-manifest',
      bulletinRef: 'bulletin://next-rights',
      accessMode: 'classic'
    });
    const broadcastTrack = await trackChanged;
    assert.equal(broadcastTrack.accessMode, 'classic');
    assert.equal(broadcastTrack.audioRef, undefined);
    assert.equal(broadcastTrack.metadataRef, undefined);
    assert.equal(broadcastTrack.bulletinRef, '');
    assert.equal(JSON.stringify(broadcastTrack).includes(nextSourceRef), false);

    const res = await fetch(`http://127.0.0.1:${port}/status`);
    const body = await res.json();
    assert.equal(JSON.stringify(body).includes('private-source'), false);
  });

  it('exposes counts and non-secret configuration on the health endpoint', async () => {
    const host = connectClient();
    await createRoom(host, { track: { title: 'Night Drive', artist: 'Ada' } });

    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await res.json();

    assert.equal(body.ok, true);
    assert.equal(typeof body.uptimeSeconds, 'number');
    assert.equal(body.rooms, 1);
    assert.equal(body.listeners, 0);
    assert.equal(body.soloListeners, 0);
    assert.equal(body.allowedOrigins, '*');
    assert.equal(body.turnCapabilityConfigured, true);
    assert.equal(typeof body.roomTtlMs, 'number');
    assert.equal(typeof body.hostHeartbeatTimeoutMs, 'number');
    assert.equal(body.maxListenersPerRoom, 2);
  });

  it('aggregates active solo listeners by track and removes stale declarations', async () => {
    const trackHash = `0x${'ab'.repeat(32)}`;
    const observer = connectClient();
    const first = connectClient();
    const second = connectClient();
    await Promise.all([once(observer, 'connect'), once(first, 'connect'), once(second, 'connect')]);

    const firstUpdate = once(observer, 'presence:solo:updated');
    first.emit('presence:solo', { trackHash });
    assert.deepEqual(await firstUpdate, { [trackHash]: 1 });

    const secondUpdate = once(observer, 'presence:solo:updated');
    second.emit('presence:solo', { trackHash: trackHash.toUpperCase().replace('0X', '0x') });
    assert.deepEqual(await secondUpdate, { [trackHash]: 2 });

    const disconnectedUpdate = once(observer, 'presence:solo:updated');
    second.disconnect();
    assert.deepEqual(await disconnectedUpdate, { [trackHash]: 1 });

    const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.deepEqual(status.soloListeningByTrackHash, { [trackHash]: 1 });

    // Becoming a room host clears the same socket's solo declaration. One
    // socket cannot inflate both sides of the combined listening total.
    const roomTransition = once(observer, 'presence:solo:updated');
    const created = await emitAck(first, 'room:create', { displayName: 'Host', track: { title: 'Night Drive', artist: 'Ada', hash: trackHash } });
    assert.equal(created.ok, true);
    assert.deepEqual(await roomTransition, {});
    assert.equal(server.soloPresenceBySocket.size, 0);
  });

  it('honors preview playback mode at room creation', async () => {
    const host = connectClient();
    const created = await createRoom(host, {
      playbackMode: 'preview',
      track: { title: 'Preview locked', artist: 'Ada', accessMode: 'classic' }
    });

    const listener = connectClient();
    await once(listener, 'connect');
    const joined = await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });
    assert.equal(joined.playbackMode, 'preview');

    const res = await fetch(`http://127.0.0.1:${port}/status`);
    const body = await res.json();
    assert.deepEqual(body.rooms, []);
    assert.equal(server.rooms.get(created.roomId).playbackMode, 'preview');
  });

  it('allows observed Product HTTPS origins and omits CORS headers for unrelated origins', async () => {
    const productIframeOrigin = 'https://dotify-test01.app.dev-dot.li';
    const productDotIframeOrigin = 'https://dotify-test01.app.dot.li';
    const productMobileOrigin = 'https://dotify-test01.dot';
    const productMobileNativeOrigin = 'polkadot://dotify-test01.dot';
    await server.close();
    server = startSignalingServer({
      port: 0,
      host: '127.0.0.1',
      origins: ['https://dotify.example', productIframeOrigin, productDotIframeOrigin, productMobileOrigin, productMobileNativeOrigin],
      logger: () => {}
    });
    port = await server.listen();

    const denied = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { origin: 'https://evil.example' }
    });
    assert.equal(denied.headers.get('access-control-allow-origin'), null);

    const allowed = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { origin: productIframeOrigin }
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), productIframeOrigin);

    const mobileAllowed = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { origin: productMobileOrigin }
    });
    assert.equal(mobileAllowed.headers.get('access-control-allow-origin'), productMobileOrigin);

    const mobileNativeAllowed = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { origin: productMobileNativeOrigin }
    });
    assert.equal(mobileNativeAllowed.headers.get('access-control-allow-origin'), productMobileNativeOrigin);

    const dotIframeAllowed = await fetch(`http://127.0.0.1:${port}/status`, {
      headers: { origin: productDotIframeOrigin }
    });
    assert.equal(dotIframeAllowed.headers.get('access-control-allow-origin'), productDotIframeOrigin);

    const productHost = ioClient(`http://127.0.0.1:${port}`, {
      transports: ['polling'],
      extraHeaders: { origin: productDotIframeOrigin }
    });
    clients.push(productHost);
    await once(productHost, 'connect');
    assert.equal(productHost.connected, true);
  });

  it('does not emit an undefined CORS header when missing-Origin native mode is enabled', async () => {
    await server.close();
    server = startSignalingServer({
      port: 0,
      host: '127.0.0.1',
      origins: ['https://dotify.example'],
      allowMissingOrigin: true,
      logger: () => {}
    });
    port = await server.listen();

    const health = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await health.json();

    assert.equal(health.status, 200);
    assert.equal(health.headers.get('access-control-allow-origin'), null);
    assert.equal(body.allowMissingOrigin, true);
  });

  it('broadcasts host playback-mode changes to listeners and room metadata', async () => {
    const host = connectClient();
    const created = await createRoom(host, { track: { title: 'Aurora', artist: 'Ada' } });

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const modeChange = once(listener, 'room:playback-mode');
    host.emit('room:playback-mode', { playbackMode: 'preview' });
    const received = await modeChange;
    assert.equal(received.playbackMode, 'preview');

    const res = await fetch(`http://127.0.0.1:${port}/status`);
    const body = await res.json();
    assert.deepEqual(body.rooms, []);
    assert.equal(server.rooms.get(created.roomId).playbackMode, 'preview');
  });

  it('broadcasts host stream-ready cues only to room listeners', async () => {
    const host = connectClient();
    const created = await createRoom(host, { track: { title: 'Aurora', artist: 'Ada' } });

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const outsider = connectClient();
    await once(outsider, 'connect');

    const listenerCues = collect(listener, 'room:stream-ready');
    const hostCues = collect(host, 'room:stream-ready');
    const outsiderCues = collect(outsider, 'room:stream-ready');

    host.emit('room:stream-ready');
    listener.emit('room:stream-ready');
    outsider.emit('room:stream-ready');

    assert.equal((await listenerCues).length, 1);
    assert.equal((await hostCues).length, 0);
    assert.equal((await outsiderCues).length, 0);
  });

  it('rejects listeners beyond the per-room cap', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const first = connectClient();
    await once(first, 'connect');
    assert.equal((await emitAck(first, 'room:join', { roomId: created.roomId })).ok, true);

    const second = connectClient();
    await once(second, 'connect');
    assert.equal((await emitAck(second, 'room:join', { roomId: created.roomId })).ok, true);

    const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.deepEqual(status.rooms, []);
    assert.equal(server.rooms.get(created.roomId).listeners.size, 2);

    const third = connectClient();
    await once(third, 'connect');
    const rejected = await emitAck(third, 'room:join', { roomId: created.roomId });
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, 'ROOM_FULL');
  });

  it('keeps a room private during a host transport interruption and resumes it with the host token', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId });

    const reconnecting = once(listener, 'room:host-connection');
    host.disconnect();
    assert.equal((await reconnecting).status, 'reconnecting');
    assert.equal(server.rooms.size, 1);
    assert.equal(server.rooms.get(created.roomId).hostId, null);

    const hiddenStatus = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.equal(
      hiddenStatus.rooms.some(room => room.roomId === created.roomId),
      false
    );

    const lateListener = connectClient();
    await once(lateListener, 'connect');
    const lateJoin = await emitAck(lateListener, 'room:join', { roomId: created.roomId, displayName: 'Late' });
    assert.equal(lateJoin.ok, false);
    assert.equal(lateJoin.code, 'HOST_RECONNECTING');

    const resumedHost = connectClient();
    await once(resumedHost, 'connect');
    const online = once(listener, 'room:host-connection');
    const resumed = await emitAck(resumedHost, 'room:resume', {
      roomId: created.roomId,
      hostResumeToken: created.hostResumeToken
    });

    assert.equal(resumed.ok, true);
    assert.equal(resumed.listenerCount, 1);
    assert.equal(resumed.listeners.length, 1);
    assert.equal((await online).status, 'online');
    assert.equal(server.rooms.get(created.roomId).hostId, resumedHost.id);

    const visibleStatus = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.equal(
      visibleStatus.rooms.some(room => room.roomId === created.roomId),
      false
    );
    assert.equal(JSON.stringify(visibleStatus).includes(created.hostResumeToken), false);
  });

  it('rejects a forged host resume token without claiming the room', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    host.disconnect();

    const attacker = connectClient();
    await once(attacker, 'connect');
    const rejected = await emitAck(attacker, 'room:resume', {
      roomId: created.roomId,
      hostResumeToken: 'x'.repeat(43)
    });

    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, 'INVALID_HOST_RESUME_TOKEN');
    assert.equal(server.rooms.get(created.roomId).hostId, null);
  });

  it('recovers current player and lineup snapshots after missed updates and both participant reconnects', { timeout: 5000 }, async () => {
    const host = connectClient();
    const created = await createRoom(host, { track: { hash: 'first', title: 'First' } });
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId });

    const initialLineup = [{ trackId: 'second', title: 'Second', artist: 'Ada' }];
    const initialQueue = once(listener, 'room:lineup');
    host.emit('room:lineup', initialLineup);
    await initialQueue;
    const initialPlayer = once(listener, 'player:state');
    host.emit('player:state', { playing: false, currentTime: 10, duration: 120 });
    await initialPlayer;

    // The disconnected listener misses every intermediate broadcast, not just a delta.
    const departed = once(host, 'listener:left');
    listener.disconnect();
    await departed;
    host.emit('room:lineup', [{ trackId: 'third', title: 'Third', artist: 'Ada' }]);
    host.emit('player:state', { playing: false, currentTime: 20, duration: 120 });
    host.emit('room:track', { hash: 'second', title: 'Second' });
    host.emit('room:lineup', [{ trackId: 'fourth', title: 'Fourth', artist: 'Ada' }]);
    host.emit('player:state', { playing: false, currentTime: 35, duration: 180 });
    await emitAck(host, 'room:rename', { displayName: 'Host' });

    listener.connect();
    await once(listener, 'connect');
    const rejoined = await emitAck(listener, 'room:join', { roomId: created.roomId });
    assert.equal(rejoined.ok, true);
    assert.equal(rejoined.track.hash, 'second');
    assert.deepEqual(
      rejoined.lineup.map(item => item.trackId),
      ['fourth']
    );
    assert.equal(rejoined.playerState.currentTime, 35);
    assert.equal(rejoined.playerState.duration, 180);
    assert.equal(rejoined.playerState.playing, false);
    assert.equal(rejoined.playerState.stale, false);
    assert.equal(rejoined.hostResumeToken, undefined);

    const reconnecting = once(listener, 'room:host-connection');
    host.disconnect();
    assert.equal((await reconnecting).status, 'reconnecting');
    host.connect();
    await once(host, 'connect');
    const online = once(listener, 'room:host-connection');
    const resumed = await emitAck(host, 'room:resume', {
      roomId: created.roomId,
      hostResumeToken: created.hostResumeToken
    });
    assert.equal(resumed.ok, true);
    assert.deepEqual(resumed.lineup, rejoined.lineup);
    assert.equal((await online).status, 'online');

    // useSession republishes the host clock on resume; no Celerity receipt is required.
    const recoveredPlayer = once(listener, 'player:state');
    host.emit('player:state', { playing: false, currentTime: 50, duration: 180 });
    assert.equal((await recoveredPlayer).currentTime, 50);
    const recoveredQueue = once(listener, 'room:lineup');
    host.emit('room:lineup', []);
    assert.deepEqual(await recoveredQueue, []);

    const late = connectClient();
    await once(late, 'connect');
    const snapshot = await emitAck(late, 'room:join', { roomId: created.roomId });
    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.hostId, host.id);
    assert.equal(snapshot.playerState.currentTime, 50);
    assert.deepEqual(snapshot.lineup, []);
  });

  it('closes the room immediately when the host explicitly leaves', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId });

    const closed = once(listener, 'room:closed');
    host.emit('room:leave');
    const payload = await closed;
    assert.match(payload.reason, /Host left/i);
    assert.equal(server.rooms.size, 0);
  });

  it('cleans up listener state on listener disconnect', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId });

    const left = once(host, 'listener:left');
    listener.disconnect();
    const payload = await left;
    assert.equal(payload.listenerCount, 0);
    assert.equal(server.rooms.get(created.roomId).listeners.size, 0);
  });

  it('routes listener audio retry requests back to the host', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Gabe' });

    const ready = once(host, 'listener:ready');
    listener.emit('listener:ready');
    const payload = await ready;
    assert.equal(payload.displayName, 'Gabe');
    assert.equal(payload.listenerCount, 1);
    assert.equal(typeof payload.listenerId, 'string');
  });

  it('lets a listener rename themselves and notifies the host', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    const joined = await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const other = connectClient();
    await once(other, 'connect');
    await emitAck(other, 'room:join', { roomId: created.roomId, displayName: 'Other' });

    const renamed = once(host, 'listener:renamed');
    const peerRenamed = once(other, 'listener:renamed');
    const response = await emitAck(listener, 'room:rename', { displayName: '  Nina  ' });
    const payload = await renamed;
    const peerPayload = await peerRenamed;

    assert.equal(response.ok, true);
    assert.equal(response.displayName, 'Nina');
    assert.equal(payload.displayName, 'Nina');
    assert.equal(peerPayload.displayName, 'Nina');
    assert.equal(server.rooms.get(created.roomId).listeners.get(listener.id).displayName, 'Nina');
    assert.equal(server.rooms.get(created.roomId).lifeMembers.get(joined.listenerResumeToken).name, 'Nina');
  });

  it('broadcasts the listener roster to every participant', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const first = connectClient();
    await once(first, 'connect');
    const firstJoined = await emitAck(first, 'room:join', { roomId: created.roomId, displayName: 'Nia' });
    assert.deepEqual(
      firstJoined.listeners.map(listener => listener.displayName),
      ['Nia']
    );

    const second = connectClient();
    await once(second, 'connect');
    const firstRoster = once(first, 'room:listeners');
    const hostRoster = once(host, 'room:listeners');
    const secondJoined = await emitAck(second, 'room:join', { roomId: created.roomId, displayName: 'Kev' });
    const [firstPayload, hostPayload] = await Promise.all([firstRoster, hostRoster]);

    assert.deepEqual(
      secondJoined.listeners.map(listener => listener.displayName),
      ['Nia', 'Kev']
    );
    assert.deepEqual(
      firstPayload.listeners.map(listener => listener.displayName),
      ['Nia', 'Kev']
    );
    assert.deepEqual(
      hostPayload.listeners.map(listener => listener.displayName),
      ['Nia', 'Kev']
    );
  });

  it('rejects default listener rename values', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const response = await emitAck(listener, 'room:rename', { displayName: 'Listener' });
    assert.equal(response.ok, false);
    assert.equal(server.rooms.get(created.roomId).listeners.get(listener.id).displayName, 'Guest');
  });

  it('expires rooms past their TTL', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', roomTtlMs: 50, sweepIntervalMs: 20, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);
    assert.equal(created.ok, true);

    const closed = await once(host, 'room:closed');
    assert.match(closed.reason, /expired/i);
    assert.equal(server.rooms.size, 0);
  });

  it('closes rooms whose host stops heartbeating', async context => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', hostHeartbeatTimeoutMs: 60, sweepIntervalMs: 20, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    await createRoom(host);

    // Heartbeats keep the room alive past the timeout window.
    const keepAlive = setInterval(() => host.emit('host:heartbeat'), 25);
    context.after(() => clearInterval(keepAlive));
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(server.rooms.size, 1, 'heartbeating host keeps the room open');

    clearInterval(keepAlive);
    const closed = await once(host, 'room:closed');
    assert.match(closed.reason, /Host connection lost/i);
    assert.equal(server.rooms.size, 0);
  });

  it('reports health with room and listener counts', async () => {
    const host = connectClient();
    await createRoom(host);

    const res = await fetch(`http://127.0.0.1:${port}/health`);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.rooms, 1);
    assert.equal(body.listeners, 0);
  });
});

// Collect every emission of an event for a short window; used to assert both
// what arrives and what is (correctly) never sent.
function collect(socket, event, ms = 150) {
  const received = [];
  socket.on(event, payload => received.push(payload));
  return new Promise(resolve => setTimeout(() => resolve(received), ms));
}

describe('private signaling logs', () => {
  const startup = { event: 'server:listening', allowMissingOrigin: false };

  async function captureLogs(overrides = {}) {
    await server.close();
    const lines = [];
    server = startSignalingServer({ port: 0, host: '127.0.0.1', ...overrides, logger: line => lines.push(line) });
    port = await server.listen();
    return () =>
      lines.map(line => {
        const { app, at, ...entry } = JSON.parse(line);
        assert.equal(app, 'dotify-signal');
        assert.equal(new Date(at).toISOString(), at);
        return entry;
      });
  }

  it('allows only event-specific fields and never serializes a release verification error', () => {
    const fields = {
      event: 'webrtc:offer',
      roomId: 'SECRET',
      hash: `0x${'a1'.repeat(32)}`,
      runtimeAddress: `0x${'b2'.repeat(20)}`,
      reason: 'failed to fetch https://private.invalid/?key=secret',
      listenerCount: 1,
      transport: 'websocket',
      source: 'fly-client-ip'
    };
    assert.equal(projectSignalingEvent('SECRET', fields), null);
    assert.equal(projectSignalingEvent('constructor', fields), null);
    for (const event of ['socket:invalid-handler', 'room:track-attribution-recovered', 'room:track-attribution-unavailable']) {
      assert.deepEqual(projectSignalingEvent(event, fields), { event });
    }
    assert.deepEqual(projectSignalingEvent('room:host-disconnected', fields), { event: 'room:host-disconnected', listenerCount: 1, transport: 'websocket' });
    const identity = { source: '192.0.2.1', clientMatchesPeer: 'false' };
    assert.deepEqual(projectSignalingEvent('network:client-identity', identity), { event: 'network:client-identity' });
    for (const listenerCount of ['1', -1, 0.5, 65_536, 1_790_000_000_000, [1]]) {
      assert.deepEqual(projectSignalingEvent('room:joined', { listenerCount }), { event: 'room:joined' });
    }
  });

  it('rejects a handshake without logging the origin, headers or query', async () => {
    const logs = await captureLogs({ origins: ['https://allowed.invalid'] });
    const response = await fetch(`http://127.0.0.1:${port}/socket.io/?EIO=4&transport=polling&room=SECRET`, {
      headers: { origin: 'https://denied.invalid', referer: 'https://private.invalid/room/SECRET', 'user-agent': 'private device' }
    });
    await response.text();
    assert.equal(response.status, 403);
    assert.deepEqual(logs(), [startup, { event: 'origin:rejected' }]);
  });

  it('keeps only role-matched WebRTC evidence from current room participants', async () => {
    const logs = await captureLogs();
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    const evidence = {
      phase: 'listener:ice-candidate-error',
      errorCode: 701,
      peerConnectionAvailable: true,
      turnRelayAvailable: true,
      embedded: false,
      connectionState: 'failed',
      iceConnectionState: 'checking',
      iceGatheringState: 'complete',
      signalingState: 'stable'
    };
    // Socket order puts the same valid diagnostic outside membership on both sides.
    listener.emit('webrtc:diagnostic', evidence);
    assert.equal((await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' })).ok, true);
    listener.emit('webrtc:diagnostic', {
      ...evidence,
      sourceRole: 'host',
      event: 'room:closed',
      at: 'client time',
      app: 'client app',
      errorName: created.hostResumeToken,
      message: `Connect to ${created.roomId} from 192.0.2.1`,
      protocol: 'private:',
      candidate: 'private candidate',
      diagnostic: { phase: 'host:connection-timeout' }
    });
    listener.emit('webrtc:diagnostic', { ...evidence, phase: created.roomId });
    listener.emit('webrtc:diagnostic', { ...evidence, phase: 'host:connection-timeout', sourceRole: 'host' });
    listener.emit('webrtc:diagnostic', { phase: 'listener:ice-candidate-error', errorCode: '701', embedded: 'false', connectionState: ['failed'] });
    listener.emit('room:leave');
    listener.emit('webrtc:diagnostic', evidence);
    await listener.timeout(2000).emitWithAck('rooms:list');
    host.emit('webrtc:diagnostic', { phase: 'host:ice-candidate-error', errorCode: 1_790_000_000_000, iceConnectionState: 'stable' });
    await host.timeout(2000).emitWithAck('rooms:list');
    assert.deepEqual(logs(), [
      startup,
      { event: 'room:created', transport: 'websocket' },
      { event: 'room:joined', listenerCount: 1 },
      { event: 'webrtc:diagnostic', sourceRole: 'listener', ...evidence },
      { event: 'webrtc:diagnostic', sourceRole: 'listener', phase: 'listener:ice-candidate-error' },
      { event: 'room:left', listenerCount: 0 },
      { event: 'webrtc:diagnostic', sourceRole: 'host', phase: 'host:ice-candidate-error' }
    ]);
  });

  it('keeps lifecycle counts and route outcomes through disconnect and resume without identifying the room or peers', async () => {
    const logs = await captureLogs();
    const host = connectClient();
    const { roomId, hostResumeToken } = await createRoom(host, { displayName: 'Private host', track: { title: 'Private song', artist: 'Private artist' } });
    const listener = connectClient();
    await once(listener, 'connect');
    assert.equal((await emitAck(listener, 'room:join', { roomId, displayName: 'Private guest' })).ok, true);
    const ready = once(host, 'listener:ready');
    listener.emit('listener:ready');
    assert.equal((await ready).listenerId, listener.id);
    const delivered = once(listener, 'webrtc:offer');
    const offer = { type: 'offer', sdp: 'private session description' };
    host.emit('webrtc:offer', { targetId: listener.id, offer });
    assert.deepEqual(await delivered, { from: host.id, offer });

    const oldHost = host.id;
    const reconnecting = once(listener, 'room:host-connection');
    server.io.sockets.sockets.get(oldHost).disconnect();
    assert.equal((await reconnecting).status, 'reconnecting');
    listener.emit('webrtc:answer', { targetId: oldHost, answer: { type: 'answer', sdp: 'late answer' } });
    await listener.timeout(2000).emitWithAck('rooms:list');
    const returning = connectClient();
    await once(returning, 'connect');
    assert.equal((await emitAck(returning, 'room:resume', { roomId, hostResumeToken })).ok, true);
    const closed = once(listener, 'room:closed');
    returning.emit('room:leave');
    await closed;
    listener.emit('peer:connected', { targetId: returning.id });
    await listener.timeout(2000).emitWithAck('rooms:list');
    assert.deepEqual(logs(), [
      startup,
      { event: 'room:created', transport: 'websocket' },
      { event: 'room:joined', listenerCount: 1 },
      { event: 'listener:ready', listenerCount: 1 },
      { event: 'peer:route', peerEvent: 'webrtc:offer', sourceRole: 'host' },
      { event: 'room:host-disconnected', listenerCount: 1, transport: 'websocket', reason: 'server namespace disconnect' },
      { event: 'peer:route-dropped', peerEvent: 'webrtc:answer', sourceRole: 'listener', reason: 'target-not-in-room' },
      { event: 'room:resumed', listenerCount: 1, transport: 'websocket' },
      { event: 'room:closed', listenerCount: 1, reason: 'Host left the room' },
      { event: 'peer:route-dropped', peerEvent: 'peer:connected', reason: 'invalid-source' }
    ]);
  });
});

describe('peer signaling authorization', () => {
  it('relays protocol-valid WebRTC messages only between a room host and listener', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const listenerOffers = collect(listener, 'webrtc:offer');
    const hostAnswers = collect(host, 'webrtc:answer');
    const listenerCandidates = collect(listener, 'webrtc:ice-candidate');
    const hostCandidates = collect(host, 'webrtc:ice-candidate');
    const hostConnections = collect(host, 'peer:connected');

    host.emit('webrtc:offer', { targetId: listener.id, offer: { type: 'offer', sdp: 'host-offer' } });
    listener.emit('webrtc:answer', { targetId: host.id, answer: { type: 'answer', sdp: 'listener-answer' } });
    host.emit('webrtc:ice-candidate', { targetId: listener.id, candidate: { candidate: 'host-candidate' } });
    listener.emit('webrtc:ice-candidate', { targetId: host.id, candidate: { candidate: 'listener-candidate' } });
    listener.emit('peer:connected', { targetId: host.id });

    const [offers, answers, listenerIce, hostIce, connections] = await Promise.all([
      listenerOffers,
      hostAnswers,
      listenerCandidates,
      hostCandidates,
      hostConnections
    ]);

    assert.deepEqual(offers, [{ from: host.id, offer: { type: 'offer', sdp: 'host-offer' } }]);
    assert.deepEqual(answers, [{ from: listener.id, answer: { type: 'answer', sdp: 'listener-answer' } }]);
    assert.deepEqual(listenerIce, [{ from: host.id, candidate: { candidate: 'host-candidate' } }]);
    assert.deepEqual(hostIce, [{ from: listener.id, candidate: { candidate: 'listener-candidate' } }]);
    assert.deepEqual(connections, [{ from: listener.id }]);
  });

  it('drops peer messages whose source or target is not a room participant', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });
    const outsider = connectClient();
    await once(outsider, 'connect');

    const hostOffers = collect(host, 'webrtc:offer');
    const hostAnswers = collect(host, 'webrtc:answer');
    const hostCandidates = collect(host, 'webrtc:ice-candidate');
    const hostConnections = collect(host, 'peer:connected');
    const listenerOffers = collect(listener, 'webrtc:offer');
    const outsiderOffers = collect(outsider, 'webrtc:offer');
    const outsiderAnswers = collect(outsider, 'webrtc:answer');
    const outsiderCandidates = collect(outsider, 'webrtc:ice-candidate');
    const outsiderConnections = collect(outsider, 'peer:connected');

    outsider.emit('webrtc:offer', { targetId: listener.id, offer: { sdp: 'forged' } });
    outsider.emit('webrtc:answer', { targetId: host.id, answer: { sdp: 'forged' } });
    outsider.emit('webrtc:ice-candidate', { targetId: host.id, candidate: { candidate: 'forged' } });
    outsider.emit('peer:connected', { targetId: host.id });
    host.emit('webrtc:offer', { targetId: outsider.id, offer: { sdp: 'not-a-listener' } });
    listener.emit('webrtc:answer', { targetId: outsider.id, answer: { sdp: 'not-a-host' } });
    listener.emit('webrtc:ice-candidate', { targetId: outsider.id, candidate: { candidate: 'not-a-host' } });
    listener.emit('peer:connected', { targetId: outsider.id });

    const received = await Promise.all([
      hostOffers,
      hostAnswers,
      hostCandidates,
      hostConnections,
      listenerOffers,
      outsiderOffers,
      outsiderAnswers,
      outsiderCandidates,
      outsiderConnections
    ]);
    assert.equal(
      received.every(messages => messages.length === 0),
      true
    );
  });

  it('drops every peer message between listeners in the same room', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const first = connectClient();
    await once(first, 'connect');
    await emitAck(first, 'room:join', { roomId: created.roomId, displayName: 'First' });
    const second = connectClient();
    await once(second, 'connect');
    await emitAck(second, 'room:join', { roomId: created.roomId, displayName: 'Second' });

    const offers = collect(second, 'webrtc:offer');
    const answers = collect(second, 'webrtc:answer');
    const candidates = collect(second, 'webrtc:ice-candidate');
    const connections = collect(second, 'peer:connected');

    first.emit('webrtc:offer', { targetId: second.id, offer: { sdp: 'listener-offer' } });
    first.emit('webrtc:answer', { targetId: second.id, answer: { sdp: 'listener-answer' } });
    first.emit('webrtc:ice-candidate', { targetId: second.id, candidate: { candidate: 'listener-candidate' } });
    first.emit('peer:connected', { targetId: second.id });

    const received = await Promise.all([offers, answers, candidates, connections]);
    assert.equal(
      received.every(messages => messages.length === 0),
      true
    );
  });

  it('drops every peer message sent across rooms', async () => {
    const firstHost = connectClient();
    const firstRoom = await createRoom(firstHost);
    const firstListener = connectClient();
    await once(firstListener, 'connect');
    await emitAck(firstListener, 'room:join', { roomId: firstRoom.roomId, displayName: 'First listener' });

    const secondHost = connectClient();
    const secondRoom = await createRoom(secondHost);
    const secondListener = connectClient();
    await once(secondListener, 'connect');
    await emitAck(secondListener, 'room:join', { roomId: secondRoom.roomId, displayName: 'Second listener' });

    const offers = collect(secondListener, 'webrtc:offer');
    const answers = collect(secondHost, 'webrtc:answer');
    const hostCandidates = collect(secondHost, 'webrtc:ice-candidate');
    const listenerCandidates = collect(secondListener, 'webrtc:ice-candidate');
    const connections = collect(secondHost, 'peer:connected');

    firstHost.emit('webrtc:offer', { targetId: secondListener.id, offer: { sdp: 'cross-room-offer' } });
    firstListener.emit('webrtc:answer', { targetId: secondHost.id, answer: { sdp: 'cross-room-answer' } });
    firstListener.emit('webrtc:ice-candidate', { targetId: secondHost.id, candidate: { candidate: 'cross-room-listener' } });
    firstHost.emit('webrtc:ice-candidate', { targetId: secondListener.id, candidate: { candidate: 'cross-room-host' } });
    firstListener.emit('peer:connected', { targetId: secondHost.id });

    const received = await Promise.all([offers, answers, hostCandidates, listenerCandidates, connections]);
    assert.equal(
      received.every(messages => messages.length === 0),
      true
    );
  });

  it('drops offer, answer, and connected notifications sent in the wrong direction', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const hostOffers = collect(host, 'webrtc:offer');
    const listenerAnswers = collect(listener, 'webrtc:answer');
    const listenerConnections = collect(listener, 'peer:connected');

    listener.emit('webrtc:offer', { targetId: host.id, offer: { sdp: 'wrong-direction' } });
    host.emit('webrtc:answer', { targetId: listener.id, answer: { sdp: 'wrong-direction' } });
    host.emit('peer:connected', { targetId: listener.id });

    const received = await Promise.all([hostOffers, listenerAnswers, listenerConnections]);
    assert.equal(
      received.every(messages => messages.length === 0),
      true
    );
  });
});

describe('room social layer', () => {
  it('acknowledges accepted text and rejects rate-limited or full requests without claiming delivery', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', chatRateLimit: { limit: 1, windowMs: 5000 }, requestQueueLimit: 1, logger: () => {} });
    port = await server.listen();
    const host = connectClient();
    const created = await createRoom(host);
    assert.equal((await emitAck(host, 'room:chat', { text: 'Hello' })).ok, true);
    const rejected = await emitAck(host, 'room:chat', { text: 'Too soon' });
    assert.equal(rejected.ok, false);
    assert.match(rejected.message, /moment/);
    assert.equal(server.rooms.get(created.roomId).chat.length, 1);
    assert.equal((await emitAck(host, 'room:request', { text: 'First track' })).ok, true);
    assert.equal((await emitAck(host, 'room:request', { text: 'Another track' })).ok, false);
    assert.equal(server.rooms.get(created.roomId).requests.length, 1);
    const outsider = connectClient();
    await once(outsider, 'connect');
    assert.equal((await emitAck(outsider, 'room:chat', { text: 'Outside' })).ok, false);
  });

  it('broadcasts curated reactions to the whole room with sender attribution', async () => {
    const host = connectClient();
    const created = await createRoom(host, { displayName: 'Ada' });

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const hostSees = collect(host, 'room:reaction');
    const listenerSees = collect(listener, 'room:reaction');
    host.emit('room:reaction', { emoji: '✨' });

    const [hostReactions, listenerReactions] = await Promise.all([hostSees, listenerSees]);
    assert.equal(hostReactions.length, 1, 'sender receives the echo');
    assert.equal(listenerReactions.length, 1);
    assert.equal(listenerReactions[0].emoji, '✨');
    assert.equal(listenerReactions[0].senderName, 'Ada');
    assert.equal(typeof listenerReactions[0].id, 'string');
    assert.equal(typeof listenerReactions[0].ts, 'number');
  });

  it('drops reactions outside the curated set', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const hostSees = collect(host, 'room:reaction');
    listener.emit('room:reaction', { emoji: '\u{1F480}' });
    listener.emit('room:reaction', { emoji: 'not-an-emoji' });
    listener.emit('room:reaction', {});

    assert.equal((await hostSees).length, 0);
  });

  it('relays chat to the room and replays capped history to late joiners', async () => {
    const host = connectClient();
    const created = await createRoom(host, { displayName: 'Ada' });

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Gabe' });

    const hostSees = collect(host, 'room:chat');
    listener.emit('room:chat', { text: '  this   track \n is alive  ' });
    const [message] = await hostSees;

    assert.ok(message, 'host receives the chat message');
    assert.equal(message.text, 'this track\nis alive', 'chat preserves a sanitized line break');
    assert.equal(message.senderName, 'Gabe');

    const late = connectClient();
    await once(late, 'connect');
    const joined = await emitAck(late, 'room:join', { roomId: created.roomId, displayName: 'Late' });
    assert.equal(joined.ok, true);
    assert.equal(joined.chatHistory.length, 1);
    assert.equal(joined.chatHistory[0].text, 'this track\nis alive');
  });

  it('caps the per-room chat history at the configured limit', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', chatHistoryLimit: 3, chatRateLimit: { limit: 100, windowMs: 5_000 }, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);
    for (let i = 1; i <= 5; i += 1) {
      host.emit('room:chat', { text: `message ${i}` });
    }
    await collect(host, 'room:chat');

    const listener = connectClient();
    await once(listener, 'connect');
    const joined = await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });
    assert.deepEqual(
      joined.chatHistory.map(m => m.text),
      ['message 3', 'message 4', 'message 5']
    );
  });

  it('rate limits chat per socket, dropping silently past the window limit', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', chatRateLimit: { limit: 2, windowMs: 5_000 }, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const hostSees = collect(host, 'room:chat');
    for (let i = 1; i <= 4; i += 1) {
      listener.emit('room:chat', { text: `burst ${i}` });
    }

    const received = await hostSees;
    assert.equal(received.length, 2);
    assert.deepEqual(
      received.map(m => m.text),
      ['burst 1', 'burst 2']
    );
  });

  it('ignores social events from sockets that are not room participants', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const outsider = connectClient();
    await once(outsider, 'connect');

    const hostSees = collect(host, 'room:chat');
    outsider.emit('room:chat', { text: 'let me in' });

    assert.equal((await hostSees).length, 0);
    assert.equal(server.rooms.get(created.roomId).chat.length, 0);
  });

  it('lets only the host publish a bounded source-free playback lineup and replays it to late joiners', async () => {
    const host = connectClient();
    const created = await createRoom(host, { displayName: 'Ada' });
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Gabe' });

    const rejected = collect(host, 'room:lineup');
    listener.emit('room:lineup', [{ trackId: 'intrusion', title: 'Nope', artist: 'Guest' }]);
    assert.equal((await rejected).length, 0);
    assert.equal(server.rooms.get(created.roomId).lineup.length, 0);

    const privateSource = 'dotify:enc:ipfs://private-lineup-source';
    const privateManifest = 'ipfs://private-lineup-manifest';
    const proposed = Array.from({ length: 14 }, (_, index) => ({
      trackId: `track-${index}`,
      title: `Song ${index}`,
      artist: 'Ada',
      hash: `0x${String(index).padStart(64, '0')}`,
      accessMode: 'free',
      audioRef: privateSource,
      metadataRef: privateManifest
    }));
    proposed.splice(1, 0, proposed[0]);

    const received = once(listener, 'room:lineup');
    host.emit('room:lineup', proposed);
    const lineup = await received;
    assert.equal(lineup.length, 12);
    assert.equal(new Set(lineup.map(item => item.trackId)).size, 12);
    assert.equal(lineup[0].title, 'Song 0');
    assert.equal(JSON.stringify(lineup).includes(privateSource), false);
    assert.equal(JSON.stringify(lineup).includes(privateManifest), false);

    const late = connectClient();
    await once(late, 'connect');
    const joined = await emitAck(late, 'room:join', { roomId: created.roomId, displayName: 'Late' });
    assert.deepEqual(joined.lineup, lineup);

    const response = await fetch(`http://127.0.0.1:${port}/status`);
    const status = await response.json();
    assert.deepEqual(status.rooms, []);
    assert.equal(JSON.stringify(status).includes('Song 0'), false);
  });

  it('broadcasts the request queue to the room with attribution and replays it to late joiners', async () => {
    const host = connectClient();
    const created = await createRoom(host, { displayName: 'Ada' });

    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Gabe' });

    const hostSees = new Promise(resolve => host.once('room:requests', resolve));
    listener.emit('room:request', { text: '  play  some  Fela  ' });
    const queue = await hostSees;

    assert.equal(queue.length, 1);
    assert.equal(queue[0].text, 'play some Fela', 'text is sanitized to a single line');
    assert.equal(queue[0].senderName, 'Gabe');
    assert.equal(typeof queue[0].id, 'string');
    assert.equal(typeof queue[0].ts, 'number');

    const late = connectClient();
    await once(late, 'connect');
    const joined = await emitAck(late, 'room:join', { roomId: created.roomId, displayName: 'Late' });
    assert.equal(joined.ok, true);
    assert.equal(joined.requests.length, 1);
    assert.equal(joined.requests[0].text, 'play some Fela');
  });

  it('lets only the host veto or clear requests; listener veto/clear are ignored', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Gabe' });

    const filled = new Promise(resolve => {
      host.on('room:requests', queue => {
        if (queue.length === 2) resolve(queue);
      });
    });
    listener.emit('room:request', { text: 'first' });
    listener.emit('room:request', { text: 'second' });
    const queue = await filled;
    const target = queue.find(request => request.text === 'first');

    // A listener cannot veto or clear: neither emits a broadcast.
    const listenerMutations = collect(host, 'room:requests');
    listener.emit('room:request:remove', { id: target.id });
    listener.emit('room:request:clear');
    assert.equal((await listenerMutations).length, 0, 'listener veto/clear are ignored');

    // The host veto removes exactly the targeted request.
    const afterRemove = await new Promise(resolve => {
      host.once('room:requests', resolve);
      host.emit('room:request:remove', { id: target.id });
    });
    assert.deepEqual(
      afterRemove.map(request => request.text),
      ['second']
    );

    // The host clear empties the queue.
    const afterClear = await new Promise(resolve => {
      host.once('room:requests', resolve);
      host.emit('room:request:clear');
    });
    assert.equal(afterClear.length, 0);
  });

  it('ignores requests from sockets that are not room participants', async () => {
    const host = connectClient();
    const created = await createRoom(host);

    const outsider = connectClient();
    await once(outsider, 'connect');

    const hostSees = collect(host, 'room:requests');
    outsider.emit('room:request', { text: 'let me pick' });

    assert.equal((await hostSees).length, 0);
    assert.equal(server.rooms.get(created.roomId).requests.length, 0);
  });

  it('rate limits requests per socket, dropping silently past the window limit', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', requestRateLimit: { limit: 2, windowMs: 5_000 }, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });

    const hostSees = collect(host, 'room:requests');
    for (let i = 1; i <= 4; i += 1) {
      listener.emit('room:request', { text: `burst ${i}` });
    }
    const broadcasts = await hostSees;

    // Every add rebroadcasts the full list; only 2 adds survive the window.
    const final = broadcasts.at(-1) ?? [];
    assert.equal(final.length, 2);
    assert.deepEqual(
      final.map(request => request.text),
      ['burst 1', 'burst 2']
    );
  });

  it('caps the request queue at the configured limit, dropping further adds silently', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', requestQueueLimit: 3, requestRateLimit: { limit: 100, windowMs: 5_000 }, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);

    const broadcasts = collect(host, 'room:requests');
    for (let i = 1; i <= 5; i += 1) {
      host.emit('room:request', { text: `item ${i}` });
    }
    const seen = await broadcasts;

    // Only the first 3 adds broadcast; adds 4 and 5 hit the cap and are dropped
    // silently (no broadcast, no error), so the queue holds exactly 3.
    assert.equal(seen.length, 3);
    assert.deepEqual(
      seen.at(-1).map(request => request.text),
      ['item 1', 'item 2', 'item 3']
    );
    assert.equal(server.rooms.get(created.roomId).requests.length, 3);
  });

  it('keeps the request queue out of the public status endpoint', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    host.emit('room:request', { text: 'a private wish' });
    await collect(host, 'room:requests');

    const res = await fetch(`http://127.0.0.1:${port}/status`);
    const body = await res.json();
    assert.deepEqual(body.rooms, []);
    assert.equal(server.rooms.get(created.roomId).requests.length, 1);
    assert.equal(JSON.stringify(body).includes('a private wish'), false);
  });

  it('throttles join churn per network address so reconnects cannot reset per-socket budgets', async () => {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', joinRateLimit: { limit: 2, windowMs: 10_000 }, logger: () => {} });
    port = await server.listen();

    const host = connectClient();
    const created = await createRoom(host);

    // Each rejoin is a fresh socket id but the same loopback address -- the
    // exact disconnect/rejoin move an attacker would use to reset limits.
    const first = connectClient();
    await once(first, 'connect');
    assert.equal((await emitAck(first, 'room:join', { roomId: created.roomId })).ok, true);

    const second = connectClient();
    await once(second, 'connect');
    assert.equal((await emitAck(second, 'room:join', { roomId: created.roomId })).ok, true);

    // Third join from the same address within the window is refused even
    // though it is a brand-new socket id.
    const third = connectClient();
    await once(third, 'connect');
    const throttled = await emitAck(third, 'room:join', { roomId: created.roomId });
    assert.equal(throttled.ok, false);
    assert.equal(throttled.code, 'JOIN_THROTTLED');
  });

  it('keeps chat out of the public status endpoint', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    host.emit('room:chat', { text: 'private to the room' });
    await collect(host, 'room:chat');

    const res = await fetch(`http://127.0.0.1:${port}/status`);
    const body = await res.json();
    assert.deepEqual(body.rooms, []);
    assert.equal(server.rooms.get(created.roomId).chat.length, 1);
    assert.equal(JSON.stringify(body).includes('private to the room'), false);
  });
});

describe('window limiter', () => {
  it('drops buckets whose window has fully elapsed so durable keys stay bounded', () => {
    const limiter = createWindowLimiter(3, 1_000);
    assert.equal(limiter.allow('1.2.3.4', 0), true);
    assert.equal(limiter.allow('5.6.7.8', 0), true);
    assert.equal(limiter.size(), 2);

    limiter.prune(500); // still inside the window: nothing dropped
    assert.equal(limiter.size(), 2);

    limiter.prune(1_500); // window elapsed for both keys
    assert.equal(limiter.size(), 0);
  });
});

describe('pilot load boundaries', () => {
  async function restart(overrides) {
    await server.close();
    server = startSignalingServer({ port: 0, host: '127.0.0.1', logger: () => {}, ...overrides });
    port = await server.listen();
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  it('relays host playback only to room members and never broadcasts room lists globally', async () => {
    const observer = connectClient();
    const observed = [];
    observer.on('rooms:updated', value => observed.push(['rooms:updated', value]));
    observer.on('player:state', value => observed.push(['player:state', value]));
    await once(observer, 'connect');
    const host = connectClient();
    const created = await createRoom(host, { track: { title: 'Night Drive', artist: 'Ada' } });
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId, displayName: 'Guest' });
    const relayed = once(listener, 'player:state');
    host.emit('player:state', { playing: true, currentTime: 12, duration: 200, updatedAt: Date.now() });
    assert.equal((await relayed).playing, true);
    await wait(100);
    assert.deepEqual(observed, [['rooms:updated', []]], 'only the per-socket legacy snapshot sent on connection');
  });

  it('limits room creation per network and keeps the current room when a creation is refused', async () => {
    await restart({ roomCreateRateLimit: { limit: 2, windowMs: 60_000 } });
    const first = await createRoom(connectClient());
    const second = await createRoom(connectClient());
    const third = await createRoom(connectClient());
    assert.equal(first.ok && second.ok, true);
    assert.equal(third.ok, false);
    assert.equal(third.code, 'RATE_LIMITED');

    await restart({ maxRooms: 1 });
    const host = connectClient();
    const opened = await createRoom(host);
    const refused = await emitAck(host, 'room:create', { displayName: 'Host' });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'ROOMS_BUSY');
    assert.equal(server.rooms.has(opened.roomId), true);
  });

  it('keeps the production creation budget at ten rooms per minute', async () => {
    const host = connectClient();
    await once(host, 'connect');
    for (let index = 0; index < 10; index += 1) {
      assert.equal((await emitAck(host, 'room:create', { displayName: 'Host' })).ok, true);
    }
    assert.equal((await emitAck(host, 'room:create', { displayName: 'Host' })).code, 'RATE_LIMITED');
  });

  it('logs at most five trusted identity samples without client or peer addresses', async () => {
    const logs = [];
    await restart({ trustProxy: true, logger: line => logs.push(JSON.parse(line)) });
    const direct = connectClient();
    await once(direct, 'connect'); // does not consume a trusted-header sample
    for (let index = 0; index < 7; index += 1) {
      const client = ioClient(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        extraHeaders: { 'fly-client-ip': '198.51.100.8', 'x-forwarded-for': '203.0.113.9' }
      });
      clients.push(client);
      await once(client, 'connect');
    }
    const samples = logs.filter(log => log.event === 'network:client-identity');
    assert.equal(samples.length, 5);
    for (const { at, app, ...fields } of samples) {
      assert.ok(at);
      assert.equal(app, 'dotify-signal');
      assert.deepEqual(fields, { event: 'network:client-identity', source: 'fly-client-ip', clientMatchesPeer: false });
    }
  });

  it('coalesces solo presence into changed aggregates and limits each socket', async () => {
    await restart({ soloPresenceBroadcastMs: 200, soloPresenceRateLimit: { limit: 2, windowMs: 10_000 } });
    const observer = connectClient();
    const updates = [];
    observer.on('presence:solo:updated', value => updates.push(value));
    const listener = connectClient();
    await Promise.all([once(observer, 'connect'), once(listener, 'connect')]);
    const hashes = ['11', '22', '33', '44', '55'].map(byte => `0x${byte.repeat(32)}`);
    for (const trackHash of hashes) listener.emit('presence:solo', { trackHash });
    await wait(450);
    // The first entry is the per-socket snapshot every client receives on connection.
    assert.deepEqual(updates, [{}, { [hashes[0]]: 1 }, { [hashes[1]]: 1 }]);
    assert.equal(server.soloPresenceBySocket.get(listener.id), hashes[1]);
  });
});

describe('clientKey', () => {
  it('uses the raw socket address by default and ignores x-forwarded-for', () => {
    const socket = { handshake: { address: '10.0.0.9', headers: { 'x-forwarded-for': '1.1.1.1' } } };
    assert.equal(clientKey(socket), '10.0.0.9');
  });

  it('reads only the hop appended by the trusted proxy, never a client-supplied leftmost hop', () => {
    const socket = { handshake: { address: '10.0.0.9', headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' } } };
    assert.equal(clientKey(socket, { trustProxy: true }), '2.2.2.2');
    const spoofed = { handshake: { address: '10.0.0.9', headers: { 'x-forwarded-for': '6.6.6.6, 7.7.7.7, 2.2.2.2' } } };
    assert.equal(clientKey(spoofed, { trustProxy: true }), '2.2.2.2');
  });

  it('prefers the Fly-Client-IP header set by the Fly edge when trustProxy is enabled', () => {
    const socket = { handshake: { address: '172.16.0.2', headers: { 'fly-client-ip': '3.3.3.3', 'x-forwarded-for': '6.6.6.6, 3.3.3.3' } } };
    assert.equal(clientKey(socket, { trustProxy: true }), '3.3.3.3');
    assert.equal(clientKey(socket), '172.16.0.2', 'headers are ignored when the proxy is not trusted');
  });

  it('falls back to unknown when no address is present', () => {
    assert.equal(clientKey({ handshake: {} }), 'unknown');
    assert.equal(clientKey(undefined), 'unknown');
  });
});

describe('sanitizeTrack', () => {
  it('only broadcasts a runtime for an explicit, full nonzero pair, before sanitizing display text', () => {
    const runtimeAddress = `0x${'ab'.repeat(20)}`;
    const hash = `0x${'cd'.repeat(32)}`;
    const exact = sanitizeTrack({ runtimeAddress: runtimeAddress.toUpperCase(), hash: hash.toUpperCase() });
    assert.equal(exact.runtimeAddress, runtimeAddress);
    assert.equal(exact.hash, hash);
    for (const invalid of [
      { runtimeAddress: undefined },
      { runtimeAddress: `0x${'0'.repeat(40)}` },
      { runtimeAddress: runtimeAddress + ' ' },
      { runtimeAddress: [runtimeAddress] },
      { hash: undefined },
      { hash: `0x${'0'.repeat(64)}` },
      { hash: hash.slice(0, -1) },
      { hash: ' ' + hash },
      { hash: [hash] }
    ]) {
      const result = sanitizeTrack({ runtimeAddress, hash, title: 'Still playing', ...invalid });
      assert.equal(result.title, 'Still playing');
      assert.equal(Object.hasOwn(result, 'runtimeAddress'), false);
    }
  });

  it('preserves every supported access mode and strips source-bearing references', () => {
    for (const accessMode of ['free', 'classic', 'human-free', 'subscription']) {
      const track = sanitizeTrack({
        accessMode,
        audioRef: 'dotify:enc:ipfs://private-source',
        metadataRef: 'ipfs://private-manifest',
        bulletinRef: 'bulletin://private-rights'
      });
      assert.equal(track.accessMode, accessMode);
      assert.equal(track.audioRef, undefined);
      assert.equal(Object.hasOwn(track, 'audioRef'), false);
      assert.equal(track.metadataRef, undefined);
      assert.equal(Object.hasOwn(track, 'metadataRef'), false);
      assert.equal(track.bulletinRef, '');
    }
  });

  it('fails closed to human-free for unknown access modes', () => {
    assert.equal(sanitizeTrack({ accessMode: 'surprise' }).accessMode, 'human-free');
  });
});

describe('sanitizeTrackHash', () => {
  it('accepts a bytes32 catalog identity and normalizes its case', () => {
    const mixed = `0x${'Ab'.repeat(32)}`;
    assert.equal(sanitizeTrackHash(mixed), mixed.toLowerCase());
  });

  it('rejects arbitrary aggregate keys', () => {
    assert.equal(sanitizeTrackHash('Pyramides'), null);
    assert.equal(sanitizeTrackHash('0xabc'), null);
  });
});

describe('shared playback clock', () => {
  it('distinguishes stale playing snapshots from real pauses without extending the clock', () => {
    const playing = { playing: true, currentTime: 30, duration: 60, updatedAt: -999999 };
    assert.deepEqual(snapshotPlayerState(playing, 1000, 4000), {
      ...playing,
      playing: false,
      currentTime: 32.5,
      updatedAt: 4000,
      stale: true
    });
    assert.equal(snapshotPlayerState({ ...playing, playing: false }, 1000, 60_000).stale, false);
    assert.equal(snapshotPlayerState(playing, 1000, 1100).stale, false);
    assert.equal(snapshotPlayerState(null, 1000, 4000), null);
  });

  it('does not accept a host-supplied stale marker as authoritative', () => {
    const state = sanitizePlayerState({ playing: false, currentTime: 30, duration: 60, stale: true });
    assert.equal(state.stale, undefined);
    assert.equal(snapshotPlayerState(state, 1000, 60_000).stale, false);
  });

  it('late join uses server elapsed time, ignores guest seeks and clears clock for a new release', async () => {
    const host = connectClient();
    const created = await createRoom(host, { track: { hash: 'first', title: 'First' } });
    const guest = connectClient();
    await once(guest, 'connect');
    await emitAck(guest, 'room:join', { roomId: created.roomId });
    const stateArrives = once(guest, 'player:state');
    host.emit('player:state', { playing: true, currentTime: 30, duration: 60, updatedAt: -999999999 });
    await stateArrives;
    await new Promise(resolve => setTimeout(resolve, 150));
    const late = connectClient();
    await once(late, 'connect');
    const joined = await emitAck(late, 'room:join', { roomId: created.roomId });
    assert.ok(joined.playerState.currentTime >= 30.1 && joined.playerState.currentTime < 31.5);
    guest.emit('player:state', { playing: false, currentTime: 0, duration: 60 });
    await emitAck(guest, 'room:rename', { displayName: 'Guest' });
    const status = await (await fetch(`http://127.0.0.1:${port}/status`)).json();
    assert.deepEqual(status.rooms, []);
    assert.equal(server.rooms.get(created.roomId).playerState.currentTime, 30);
    assert.equal(server.rooms.get(created.roomId).playerState.playing, true);
    const paused = once(guest, 'player:state');
    host.emit('player:state', { playing: false, currentTime: 40, duration: 60 });
    assert.equal((await paused).currentTime, 40);
    const reset = once(guest, 'player:state');
    host.emit('room:track', { hash: 'second', title: 'Second' });
    assert.equal(await reset, null);
  });
});

describe('signaling wire boundaries and negotiation budgets', () => {
  it('parses request targets independently of Host and rejects malformed URLs without losing rooms', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const get = (path, hostHeader) =>
      new Promise((resolve, reject) => {
        const request = httpRequest({ host: '127.0.0.1', port, path, headers: { host: hostHeader } }, response => {
          const chunks = [];
          response.on('data', chunk => chunks.push(chunk));
          response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }));
        });
        request.on('error', reject);
        request.end();
      });
    assert.equal((await get('/health', '[')).body.ok, true);
    assert.equal((await get('http://[', 'irrelevant.example')).status, 400);
    assert.equal((await get('/health', 'dotify.example')).body.rooms, 1);
    assert(server.rooms.has(created.roomId));
  });

  it('rejects malformed object envelopes before mutating a current room and ignores nonfunction acknowledgements', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const events = [
      'presence:solo',
      'room:turn-capability',
      'room:create',
      'room:resume',
      'room:join',
      'room:playback-mode',
      'room:rename',
      'room:reaction',
      'room:typing',
      'room:pin',
      'room:chat',
      'room:request',
      'room:request:remove',
      'webrtc:offer',
      'webrtc:answer',
      'webrtc:ice-candidate',
      'peer:connected',
      'webrtc:diagnostic',
      'room:tip-bind',
      'room:tip-quote',
      'room:tip-notify'
    ];
    for (const event of events)
      for (const payload of [null, [], 'invalid', 42]) {
        const result = await emitAck(host, event, payload);
        assert.equal(result.code, 'INVALID_PAYLOAD', event);
        assert.equal(server.rooms.get(created.roomId)?.hostId, host.id, event);
        assert.equal(server.rooms.size, 1);
      }
    const poison = { toString: null, valueOf: null };
    for (const [event, payload] of [
      ['room:create', { displayName: poison }],
      ['room:join', { roomId: poison }],
      ['room:resume', { roomId: poison }],
      ['room:rename', { displayName: poison }]
    ]) {
      assert.equal((await emitAck(host, event, payload)).code, 'INVALID_PAYLOAD');
      assert.equal(server.rooms.get(created.roomId)?.hostId, host.id);
    }
    host.emit('room:resume', { roomId: 'MISSING' }, 'invalid-ack');
    host.emit('room:turn-capability', {}, { invalid: 'ack' });
    host.emit('rooms:list', { invalid: 'ack' });
    assert.equal((await emitAck(host, 'room:profile:get', {})).ok, true);
    assert.equal((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).rooms, 1);
    // Nullable media state and array lineup remain deliberate valid protocols.
    host.emit('room:track', null);
    host.emit('player:state', null);
    host.emit('room:lineup', []);
    await emitAck(host, 'room:profile:get', {});
    assert.equal(server.rooms.get(created.roomId).track, null);
    assert.equal(server.rooms.get(created.roomId).playerState, null);
    assert.deepEqual(server.rooms.get(created.roomId).lineup, []);
  });

  it('never invokes object coercion hooks for room text or metadata', () => {
    const poison = { toString: null, valueOf: null };
    for (const value of [poison, [], { toString: 'not-callable' }]) {
      assert.equal(sanitizeText(value, 'fallback', 30), 'fallback');
      assert.equal(normalizeRoomId(value), '');
      assert.equal(sanitizeAddress(value), null);
      assert.equal(sanitizeTrackHash(value), null);
      assert.equal(sanitizeChatText(value), null);
      assert.equal(sanitizeReactionEmoji(value), null);
      const track = sanitizeTrack({ title: value, artist: value, runtimeAddress: value });
      assert.equal(track.title, 'Untitled');
      assert.equal(track.runtimeAddress, undefined);
    }
    assert.equal(sanitizeText(42, '', 10), '42');
    assert.equal(sanitizeText(false, '', 10), 'false');
  });

  it('limits readiness separately per listener without resetting that budget on room rejoin', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listeners = [];
    for (let i = 0; i < 2; i++) {
      const listener = connectClient();
      await once(listener, 'connect');
      await emitAck(listener, 'room:join', { roomId: created.roomId });
      listeners.push(listener);
    }
    const received = [];
    host.on('listener:ready', event => received.push(event.listenerId));
    for (const [index, listener] of listeners.entries()) {
      const renamed = once(host, 'listener:renamed');
      for (let i = 0; i < SIGNAL_LIMITS.readiness + 3; i++) listener.emit('listener:ready');
      await emitAck(listener, 'room:rename', { displayName: 'Guest ' + index });
      await renamed;
      assert.equal(received.filter(id => id === listener.id).length, SIGNAL_LIMITS.readiness);
    }
    const [listener] = listeners;
    listener.emit('room:leave');
    await emitAck(listener, 'room:join', { roomId: created.roomId });
    const renamed = once(host, 'listener:renamed');
    listener.emit('listener:ready');
    await emitAck(listener, 'room:rename', { displayName: 'Back again' });
    await renamed;
    assert.equal(received.filter(id => id === listener.id).length, SIGNAL_LIMITS.readiness);
  });

  it('bounds SDP and trickle ICE messages while preserving legitimate candidate fields', async () => {
    const host = connectClient();
    const created = await createRoom(host);
    const listener = connectClient();
    await once(listener, 'connect');
    await emitAck(listener, 'room:join', { roomId: created.roomId });
    const offers = [],
      candidates = [];
    listener.on('webrtc:offer', payload => offers.push(payload));
    host.on('webrtc:ice-candidate', payload => candidates.push(payload));
    const normalCandidate = { candidate: 'candidate:normal', sdpMid: 'audio', sdpMLineIndex: 0, usernameFragment: null };
    host.emit('webrtc:offer', { targetId: listener.id, offer: { type: 'offer', sdp: 'x'.repeat(SIGNAL_LIMITS.sdpBytes + 1) } });
    host.emit('webrtc:offer', { targetId: listener.id, offer: { type: 'answer', sdp: 'wrong type' } });
    listener.emit('webrtc:ice-candidate', { targetId: host.id, candidate: { candidate: 'é'.repeat(SIGNAL_LIMITS.candidateBytes) } });
    listener.emit('webrtc:ice-candidate', { targetId: host.id, candidate: { ...normalCandidate, extra: 'not relayed' } });
    for (let i = 0; i < SIGNAL_LIMITS.descriptions + 2; i++) host.emit('webrtc:offer', { targetId: listener.id, offer: { type: 'offer', sdp: 'offer-' + i } });
    const hostRenamed = once(listener, 'host:renamed');
    await emitAck(host, 'room:rename', { displayName: 'Done offering' });
    await hostRenamed;
    assert.equal(offers.length, SIGNAL_LIMITS.descriptions);
    for (let i = 0; i < SIGNAL_LIMITS.candidates + 2; i++) listener.emit('webrtc:ice-candidate', { targetId: host.id, candidate: normalCandidate });
    const listenerRenamed = once(host, 'listener:renamed');
    await emitAck(listener, 'room:rename', { displayName: 'Done trickling' });
    await listenerRenamed;
    assert.equal(candidates.length, SIGNAL_LIMITS.candidates);
    assert.deepEqual(candidates[0], { from: listener.id, candidate: normalCandidate });
    assert.equal(boundedDescription({ type: 'offer', sdp: 'x'.repeat(SIGNAL_LIMITS.sdpBytes) }, 'offer')?.sdp.length, SIGNAL_LIMITS.sdpBytes);
    assert.equal(boundedCandidate({ candidate: '' })?.candidate, '');
    assert.equal(boundedCandidate({ ...normalCandidate, sdpMLineIndex: -1 }), null);
  });
});
