import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { io } from 'socket.io-client';
import { startSignalingServer } from './signaling.mjs';
import { createRoomLife } from './room-life.mjs';
import { createRoomContributions } from './room-contributions.mjs';

const address = `0x${'11'.repeat(20)}`;
const other = `0x${'33'.repeat(20)}`;
const hash = `0x${'22'.repeat(32)}`;
const track = { title: 'Submitted title', artist: 'Submitted alias', hash, runtimeAddress: address };
const config = { chainId: 42, directory: address, api: 'https://api.example/api' };
const deps = {
  client: {
    getChainId: async () => 42,
    readContract: async ({ functionName }) =>
      functionName === 'runtimeOf' ? address : { artist: address, active: true, title: 'Canonical title', artistName: 'Canonical artist' }
  },
  fetch: async (_url, options) => ({ ok: options.headers.Authorization === 'Bearer valid', json: async () => ({ address, chainId: 42 }) })
};
const ack = (socket, event, payload) =>
  new Promise((resolve, reject) => socket.timeout(3000).emit(event, payload, (error, result) => (error ? reject(error) : resolve(result))));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function setup(t, contributions = deps, initialTrack = track) {
  const server = startSignalingServer({ port: 0, host: '127.0.0.1', contributions: config, logger: () => {} }, { contributions });
  const port = await server.listen();
  const clients = [];
  t.after(async () => {
    clients.forEach(socket => socket.disconnect());
    await server.close();
  });
  async function connect() {
    const socket = io(`http://127.0.0.1:${port}`, { transports: ['websocket'], reconnection: false });
    clients.push(socket);
    await new Promise(resolve => socket.once('connect', resolve));
    return socket;
  }
  const host = await connect();
  const { roomId, hostResumeToken } = await ack(host, 'room:create', { displayName: 'Host', track: initialTrack });
  return { server, port, host, roomId, hostResumeToken, connect };
}

test('only an explicit host update can identify a hash-only recording for discovery, artist visits and tips', { timeout: 10000 }, async t => {
  const calls = [];
  const hashOnly = { title: track.title, artist: track.artist, hash };
  const { host, roomId, hostResumeToken, connect, server } = await setup(
    t,
    {
      client: {
        ...deps.client,
        readContract: async request => {
          calls.push(request.functionName);
          if (request.functionName === 'runtimeOf') return request.args[0];
          if (request.address === other) return { artist: other, active: true, title: 'Other publication', artistName: 'Other artist' };
          return deps.client.readContract(request);
        }
      },
      fetch: async (url, options) => {
        calls.push(url);
        if (url.endsWith('/auth/identity')) return deps.fetch(url, options);
        // An apparently unique result may omit the release the host selected.
        return { ok: true, json: async () => ({ release: { hash, runtimeAddress: other, active: true }, meta: { state: 'fresh' } }) };
      }
    },
    hashOnly
  );
  const guest = await connect();
  const joined = await ack(guest, 'room:join', { roomId });
  assert.equal(joined.ok, true);
  assert.equal(joined.track.runtimeAddress, undefined);
  const state = once(guest, 'player:state');
  host.emit('player:state', { playing: true, currentTime: 15, duration: 120 });
  assert.equal((await state)[0].playing, true);
  const disconnected = once(guest, 'room:host-connection');
  host.disconnect();
  await disconnected;
  const resumed = await connect();
  assert.equal((await ack(resumed, 'room:resume', { roomId, hostResumeToken })).ok, true);
  const updated = once(guest, 'room:track');
  resumed.emit('room:track', hashOnly);
  assert.equal((await updated)[0].runtimeAddress, undefined);

  guest.emit('room:track', track);
  const quote = { runtime: other, contentHash: hash, trackOnly: true };
  assert.equal((await ack(guest, 'room:tip-quote', quote)).ok, false);
  const artist = await connect();
  const announce = { roomId, artistToken: 'valid', announceArtist: true };
  assert.equal((await ack(artist, 'room:join', announce)).ok, false);
  assert.equal((await ack(resumed, 'nearby:publish', { schemaVersion: 2, worldwide: true })).ok, true);
  const query = { schemaVersion: 5, worldwide: true, watchId: '00000000-0000-4000-a000-000000000001' };
  const before = (await ack(guest, 'nearby:search', query)).results[0];
  assert.equal(before.title, hashOnly.title);
  assert.equal(before.artistPresent, false);
  assert.equal(before.imageRef, null);
  assert.equal(server.rooms.get(roomId).track.runtimeAddress, undefined);
  assert.deepEqual(calls, []);

  const identified = once(guest, 'room:track');
  resumed.emit('room:track', track);
  assert.equal((await identified)[0].runtimeAddress, address);
  assert.equal((await ack(guest, 'room:tip-quote', quote)).ok, false);
  const payment = { runtime: address, contentHash: hash, sender: other, intentId: hash, amount: '10' };
  assert.equal((await ack(guest, 'room:tip-quote', payment)).ok, true);
  assert.equal((await ack(artist, 'room:join', announce)).artistAnnounced, true);
  const after = (await ack(guest, 'nearby:search', query)).results[0];
  assert.equal(after.artist, 'Canonical artist');
  assert.equal(after.title, 'Canonical title');
  assert.equal(after.artistPresent, true);
  const rotated = once(guest, 'room:track');
  resumed.emit('room:track', { ...track, runtimeAddress: other });
  await rotated;
  assert.equal((await ack(guest, 'room:tip-quote', payment)).ok, false);
  assert.equal((await ack(guest, 'room:tip-quote', quote)).ok, true);
  const second = (await ack(guest, 'nearby:search', query)).results[0];
  assert.equal(second.artistPresent, false);
  assert.equal(second.artist, 'Other artist');
  assert.equal(second.title, 'Other publication');
  assert.ok(calls.includes('runtimeOf'));
  assert.ok(!calls.some(call => call.includes('/catalog/')));
});

test('now playing ignores recaptures, host attribution and null recovery, but announces real changes', async t => {
  const { host, roomId, server } = await setup(t);
  const room = server.rooms.get(roomId);
  // The acknowledged pin request is an ordered barrier on this socket.
  const update = async value => {
    host.emit('room:track', value);
    await ack(host, 'room:pin', { id: null });
  };
  await update({ ...track, runtimeAddress: undefined });
  await update(null);
  await update(track);
  assert.equal((room.activity ?? []).filter(event => event.kind === 'track').length, 0);
  const next = { ...track, hash: `0x${'55'.repeat(32)}`, title: 'Next' };
  await update(next);
  await update({ ...next, duration: 300, updatedAt: Date.now(), runtimeAddress: undefined });
  await update(track);
  const events = room.activity.filter(event => event.kind === 'track');
  assert.equal(events.length, 2);
  assert.ok(events.every(event => !/[—–]/.test(event.text)));
});

test('typing is admitted, attributed, room-only, expires and never carries drafts', async t => {
  const { host, roomId, connect, port } = await setup(t);
  const guest = await connect();
  const outsider = await connect();
  assert.equal((await ack(outsider, 'room:join', null)).ok, false);
  assert.equal((await ack(host, 'room:pin', null)).ok, false);
  host.emit('room:typing', null);
  await ack(guest, 'room:join', { roomId, displayName: 'Ada' });
  const events = [];
  host.on('room:typing', event => events.push(event));
  outsider.emit('room:typing', { active: true, name: 'Spoof' });
  guest.emit('room:typing', { active: true, name: 'Spoof', draft: 'private draft' });
  await pause(50);
  assert.equal(events.length, 1);
  assert.equal(events[0][0].name, 'Ada');
  assert.equal(events[0][0].draft, undefined);
  const status = JSON.stringify(await (await fetch(`http://127.0.0.1:${port}/status`)).json());
  assert.ok(!status.includes('Ada') && !status.includes('typing'));
  await pause(4550);
  assert.deepEqual(events.at(-1), []);
});

test('only an announced visit uses the verified name for typing, reactions and chat, and clearing stops the indicator', async t => {
  const { host, roomId, connect } = await setup(t);
  const guest = await connect();
  const read = async (event, send) => {
    const next = once(host, event, { signal: globalThis.AbortSignal.timeout(3000) });
    send();
    return (await next)[0];
  };
  const typing = () => read('room:typing', () => guest.emit('room:typing', { active: true, name: 'Spoof', draft: 'secret' }));
  const reaction = () => read('room:reaction', () => guest.emit('room:reaction', { emoji: '✨', senderName: 'Spoof' }));
  const message = () => read('room:chat', () => guest.emit('room:chat', { text: 'Hi', artist: { name: 'Spoof' } }));
  const join = { roomId, displayName: 'Alias', artistToken: 'valid' };
  const joined = await ack(guest, 'room:join', { ...join, announceArtist: true });
  assert.equal(joined.ok, true);
  assert.equal(joined.listeners.find(item => item.id === guest.id)?.displayName, 'Canonical artist');
  const [entry] = await typing();
  assert.equal(entry.name, 'Canonical artist');
  assert.equal(entry.id, guest.id);
  assert.deepEqual(Object.keys(entry).sort(), ['expiresAt', 'id', 'name']);
  assert.equal((await reaction()).senderName, 'Canonical artist');
  const original = await message();
  assert.equal(original.senderName, original.artist.name);
  assert.equal((await typing())[0].name, 'Canonical artist');
  const withdrawn = once(host, 'room:listeners', { signal: globalThis.AbortSignal.timeout(3000) });
  assert.deepEqual(await read('room:typing', () => guest.emit('room:artist-clear')), []);
  assert.equal((await withdrawn)[0].listeners.find(item => item.id === guest.id)?.displayName, 'Alias');
  assert.equal((await typing())[0].name, 'Alias');
  assert.equal((await reaction()).senderName, 'Alias');
  const after = await message();
  assert.equal(after.senderName, 'Alias');
  assert.equal(after.artist, undefined);
  const reply = await read('room:chat', () => host.emit('room:chat', { text: 'Thanks', replyTo: original.id }));
  assert.equal(reply.replyTo.senderName, 'Canonical artist');
  guest.emit('room:leave');
  assert.equal((await ack(guest, 'room:join', join)).ok, true);
  assert.equal((await typing())[0].name, 'Alias');
  assert.equal((await reaction()).senderName, 'Alias');
});

test('replies, mentions and pins use server history and host authority', async t => {
  const { host, roomId, connect, server } = await setup(t);
  const guest = await connect();
  await ack(guest, 'room:join', { roomId, displayName: 'Ada' });
  await ack(host, 'room:chat', { text: 'Ask me anything' });
  const first = server.rooms.get(roomId).chat[0];
  await ack(guest, 'room:chat', { text: 'Hello', replyTo: first.id, mentions: [host.id, 'forged-id'], artist: { name: 'Forged artist' } });
  const second = server.rooms.get(roomId).chat[1];
  assert.equal(second.replyTo.text, 'Ask me anything');
  assert.deepEqual(second.mentions, [host.id]);
  assert.equal(second.artist, undefined);
  assert.equal((await ack(guest, 'room:pin', { id: second.id })).ok, false);
  assert.equal((await ack(host, 'room:pin', { id: second.id })).ok, true);
  const newcomer = await connect();
  const joined = await ack(newcomer, 'room:join', { roomId, displayName: 'Bo' });
  assert.equal(joined.pinnedMessage.id, second.id);
  assert.equal((await ack(host, 'room:pin', { id: 'not-in-history' })).ok, false);
  assert.equal((await ack(host, 'room:pin', { id: null })).ok, true);
  assert.equal(server.rooms.get(roomId).pinnedMessage, null);
});

test('artist visits require a valid session and canonical release, and discreet joins expose no badge', async t => {
  const { host, roomId, connect, server, port } = await setup(t);
  const guest = await connect();
  assert.equal((await ack(guest, 'room:join', { roomId, displayName: 'Canonical artist', announceArtist: true, artistToken: 'forged' })).ok, false);
  const joined = await ack(guest, 'room:join', { roomId, displayName: 'Alias', announceArtist: true, artistToken: 'valid' });
  assert.equal(joined.ok, true);
  await ack(guest, 'room:chat', { text: 'Hello everyone' });
  assert.deepEqual(server.rooms.get(roomId).chat[0].artist, { name: 'Canonical artist', title: 'Canonical title', runtime: address, hash });
  await pause(1300);
  assert.equal(server.rooms.get(roomId).activity[0].kind, 'artist-joined');
  const status = await (await fetch(`http://127.0.0.1:${port}/status`)).text();
  assert.ok(!status.includes('Canonical artist') && !status.includes(joined.listenerResumeToken));
  guest.emit('room:artist-clear');
  await ack(guest, 'room:chat', { text: 'Changed account' });
  assert.equal(server.rooms.get(roomId).chat.at(-1).artist, undefined);
  const visitEnd = server.rooms.get(roomId).activity.at(-1);
  assert.equal(visitEnd.kind, 'artist-left');
  assert.equal(visitEnd.text, 'The visit with Canonical artist has ended.');
  guest.emit('room:artist-clear');
  const other = await connect();
  await ack(other, 'room:join', { roomId, displayName: 'Lola' });
  const departure = once(other, 'room:activity', { signal: globalThis.AbortSignal.timeout(3000) });
  guest.emit('room:leave');
  const [later] = await departure;
  assert.equal(later.kind, 'left');
  assert.equal(later.text, 'Alias left.');
  assert.equal(later.artist, undefined);
  await ack(host, 'room:chat', { text: 'Goodbye' });
  assert.equal(server.rooms.get(roomId).activity.filter(event => event.kind === 'artist-left').length, 1);
  await ack(guest, 'room:join', { roomId, displayName: 'Quiet', artistToken: 'valid' });
  await ack(guest, 'room:chat', { text: 'Ordinary guest' });
  assert.equal(server.rooms.get(roomId).chat.at(-1).artist, undefined);
});

test('a short reconnect preserves artist continuity without duplicate welcomes', async t => {
  const { roomId, connect, server } = await setup(t);
  const guest = await connect();
  const joined = await ack(guest, 'room:join', { roomId, displayName: 'Ada', announceArtist: true, artistToken: 'valid' });
  await pause(1300);
  guest.disconnect();
  await pause(40);
  const reconnect = await connect();
  const resumed = await ack(reconnect, 'room:join', { roomId, displayName: 'Ada', listenerResumeToken: joined.listenerResumeToken });
  assert.equal(resumed.listenerResumeToken, joined.listenerResumeToken);
  await ack(reconnect, 'room:chat', { text: 'Back' });
  assert.equal(server.rooms.get(roomId).chat.at(-1).artist.name, 'Canonical artist');
  await pause(1300);
  assert.deepEqual(
    server.rooms.get(roomId).activity.map(event => event.kind),
    ['artist-joined']
  );
});

test('delayed arrival keeps the original time across a quick reconnect and a brief visit stays quiet', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const room = {};
  const life = createRoomLife({ rooms: new Map([['room', room]]), io: { to: () => ({ emit: () => {} }) } });
  t.after(() => life.close());
  const session = id => ({ id, data: { roomId: 'room' } });
  const first = session('first');
  const brief = session('brief');
  const arrival = Date.now();
  const token = life.joined('room', first, 'Ada');
  life.joined('room', brief, 'Sam');
  t.mock.timers.tick(200);
  life.leaving(brief);
  life.leaving(first, true);
  t.mock.timers.tick(100);
  life.joined('room', session('resumed'), 'Ada', undefined, token);
  t.mock.timers.tick(1199);
  assert.deepEqual(life.snapshot(room).activity, []);
  t.mock.timers.tick(1);
  assert.deepEqual(
    life.snapshot(room).activity.map(({ text, ts }) => ({ text, ts })),
    [{ text: 'Ada joined.', ts: arrival }]
  );
});

test('departure activity uses a listener’s current room name', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const room = {};
  const rooms = new Map([['room', room]]);
  const life = createRoomLife({ rooms, io: { to: () => ({ emit: () => {} }) } });
  t.after(() => life.close());
  const socket = { id: 'listener', data: { roomId: 'room' } };
  life.joined('room', socket, 'Guest');
  t.mock.timers.tick(1201);
  life.rename(socket, 'Nina');
  life.leaving(socket);
  assert.equal(room.activity.at(-1).text, 'Nina left.');
});

test('a resumed host receives the current conversation and pin snapshot', async t => {
  const { host, roomId, hostResumeToken, connect, server } = await setup(t);
  await ack(host, 'room:chat', { text: 'Question for the room' });
  const message = server.rooms.get(roomId).chat[0];
  await ack(host, 'room:pin', { id: message.id });
  host.disconnect();
  await pause(40);
  const returning = await connect();
  const response = await ack(returning, 'room:resume', { roomId, hostResumeToken });
  assert.equal(response.ok, true);
  assert.equal(response.pinnedMessage.id, message.id);
  assert.equal(response.chatHistory[0].id, message.id);
});

test('room closure cannot carry a visitor badge into a later hosting session', async t => {
  const { host, roomId, connect, server } = await setup(t);
  const guest = await connect();
  await ack(guest, 'room:join', { roomId, announceArtist: true, artistToken: 'valid' });
  const closed = new Promise(resolve => guest.once('room:closed', resolve));
  host.emit('room:leave');
  await closed;
  const next = await ack(guest, 'room:create', { displayName: 'Ordinary host' });
  await ack(guest, 'room:chat', { text: 'A new room' });
  assert.equal(server.rooms.get(next.roomId).chat[0].artist, undefined);
});

test('artist verification fails on wrong account, chain, inactive runtime and changed track', async () => {
  for (const override of [
    { fetch: async () => ({ ok: true, json: async () => ({ address: other, chainId: 42 }) }) },
    { fetch: async () => ({ ok: true, json: async () => ({ address, chainId: 1 }) }) },
    { client: { ...deps.client, readContract: async ({ functionName }) => (functionName === 'runtimeOf' ? other : { artist: address, active: true }) } },
    { client: { ...deps.client, readContract: async () => ({ artist: address, active: false }) } }
  ]) {
    await assert.rejects(() => createRoomContributions(config, { ...deps, ...override }).verifyArtist({ track }, 'valid'));
  }
  const room = { track };
  const service = createRoomContributions(config, {
    ...deps,
    fetch: async (...args) => {
      room.track = { ...track, hash: `0x${'44'.repeat(32)}` };
      return deps.fetch(...args);
    }
  });
  await assert.rejects(() => service.verifyArtist(room, 'valid'), /changed tracks/);
});

test('activity and pin retention is bounded and room close cancels pending work', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const events = [];
  const room = {};
  const rooms = new Map([['room', room]]);
  const life = createRoomLife({ rooms, io: { to: () => ({ emit: (...event) => events.push(event) }) }, historyLimit: 3 });
  t.after(() => life.close());
  for (let i = 0; i < 10; i++) life.activity('room', 'joined', `Guest ${i}`);
  assert.equal(room.activity.length, 3);
  life.pin('room', { id: 'question', text: 'Hello' });
  t.mock.timers.tick(600001);
  assert.equal(room.pinnedMessage, null);
  const socket = { id: 's', data: { roomId: 'room' } };
  life.joined('room', socket, 'Ada');
  life.closeRoom(room);
  rooms.delete('room');
  const count = events.length;
  t.mock.timers.tick(2000);
  assert.equal(events.length, count);
});

test('discovery exposes announced current artists and host invitation text, never a client badge or private invitation', async t => {
  const { host, roomId, connect } = await setup(t);
  const observer = await connect();
  assert.equal((await ack(observer, 'room:profile', { name: 'Forged', introduction: '' })).ok, false);
  assert.equal((await ack(observer, 'room:profile:get', {})).ok, false);
  assert.equal((await ack(host, 'room:profile', { name: 'Escale', introduction: 'Discover together' })).ok, true);
  await ack(host, 'nearby:publish', { schemaVersion: 2, worldwide: true });
  const query = { schemaVersion: 5, worldwide: true, watchId: '00000000-0000-4000-a000-000000000001' };
  const first = await ack(observer, 'nearby:search', query);
  assert.equal(first.results[0].roomName, 'Escale');
  assert.equal(first.results[0].artistPresent, false);
  const artist = await connect();
  assert.equal((await ack(artist, 'room:join', { roomId, displayName: 'Artist', announceArtist: true, artistToken: 'forged' })).ok, false);
  const next = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Missing live artist update')), 2500);
      observer.once('nearby:updated', value => {
        clearTimeout(timer);
        resolve(value.reply);
      });
    });
  const arrival = next();
  assert.equal((await ack(artist, 'room:join', { roomId, displayName: 'Artist', announceArtist: true, artistToken: 'valid' })).ok, true);
  const during = (await arrival).results[0];
  assert.equal(during.artistPresent, true);
  assert.equal(during.artist, 'Canonical artist');
  assert.equal(during.title, 'Canonical title');
  assert.equal(during.roomName, 'Escale');
  const clear = next();
  artist.emit('room:artist-clear');
  assert.equal((await clear).results[0].artistPresent, false);
  const off = next();
  await ack(host, 'nearby:off', {});
  assert.deepEqual((await off).results, []);
});

test('a change of account during verification cancels the announcement before membership or resumption', async t => {
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const { server, roomId, host, connect } = await setup(t, {
    ...deps,
    async fetch(...args) {
      started.resolve();
      await finish.promise;
      return deps.fetch(...args);
    }
  });
  const guest = await connect();
  const presence = [];
  host.on('room:artist-presence', event => presence.push(event.artist));
  const join = ack(guest, 'room:join', { roomId, displayName: 'Previous alias', announceArtist: true, artistToken: 'valid' });
  await started.promise;
  guest.emit('room:artist-clear');
  await ack(guest, 'room:pin', { id: null });
  finish.resolve();
  const response = await join;
  assert.equal(response.ok, false);
  assert.match(response.error, /account changed/);
  assert.equal(response.listenerResumeToken, undefined);
  assert.equal(server.rooms.get(roomId).listeners.size, 0);
  const fresh = await ack(guest, 'room:join', { roomId, displayName: 'New listener' });
  assert.equal(fresh.artistAnnounced, false);
  guest.emit('room:typing', { active: true });
  await ack(guest, 'room:chat', { text: 'Ordinary message' });
  assert.equal(server.rooms.get(roomId).chat.at(-1).artist, undefined);
  assert.equal(presence.some(Boolean), false);
});

test('the player sees a live artist only in their room, on this exact release and until withdrawal', { timeout: 10000 }, async t => {
  const { host, roomId, connect } = await setup(t);
  const guest = await connect();
  const outsider = await connect();
  const leaks = [];
  outsider.on('room:artist-presence', event => leaks.push(event));
  const artist = { name: 'Canonical artist', title: 'Canonical title', runtime: address, hash };
  const read = async (send, expected, receiver = host) => {
    const next = once(receiver, 'room:artist-presence', { signal: globalThis.AbortSignal.timeout(2000) });
    await send();
    const [event] = await next;
    assert.deepEqual(event, { roomId, artist: expected });
  };
  const join = { roomId, displayName: 'Alias', artistToken: 'valid' };
  await read(() => ack(guest, 'room:join', { ...join, announceArtist: true }), artist);
  const listener = await connect();
  await read(() => ack(listener, 'room:join', { roomId, displayName: 'Visitor' }), artist, listener);
  await read(() => host.emit('room:track', { ...track, hash: '0x' + 'aa'.repeat(32) }), null, listener);
  await read(() => host.emit('room:track', { ...track, runtimeAddress: other }), null, listener);
  await read(() => host.emit('room:track', track), artist, listener);
  await read(() => guest.emit('room:artist-clear'), null, listener);
  await read(() => guest.disconnect(), null, listener);
  const quiet = await connect();
  await read(() => ack(quiet, 'room:join', join), null, listener);
  const returning = await connect();
  await read(() => ack(returning, 'room:join', { ...join, announceArtist: true }), artist, listener);
  await read(() => returning.disconnect(), null, listener);
  assert.deepEqual(leaks, []);
});
