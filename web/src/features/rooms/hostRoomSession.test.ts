import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { io } from 'socket.io-client';
import { coarseNearbyCell, NEARBY_TTL_MS } from '../../../shared/nearby-v2.mjs';
import type { RoomDiscoveryScope } from '../../shared/types';
import { HostRoomSession } from './hostRoomSession';
import type { RoomRealtimePort } from './roomRealtimePort';
import { adaptSocketRealtime } from './signalClient';

const credentials = { roomId: 'ABCDEF', hostResumeToken: 'synthetic-host' };
const success = (resumedDiscovery?: RoomDiscoveryScope) => ({
  ok: true,
  roomId: credentials.roomId,
  hostName: 'Host',
  listenerCount: 0,
  listeners: [],
  resumedDiscovery
});
const scopes = ['nearby', 'worldwide'] as const;
const flush = () => vi.advanceTimersByTimeAsync(0);
type Reply = (error: Error | null, output?: unknown) => void;

function fixture(device?: 'snapshot' | 'product') {
  const sent: { event: string; input: unknown }[] = [];
  const removals: Reply[] = [];
  const resumes: Reply[] = [];
  const port = {
    connected: true,
    id: 'first',
    request(event: string, input: unknown, options: { connectedOnly?: boolean }, reply: Reply) {
      expect(options.connectedOnly).toBe(true);
      sent.push({ event, input });
      if (event === 'room:resume') resumes.push(reply);
      else if (event === 'nearby:off') removals.push(reply);
      else reply(null, { ok: true, expiresInMs: NEARBY_TTL_MS });
    }
  };
  const permission = { state: 'granted', onchange: null as null | (() => void) };
  const page = { visible: true };
  const environment = {
    visible: () => page.visible,
    supported: () => true,
    permission: async () => (device ? null : (permission as unknown as PermissionStatus)),
    continuousDevice: () => device !== 'snapshot',
    reauthorizeOnRefresh: () => device === 'product',
    authorize: vi.fn(async () => {}),
    locate: vi.fn(async () => coarseNearbyCell(0, 0)!)
  };
  const room = new HostRoomSession(port as unknown as RoomRealtimePort, credentials.roomId, credentials.hostResumeToken, environment);
  const session = room.nearby!;
  const done = vi.fn();
  return {
    room,
    session,
    port,
    page,
    sent,
    permission,
    removals,
    resumes,
    done,
    environment,
    locate: environment.locate,
    authorize: environment.authorize,
    events: () => sent.map(item => item.event),
    publish: (scope: RoomDiscoveryScope) => session.start({ kind: scope === 'nearby' ? 'device' : 'worldwide' }, 17),
    disconnect() {
      port.connected = false;
      room.disconnected();
    },
    reconnect() {
      port.connected = true;
      port.id = 'next';
      room.resume(8000, done);
      return resumes.shift()!;
    }
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
});
afterEach(() => vi.useRealTimers());

it.each(scopes)('continues a held %s invitation only after the matching hidden host resumes', async scope => {
  const f = fixture();
  await f.publish(scope);
  f.page.visible = false;
  f.session.background();
  await vi.advanceTimersByTimeAsync(120_000);
  f.disconnect();
  const reply = f.reconnect();
  expect(f.sent[2]).toEqual({ event: 'room:resume', input: { ...credentials, resumeDiscovery: scope } });
  f.session.background();
  await f.session.resume();
  expect(f.events()).toEqual(['nearby:publish', 'nearby:hold', 'room:resume']);
  reply(null, success(scope));
  await flush();
  expect(f.events()).toEqual(['nearby:publish', 'nearby:hold', 'room:resume', 'nearby:hold']);
  expect(f.session.snapshot().phase).toBe('active');
  expect(f.locate).toHaveBeenCalledTimes(scope === 'nearby' ? 1 : 0);
  f.page.visible = true;
  await Promise.all([f.session.resume(), f.session.resume()]);
  expect(f.sent.slice(4)).toEqual([f.sent[0]]);
  expect(f.locate).toHaveBeenCalledTimes(scope === 'nearby' ? 2 : 0);
  expect(f.session.snapshot().phase).toBe('active');
  f.room.close();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(scopes)('retries offline %s removal while hidden, retaining the warning through refusal and disconnect', async scope => {
  const f = fixture();
  await f.publish(scope);
  f.page.visible = false;
  f.session.background();
  await flush();
  f.disconnect();
  f.session.stop();
  const first = f.reconnect();
  expect(f.sent[2]).toEqual({ event: 'room:resume', input: credentials });
  expect(f.removals).toHaveLength(0);
  first(null, success());
  expect(f.sent[3]).toEqual({ event: 'nearby:off', input: {} });
  f.removals[0](null, { ok: false, code: 'HOST_REQUIRED' });
  await flush();
  expect(f.session.snapshot().revocationPending).toBe(true);
  expect(f.session.snapshot().revocationRetryable).toBe(true);
  f.disconnect();
  expect(f.session.snapshot().message).toContain('90 seconds');
  expect(f.session.snapshot().revocationRetryable).toBeFalsy();
  const second = f.reconnect();
  f.session.retryRemoval();
  expect(f.removals).toHaveLength(1);
  second(null, success());
  f.removals[1](null, { ok: true });
  await flush();
  expect(f.session.snapshot().message).toBe(`Your room is no longer visible ${scope}.`);
  expect(f.session.selection().source).toBeNull();
  f.page.visible = true;
  await f.session.resume();
  expect(f.events().slice(4)).toEqual(['room:resume', 'nearby:off']);
});

it.each(scopes)('retries only %s removal after refusal and timeout on the same authenticated connection', async scope => {
  const f = fixture();
  await f.publish(scope);
  f.disconnect();
  f.session.stop();
  f.reconnect()(null, success());
  expect(f.session.snapshot().revocationRetryable).toBeFalsy();
  for (const index of [0, 1]) {
    if (index === 0) f.removals[index](null, { ok: false, code: 'HOST_REQUIRED' });
    else f.removals[index](timeout());
    await flush();
    expect(f.session.snapshot().revocationRetryable).toBe(true);
    expect(f.session.snapshot().message).toContain('90 seconds');
    f.session.retryRemoval();
    f.session.retryRemoval();
    expect(f.removals).toHaveLength(index + 2);
    expect(f.session.snapshot().revocationRetryable).toBeFalsy();
    expect(f.session.snapshot().message).toContain('90 seconds');
  }
  f.removals[2](null, { ok: true });
  await flush();
  f.session.retryRemoval();
  await f.session.resume();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(f.session.snapshot().revocationPending).toBeUndefined();
  expect(f.session.snapshot().message).toBe(`Your room is no longer visible ${scope}.`);
  expect(f.session.selection().source).toBeNull();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off', 'nearby:off', 'nearby:off']);
  expect(f.locate).toHaveBeenCalledTimes(scope === 'nearby' ? 1 : 0);
  expect(f.authorize).toHaveBeenCalledTimes(scope === 'nearby' ? 1 : 0);
  f.room.close();
});

it.each(scopes)('withdraws a %s invitation cancelled between the resume packet and its reply', async scope => {
  const f = fixture();
  await f.publish(scope);
  f.disconnect();
  const reply = f.reconnect();
  await f.session.resume();
  f.session.stop();
  f.page.visible = false;
  f.session.background();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume']);
  reply(null, success(scope));
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off']);
  expect(f.session.snapshot().revocationPending).toBe(true);
  f.removals[0](null, { ok: true });
  await flush();
  expect(f.session.snapshot().revocationPending).toBeUndefined();
  expect(f.session.selection().source).toBeNull();
});

it.each(['offline', 'waiting for the reply', 'before the permission event'])('respects a permission withdrawal %s', async timing => {
  const f = fixture();
  await f.publish('nearby');
  f.disconnect();
  if (timing === 'offline') {
    f.permission.state = 'denied';
    f.permission.onchange!();
  }
  const reply = f.reconnect();
  expect(f.sent[1].input).toEqual(timing === 'offline' ? credentials : { ...credentials, resumeDiscovery: 'nearby' });
  f.permission.state = 'denied';
  if (timing === 'waiting for the reply') f.permission.onchange!();
  expect(f.removals).toHaveLength(0);
  reply(null, success(timing === 'offline' ? undefined : 'nearby'));
  f.removals[0](null, { ok: true });
  await flush();
  await f.session.resume();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off']);
  expect(f.session.snapshot().phase).toBe('denied');
  expect(f.session.selection().source).toEqual({ kind: 'device' });
  expect(f.authorize).toHaveBeenCalledOnce();
  expect(f.locate).toHaveBeenCalledOnce();
});

it.each(['confirmed', 'timeout', 'refused'])('waits for removal before applying a replacement scope and radius after a %s response', async outcome => {
  const f = fixture();
  await f.publish('worldwide');
  f.disconnect();
  const reply = f.reconnect();
  await f.session.start({ kind: 'device' }, 6);
  await f.session.resume();
  expect(f.authorize).not.toHaveBeenCalled();
  reply(null, success('worldwide'));
  await f.session.resume();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off']);
  expect(f.authorize).not.toHaveBeenCalled();
  if (outcome !== 'confirmed') {
    if (outcome === 'timeout') f.removals[0](timeout());
    else f.removals[0](null, { ok: false, code: 'HOST_REQUIRED' });
    await flush();
    expect(f.session.snapshot().revocationRetryable).toBe(true);
    expect(f.session.selection()).toEqual({ source: { kind: 'device' }, radius: 6 });
    f.session.retryRemoval();
    f.session.retryRemoval();
    await f.session.resume();
    expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off', 'nearby:off']);
    expect(f.session.snapshot().message).toContain('90 seconds');
    expect(f.authorize).not.toHaveBeenCalled();
    expect(f.locate).not.toHaveBeenCalled();
  }
  f.removals[f.removals.length - 1](null, { ok: true });
  await flush();
  expect(f.sent.slice(2 + f.removals.length)).toEqual([{ event: 'nearby:publish', input: { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 6 } }]);
  expect(f.authorize).toHaveBeenCalledOnce();
  expect(f.locate).toHaveBeenCalledOnce();
  f.room.close();
});

it('applies the latest edit during a removal retry without an early fix or a second retry', async () => {
  const f = fixture();
  await f.publish('worldwide');
  f.disconnect();
  await f.session.start({ kind: 'device' }, 17);
  f.reconnect()(null, success());
  f.removals[0](timeout());
  await flush();
  f.session.retryRemoval();
  await f.session.start({ kind: 'device' }, 6);
  expect(f.removals).toHaveLength(2);
  expect(f.authorize).not.toHaveBeenCalled();
  expect(f.locate).not.toHaveBeenCalled();
  f.removals[1](null, { ok: true });
  await flush();
  expect(f.sent.slice(4)).toEqual([{ event: 'nearby:publish', input: { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 6 } }]);
  expect(f.locate).toHaveBeenCalledOnce();
  f.room.close();
});

it.each(['link', 'nearby'])('keeps the withdrawal barrier when switching to Link only during retry and then choosing %s', async finalChoice => {
  const f = fixture();
  await f.publish('worldwide');
  f.disconnect();
  await f.session.start({ kind: 'device' }, 6);
  f.reconnect()(null, success());
  f.removals[0](timeout());
  await flush();
  f.session.retryRemoval();
  expect(f.removals).toHaveLength(2);
  f.session.stop();
  if (finalChoice === 'nearby') await f.session.start({ kind: 'device' }, 23);
  f.removals[1](null, { ok: true }); // superseded by Link only
  await flush();
  await f.session.resume();
  expect(f.authorize).not.toHaveBeenCalled();
  expect(f.locate).not.toHaveBeenCalled();
  expect(f.session.snapshot().message).toContain('90 seconds');
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off', 'nearby:off', 'nearby:off']);
  f.removals[2](null, { ok: true });
  await flush();
  expect(f.session.snapshot().revocationPending).toBeUndefined();
  if (finalChoice === 'nearby') {
    expect(f.sent.slice(5)).toEqual([{ event: 'nearby:publish', input: { schemaVersion: 2, cell: coarseNearbyCell(0, 0), radiusKm: 23 } }]);
    expect(f.authorize).toHaveBeenCalledOnce();
    expect(f.locate).toHaveBeenCalledOnce();
  } else {
    await vi.advanceTimersByTimeAsync(120_000);
    expect(f.session.selection().source).toBeNull();
    expect(f.authorize).not.toHaveBeenCalled();
    expect(f.locate).not.toHaveBeenCalled();
    expect(f.events().filter(event => event === 'nearby:publish')).toHaveLength(1);
  }
  f.room.close();
});

it('does not renew an expired invitation while hidden and obtains a fresh foreground fix', async () => {
  const f = fixture();
  await f.publish('nearby');
  f.disconnect();
  const reply = f.reconnect();
  f.page.visible = false;
  f.session.background();
  reply(null, success());
  await flush();
  expect(f.session.snapshot().phase).toBe('stale');
  expect(f.events()).toEqual(['nearby:publish', 'room:resume']);
  f.page.visible = true;
  await f.session.resume();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:publish']);
  expect(f.locate).toHaveBeenCalledTimes(2);
  f.room.close();
});

it('does not exchange discovery requests for a Link only Room', async () => {
  const f = fixture();
  f.disconnect();
  f.reconnect()(null, success());
  await flush();
  expect(f.sent).toEqual([{ event: 'room:resume', input: credentials }]);
  expect(f.done).toHaveBeenCalledWith(success());
  expect(f.authorize).not.toHaveBeenCalled();
  expect(f.session.snapshot().phase).toBe('off');
});

it('keeps observer-less snapshots bounded without a new prompt on reconnect', async () => {
  const f = fixture('snapshot');
  await f.publish('nearby');
  f.disconnect();
  f.reconnect()(null, success());
  expect(f.sent[1].input).toEqual(credentials);
  f.removals[0](null, { ok: true });
  await flush();
  await f.session.resume();
  expect(f.session.snapshot().phase).toBe('stale');
  expect(f.locate).toHaveBeenCalledOnce();
  expect(f.authorize).toHaveBeenCalledOnce();
});

it('withdraws a snapshot on a connected hidden page without holding or silently refreshing it', async () => {
  const f = fixture('snapshot');
  await f.publish('nearby');
  f.page.visible = false;
  f.session.background();
  expect(f.events()).toEqual(['nearby:publish', 'nearby:off']);
  f.removals[0](null, { ok: true });
  await vi.advanceTimersByTimeAsync(120_000);
  f.page.visible = true;
  await f.session.resume();
  expect(f.session.snapshot().phase).toBe('stale');
  expect(f.session.selection().source).toEqual({ kind: 'device' });
  expect(f.events()).toEqual(['nearby:publish', 'nearby:off']);
  expect(f.authorize).toHaveBeenCalledOnce();
  expect(f.locate).toHaveBeenCalledOnce();
  await f.publish('nearby');
  expect(f.events().slice(2)).toEqual(['nearby:publish']);
  f.room.close();
});

it('allows an explicit first browser fix while the permission observer still reports prompt', async () => {
  const f = fixture();
  f.permission.state = 'prompt';
  await f.publish('nearby');
  expect(f.events()).toEqual(['nearby:publish']);
  expect(f.locate).toHaveBeenCalledOnce();
  f.room.close();
});

it.each(['prompt', 'denied'])('withdraws instead of holding a stale grant reset to %s before the permission event', async state => {
  const f = fixture();
  await f.publish('nearby');
  f.permission.state = state;
  f.page.visible = false;
  f.session.background();
  expect(f.events()).toEqual(['nearby:publish', 'nearby:off']);
  f.removals[0](null, { ok: true });
  await flush();
  f.page.visible = true;
  await f.session.resume();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(f.events()).toEqual(['nearby:publish', 'nearby:off']);
  expect(f.locate).toHaveBeenCalledOnce();
  expect(f.authorize).toHaveBeenCalledOnce();
  f.room.close();
});

it('withdraws a hold if permission changes before the acknowledgement is applied', async () => {
  const f = fixture();
  await f.publish('nearby');
  f.page.visible = false;
  f.session.background();
  f.permission.state = 'prompt';
  await flush();
  expect(f.events()).toEqual(['nearby:publish', 'nearby:hold', 'nearby:off']);
  expect(f.session.snapshot().revocationPending).toBe(true);
  f.room.close();
});

it('waits for the Product gate on foreground recovery and retires the held invitation on denial', async () => {
  const f = fixture('product');
  await f.publish('nearby');
  f.disconnect();
  const reply = f.reconnect();
  f.page.visible = false;
  f.authorize.mockRejectedValueOnce(new Error('DENIED'));
  reply(null, success('nearby'));
  await flush();
  expect(f.authorize).toHaveBeenCalledOnce();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:hold']);
  f.page.visible = true;
  await f.session.resume();
  f.removals[0](null, { ok: true });
  await flush();
  await f.session.resume();
  expect(f.authorize).toHaveBeenCalledTimes(2);
  expect(f.locate).toHaveBeenCalledOnce();
  expect(f.session.snapshot().phase).toBe('denied');
});

it.each(['hidden', 'denied', 'prompt'])('discards a fresh fix when the browser reports %s before delivering its event', async state => {
  const f = fixture();
  await f.publish('nearby');
  let release!: (cell: string) => void;
  f.locate.mockImplementationOnce(
    () =>
      new Promise<string>(resolve => {
        release = resolve;
      })
  );
  f.disconnect();
  f.reconnect()(null, success('nearby'));
  await flush();
  if (state === 'hidden') f.page.visible = false;
  else f.permission.state = state;
  release(coarseNearbyCell(1, 1)!);
  await flush();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', state === 'hidden' ? 'nearby:hold' : 'nearby:off']);
  if (state !== 'hidden') {
    f.removals[0](null, { ok: true });
    await flush();
    await f.session.resume();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:off']);
    expect(f.locate).toHaveBeenCalledTimes(2);
    expect(f.authorize).toHaveBeenCalledOnce();
  }
  f.room.close();
});

it('ignores a refused hold from the previous connection after a successful new hold', async () => {
  const f = fixture();
  await f.publish('worldwide');
  const request = f.port.request;
  let stale!: Reply;
  f.port.request = (_event, _input, _options, reply) => {
    stale = reply;
  };
  f.page.visible = false;
  f.session.background();
  f.port.request = request;
  f.disconnect();
  f.reconnect()(null, success('worldwide'));
  await flush();
  stale(null, { ok: false, code: 'HOST_REQUIRED' });
  await flush();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'nearby:hold']);
  expect(f.session.snapshot().phase).toBe('active');
  f.room.close();
});

it('omits a long expired hold from reconnect and cannot renew it in the background', async () => {
  const f = fixture();
  await f.publish('worldwide');
  f.page.visible = false;
  f.session.background();
  await flush();
  f.disconnect();
  await vi.advanceTimersByTimeAsync(NEARBY_TTL_MS + 1);
  f.reconnect()(null, success());
  await flush();
  expect(f.sent.slice(2)).toEqual([{ event: 'room:resume', input: credentials }]);
  expect(f.session.snapshot().phase).toBe('stale');
  f.room.close();
});

it.each(['denied', 'wrong room', 'wrong connection', 'missing', 'malformed', 'invalid roster', 'wrong scope'])(
  'refuses discovery on %s host resume',
  async reason => {
    const f = fixture();
    await f.publish('nearby');
    f.disconnect();
    const reply = f.reconnect();
    if (reason === 'wrong connection') f.port.id = 'replacement';
    if (reason === 'missing') reply(new Error('Room acknowledgement missing'));
    else if (reason === 'malformed') reply(null, { ok: true, roomId: credentials.roomId });
    else if (reason === 'invalid roster') reply(null, { ...success('nearby'), listenerCount: 1, listeners: [null] });
    else if (reason === 'wrong scope') reply(null, success('worldwide'));
    else if (reason === 'denied') reply(null, { ok: false, error: 'Denied' });
    else reply(null, { ...success('nearby'), roomId: reason === 'wrong room' ? 'SECOND' : credentials.roomId });
    await f.session.resume();
    expect(f.events()).toEqual(['nearby:publish', 'room:resume']);
    expect(f.locate).toHaveBeenCalledOnce();
    if (reason === 'denied') expect(f.done).toHaveBeenCalledWith({ ok: false, error: 'Denied' });
    f.room.close();
  }
);

const timeout = () => new Error('operation has timed out');

it('never replays a scoped timeout retry after a stale heartbeat and offline Link only', async () => {
  const socket = io('http://localhost', { autoConnect: false, forceNew: true });
  socket.connected = true;
  socket.id = 'first';
  let expired = false;
  Object.defineProperty(socket.io, 'engine', { value: { transport: { name: 'polling', writable: true }, _hasPingExpired: () => expired } });
  const packet = vi.spyOn(socket.io, '_packet').mockImplementation(() => undefined);
  const room = new HostRoomSession(adaptSocketRealtime(socket), credentials.roomId, credentials.hostResumeToken, fixture().environment);
  const done = vi.fn();
  socket.on('disconnect', () => room.disconnected());
  socket.on('connect', () => room.resume(8000, done));
  const publication = room.nearby!.start({ kind: 'worldwide' }, 5);
  Reflect.get(socket, 'acks')[0](null, { ok: true, expiresInMs: NEARBY_TTL_MS });
  await publication;
  Reflect.get(socket, 'onclose').call(socket, 'transport close');
  Reflect.get(socket, 'onconnect').call(socket, 'second');
  await vi.advanceTimersByTimeAsync(7999);
  expect(packet.mock.calls[1][0].data).toEqual(['room:resume', { ...credentials, resumeDiscovery: 'worldwide' }]);
  expired = true;
  await vi.advanceTimersByTimeAsync(1);
  const queued = socket.sendBuffer.length;
  Reflect.get(socket, 'onclose').call(socket, 'ping timeout');
  room.nearby!.stop();
  expired = false;
  Reflect.get(socket, 'onconnect').call(socket, 'third');
  expect(queued).toBe(0);
  expect(packet.mock.calls.slice(2).map(([packet]) => packet.data)).toEqual([['room:resume', credentials]]);
  room.close();
});

it('recognizes the installed Socket.IO timeout and sends precisely two Room requests without buffering', async () => {
  const socket = io('http://localhost', { autoConnect: false, forceNew: true });
  socket.connected = true;
  socket.id = 'synthetic-connection';
  Object.defineProperty(socket.io, 'engine', { value: { transport: { name: 'polling', writable: true }, _hasPingExpired: () => false } });
  const packet = vi.spyOn(socket.io, '_packet').mockImplementation(() => undefined);
  const room = new HostRoomSession(adaptSocketRealtime(socket), credentials.roomId, credentials.hostResumeToken);
  const done = vi.fn();
  room.disconnected();
  room.resume(8000, done);
  await vi.advanceTimersByTimeAsync(7999);
  expect(packet).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(8001);
  expect(packet.mock.calls.map(([packet]) => packet.data)).toEqual([
    ['room:resume', credentials],
    ['room:resume', credentials]
  ]);
  expect(socket.sendBuffer).toHaveLength(0);
  expect(done).toHaveBeenCalledExactlyOnceWith();
  room.close();
});

it.each(scopes)('recomputes %s consent on the single timeout retry and ignores a late first success', async scope => {
  const f = fixture();
  await f.publish(scope);
  f.disconnect();
  const first = f.reconnect();
  f.session.stop();
  f.page.visible = false;
  first(timeout());
  expect(f.sent.slice(1)).toEqual([
    { event: 'room:resume', input: { ...credentials, resumeDiscovery: scope } },
    { event: 'room:resume', input: credentials }
  ]);
  first(null, success(scope));
  expect(f.done).not.toHaveBeenCalled();
  expect(f.removals).toHaveLength(0);
  f.resumes[0](null, success());
  expect(f.done).toHaveBeenCalledOnce();
  expect(f.events().slice(3)).toEqual(['nearby:off']);
  f.removals[0](null, { ok: true });
  await flush();
  expect(f.session.snapshot().revocationPending).toBeUndefined();
  f.room.close();
});

it('waits for the second host acknowledgement before refreshing unchanged consent', async () => {
  const f = fixture();
  await f.publish('nearby');
  f.disconnect();
  f.reconnect()(timeout());
  expect(f.sent[2]).toEqual(f.sent[1]);
  await f.session.resume();
  expect(f.locate).toHaveBeenCalledOnce();
  f.resumes[0](null, success('nearby'));
  await flush();
  expect(f.locate).toHaveBeenCalledTimes(2);
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'room:resume', 'nearby:publish']);
  expect(f.done).toHaveBeenCalledOnce();
  f.room.close();
});

it('stops after the second timeout without authorizing discovery or accepting late success', async () => {
  const f = fixture();
  await f.publish('nearby');
  f.disconnect();
  f.reconnect()(timeout());
  f.resumes[0](timeout());
  f.resumes[0](null, success('nearby'));
  await f.session.resume();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'room:resume']);
  expect(f.done).toHaveBeenCalledExactlyOnceWith();
  expect(f.locate).toHaveBeenCalledOnce();
  f.room.close();
});

it.each(['closed', 'disconnected', 'replaced'])('cannot retry an old timeout once the connection is %s', async state => {
  const f = fixture();
  await f.publish('worldwide');
  f.disconnect();
  const first = f.reconnect();
  if (state === 'closed') f.room.close();
  if (state === 'disconnected') f.disconnect();
  if (state === 'replaced') f.port.id = 'replacement';
  first(timeout());
  expect(f.events()).toEqual(['nearby:publish', 'room:resume']);
  expect(f.done).not.toHaveBeenCalled();
  f.room.close();
});

it('ignores a stale attempt and cannot send a late withdrawal against a replacement host on the same port', async () => {
  const f = fixture();
  await f.publish('nearby');
  f.disconnect();
  const stale = f.reconnect();
  f.disconnect();
  const latest = f.reconnect();
  stale(null, success('nearby'));
  await flush();
  expect(f.done).not.toHaveBeenCalled();
  f.session.stop();
  f.room.close();
  const next = new HostRoomSession(f.room.port, credentials.roomId, 'replacement', f.environment);
  await next.nearby!.start({ kind: 'worldwide' }, 5);
  latest(null, success('nearby'));
  f.session.stop();
  await f.publish('worldwide');
  await flush();
  expect(f.events()).toEqual(['nearby:publish', 'room:resume', 'room:resume', 'nearby:publish']);
  expect(next.nearby!.snapshot().phase).toBe('active');
  expect(f.done).not.toHaveBeenCalled();
  next.close();
});
