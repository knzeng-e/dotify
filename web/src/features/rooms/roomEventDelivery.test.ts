import { describe, expect, it, vi } from 'vitest';
import { adaptSocketRealtime, createSignalClient, publishPlayerState } from './signalClient';

const hash = `0x${'a'.repeat(64)}` as const;
const track = { title: 'Previous', artist: 'Artist', hash, duration: 60, updatedAt: 1, bulletinRef: '' };
const lineup = [{ trackId: 'previous', title: track.title, artist: track.artist, hash }];
const state = { playing: false, currentTime: 42, duration: 60, updatedAt: 1 };
const updates = [
  ['presence:solo', { trackHash: hash }],
  ['presence:solo', { trackHash: null }],
  ['room:track', track],
  ['room:track', null],
  ['room:lineup', lineup],
  ['room:playback-mode', { playbackMode: 'full' }],
  ['player:state', state],
  ['host:heartbeat'],
  ['listener:ready'],
  ['room:stream-ready'],
  ['webrtc:offer', { targetId: 'old-guest', offer: { type: 'offer', sdp: 'old-offer' } }],
  ['webrtc:answer', { targetId: 'old-host', answer: { type: 'answer', sdp: 'old-answer' } }],
  ['webrtc:ice-candidate', { targetId: 'old-host', candidate: { candidate: 'old-route' } }],
  ['peer:connected', { targetId: 'old-host' }],
  ['webrtc:diagnostic', { phase: 'listener:offer-timeout' }]
] as const;

// Keep the installed Socket.IO client's buffer, volatile flags and reconnect
// order. Replace only the polling transport and the manager's network write.
function setup() {
  const socket = createSignalClient('http://127.0.0.1:8789', { protocol: 'http:', embedded: false, hostWebView: true, hostApiPort: false });
  const expired = vi.fn(() => false);
  const transport = { name: 'polling', writable: true };
  Object.assign(socket.io, { engine: { _hasPingExpired: expired, transport } });
  const packets = vi.spyOn(socket.io, '_packet').mockImplementation(() => undefined);
  const sent = () => packets.mock.calls.map(([packet]) => packet.data);
  return { socket, port: adaptSocketRealtime(socket), expired, transport, sent };
}

describe('Listening events belong to the current connection', () => {
  it.each(['offline', 'expired', 'during send'])('keeps stale updates out of the reconnect buffer (%s)', scenario => {
    const { socket, port, expired, sent } = setup();
    socket.emit('unrelated', 'queued');
    const previous = [...socket.sendBuffer];
    socket.connected = scenario !== 'offline';
    expired.mockReturnValue(true);
    for (const [event, ...args] of updates) {
      // In the race only Socket.IO's second check sees the expired heartbeat.
      if (scenario === 'during send') expired.mockReturnValueOnce(false);
      port.emit(event, ...args);
    }
    if (scenario === 'during send') expired.mockReturnValueOnce(false);
    port.emitVolatile('player:state', state);
    expect(sent()).toEqual([]);
    expect(socket.sendBuffer).toEqual(previous);
    Reflect.get(socket, 'onclose').call(socket, 'ping timeout');
    expired.mockReturnValue(false);
    Reflect.get(socket, 'onconnect').call(socket, 'replacement');
    expect(sent()).toEqual([['unrelated', 'queued']]);
  });

  it.each([null, `0x${'b'.repeat(64)}`])('reconnect sends only the current solo declaration when trackHash is %s', trackHash => {
    const { socket, port, expired, sent } = setup();
    socket.emit('unrelated', 'queued');
    socket.connected = true;
    expired.mockReturnValue(true);
    port.emit('presence:solo', { trackHash: hash });
    socket.connected = false;
    expired.mockReturnValue(false);
    // As in useSession, a listener who paused offline has nothing to declare.
    port.on('connect', () => {
      if (trackHash) port.emit('presence:solo', { trackHash });
    });
    // Socket.IO flushes its send buffer before calling the connect handler.
    Reflect.get(socket, 'onconnect').call(socket, 'new-connection');
    expect(sent()).toEqual([['unrelated', 'queued'], ...(trackHash ? [['presence:solo', { trackHash }]] : [])]);
    expect(socket.sendBuffer).toEqual([]);
  });

  it('keeps live updates behind a busy polling write and drops only volatile samples', () => {
    const { socket, port, expired, transport, sent } = setup();
    socket.connected = true;
    transport.writable = false;
    // Rejecting a stale sample must not leave the volatile flag on the next send.
    expired.mockReturnValueOnce(true);
    publishPlayerState(port, state, false);
    for (const [event, ...args] of updates) port.emit(event, ...args);
    publishPlayerState(port, state, false);
    expect(sent()).toEqual(updates);
    transport.writable = true;
    publishPlayerState(port, state, false);
    expect(sent()).toEqual([...updates, ['player:state', state]]);
    expect(socket.sendBuffer).toEqual([]);
  });
});
