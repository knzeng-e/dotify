import { describe, expect, it } from 'vitest';
import { safeRoomDiagnostic } from '../../../shared/room-diagnostic.mjs';
import { adaptSocketRealtime, createSignalClient } from './signalClient';

describe('Room diagnostic disclosure', () => {
  const unsafe = {
    message: 'Private room',
    protocol: 'polkadot:',
    errorName: 'artist',
    hostName: 'Name',
    roomId: 'ABC234',
    listenerId: 'listener',
    errorText: 'stun:private',
    code: 'http://private',
    clock: 42
  };
  it('restricts each phase to one side of a live negotiation', () => {
    const phase = 'listener:ice-candidate-error';
    expect(safeRoomDiagnostic('host', { ...unsafe, phase })).toEqual({});
    expect(safeRoomDiagnostic('listener', { ...unsafe, phase: 'listener:unknown' })).toEqual({});
    const allowed = {
      phase,
      errorCode: 701,
      embedded: false,
      turnRelayAvailable: true,
      peerConnectionAvailable: true,
      connectionState: 'connected',
      iceConnectionState: 'failed',
      signalingState: 'have-local-offer',
      iceGatheringState: 'complete'
    };
    expect(safeRoomDiagnostic('listener', { ...unsafe, ...allowed })).toEqual(allowed);
    expect(safeRoomDiagnostic('host', { ...allowed, phase: 'host:ice-candidate-error' })).toEqual({ ...allowed, phase: 'host:ice-candidate-error' });
  });
  it('never promotes free text, unknown state, inherited fields or invented error codes', () => {
    const phase = 'host:ice-candidate-error';
    const record = Object.assign(Object.create({ embedded: true, iceGatheringState: 'new' }), {
      ...unsafe,
      phase,
      turnRelayAvailable: 1,
      peerConnectionAvailable: 'false',
      connectionState: 'secret',
      iceConnectionState: 'have-local-offer',
      signalingState: 'disconnected'
    });
    for (const errorCode of ['701', 702, 499, 100, Number.NaN, {}, -1, null]) {
      record.errorCode = errorCode;
      expect(safeRoomDiagnostic('host', record)).toEqual({ phase });
    }
    expect(safeRoomDiagnostic('host', { phase: 'host:create-offer-failed', errorCode: 701 })).toEqual({ phase: 'host:create-offer-failed' });
    for (const record of [null, undefined, [], Object.create({ phase }), 'phase', {}]) expect(safeRoomDiagnostic('host', record)).toEqual({});
  });
  it.each(['offline', 'expired', 'during send'])('never carries an old diagnostic into a later connection (%s)', scenario => {
    const socket = createSignalClient('http://127.0.0.1:8789', { protocol: 'http:', embedded: false, hostWebView: false, hostApiPort: false });
    const port = adaptSocketRealtime(socket);
    socket.emit('unrelated', 'queued');
    const previous = [...socket.sendBuffer];
    let checks = 0;
    if (scenario !== 'offline') {
      socket.connected = true;
      Object.assign(socket.io, { engine: { _hasPingExpired: () => scenario === 'expired' || ++checks > 1, transport: { writable: true } } });
    }
    port.emit('webrtc:diagnostic', { phase: 'listener:offer-timeout' });
    expect(socket.sendBuffer).toEqual(previous);
  });
});
