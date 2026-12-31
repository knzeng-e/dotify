import { describe, expect, it, vi } from 'vitest';
import { io } from 'socket.io-client';
import { adaptSocketRealtime } from './signalClient';

function setup(writable = true) {
  const socket = io('http://localhost', { autoConnect: false, forceNew: true });
  socket.connected = true;
  Object.defineProperty(socket.io, 'engine', { value: { transport: { name: 'polling', writable }, _hasPingExpired: () => false } });
  const packet = vi.spyOn(socket.io, '_packet').mockImplementation(() => undefined);
  return { socket, packet, port: adaptSocketRealtime(socket) };
}

describe('Socket.IO realtime port', () => {
  it.each([0, 1])('never flushes a tip notification on reconnect if the heartbeat expired at check %i', index => {
    const { socket, port, packet } = setup();
    let n = 0;
    socket.io.engine._hasPingExpired = () => n++ >= index;
    const reply = vi.fn();
    port.request('room:tip-notify', { runtime: 'mock', hash: 'transaction', announcementKey: 'private' }, { connectedOnly: true, timeoutMs: 100 }, reply);
    expect(socket.sendBuffer).toHaveLength(0);
    Reflect.get(socket, 'onclose').call(socket, 'ping timeout');
    socket.io.engine._hasPingExpired = () => false;
    Reflect.get(socket, 'onconnect').call(socket, 'new');
    expect(packet).not.toHaveBeenCalled();
    expect(reply).toHaveBeenCalledExactlyOnceWith(expect.any(Error), undefined);
  });

  it('lets a tip quote reach the current polling connection under backpressure', () => {
    const { port, packet } = setup(false);
    const input = { runtime: 'mock', contentHash: 'hash', trackOnly: true } as const;
    port.request('room:tip-quote', input, { timeoutMs: 100, connectedOnly: true }, vi.fn());
    expect(packet).toHaveBeenCalledWith(expect.objectContaining({ data: ['room:tip-quote', input] }));
  });

  it('delivers connected chat during polling backpressure instead of dropping it', () => {
    const { socket, packet, port } = setup(false);
    const reply = vi.fn();
    port.request('room:chat', { text: 'Hello' }, { timeoutMs: 100, connectedOnly: true }, reply);
    expect(packet).toHaveBeenCalledOnce();
    Reflect.get(socket, 'acks')[0](null, { ok: true });
    expect(reply).toHaveBeenCalledWith(null, { ok: true });
    expect(socket.sendBuffer).toHaveLength(0);
  });

  it('refuses disconnected chat without buffering a reconnect send', () => {
    const { socket, packet, port } = setup();
    socket.connected = false;
    const reply = vi.fn();
    port.request('room:chat', { text: 'Hello' }, { timeoutMs: 100, connectedOnly: true }, reply);
    expect(reply).toHaveBeenCalledWith(expect.any(Error), undefined);
    expect(packet).not.toHaveBeenCalled();
    expect(socket.sendBuffer).toHaveLength(0);
  });
  it('preserves ack success and does not reinterpret application denials', () => {
    const { socket, port } = setup();
    const reply = vi.fn();
    port.request('room:join', { roomId: 'ABC123', displayName: 'Guest' }, { timeoutMs: 100 }, reply);
    Reflect.get(socket, 'acks')[0](null, { ok: false, error: 'Room full' });
    expect(reply).toHaveBeenCalledWith(null, { ok: false, error: 'Room full' });
    expect(port.transportName).toBe('polling');
  });

  it('times out dropped volatile text without buffering an automatic resend', async () => {
    const { socket, packet, port } = setup(false);
    const reply = vi.fn();
    const completed = new Promise<void>(resolve => {
      port.request('room:chat', { text: 'Hello' }, { timeoutMs: 5, volatile: true }, (error, response) => {
        reply(error, response);
        resolve();
      });
    });
    await completed;
    expect(reply).toHaveBeenCalledWith(expect.any(Error), undefined);
    expect(packet).not.toHaveBeenCalled();
    expect(socket.sendBuffer).toHaveLength(0);
  });

  it('treats an empty acknowledgement as unconfirmed delivery', () => {
    const { socket, port } = setup();
    const reply = vi.fn();
    port.request('room:chat', { text: 'Hello' }, { timeoutMs: 100 }, reply);
    Reflect.get(socket, 'acks')[0](null, null);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ message: 'Room acknowledgement missing' }), undefined);
  });

  it('applies the join snapshot before the next live lineup event in the same turn', () => {
    const { socket, port } = setup();
    let lineup = 'initial';
    port.request('room:join', { roomId: 'ABC123', displayName: 'Guest' }, { timeoutMs: 100 }, () => {
      lineup = 'join snapshot';
    });
    port.on('room:lineup', () => {
      lineup = 'new live state';
    });
    Reflect.get(socket, 'acks')[0](null, { ok: true });
    expect(lineup).toBe('join snapshot');
    socket.listeners('room:lineup').forEach(handler => handler([]));
    expect(lineup).toBe('new live state');
  });

  it('unsubscribes and keeps latest full snapshots on the authoritative path', () => {
    const { socket, port } = setup();
    const onLineup = vi.fn();
    port.on('room:lineup', onLineup);
    // Deliberately missing an intermediate snapshot does not require applying deltas.
    socket.listeners('room:lineup').forEach(handler => handler([{ trackId: 'newest' }]));
    expect(onLineup).toHaveBeenLastCalledWith([{ trackId: 'newest' }]);
    port.off('room:lineup', onLineup);
    socket.listeners('room:lineup').forEach(handler => handler([]));
    expect(onLineup).toHaveBeenCalledOnce();
  });
});
