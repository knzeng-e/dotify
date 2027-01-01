import { describe, expect, it, vi } from 'vitest';
import { HostedGuestObserver, type HostedGuest } from './hostedGuest';

function peer() {
  const rtc = Object.assign(new EventTarget(), {
    connectionState: 'new' as RTCPeerConnectionState | undefined,
    iceConnectionState: 'new' as RTCIceConnectionState
  });
  return {
    rtc: rtc as unknown as RTCPeerConnection,
    state(value: RTCPeerConnectionState | undefined, ice: RTCIceConnectionState = 'new') {
      rtc.connectionState = value;
      rtc.iceConnectionState = ice;
      rtc.dispatchEvent(new Event(value ? 'connectionstatechange' : 'iceconnectionstatechange'));
    }
  };
}

function probe() {
  const report = vi.fn<(v: HostedGuest | null) => void>();
  const observer = new HostedGuestObserver(report);
  const a = peer(),
    b = peer();
  const peers = new Map([
    ['A', a.rtc],
    ['B', b.rtc]
  ]);
  const current = () => report.mock.lastCall?.[0] ?? null;
  return { a, b, peers, report, current, observer };
}

describe('one consenting test guest', () => {
  it('discards the first connection as soon as the roster grows and cannot attribute its marks to a failed replacement', () => {
    const { a, b, peers, observer, current } = probe();
    observer.pairing('A', 1);
    observer.listen('A', a.rtc);
    expect(current()).toBeNull();
    a.state('connected');
    const first = current();
    expect(first?.connection.active).toBe(true);
    observer.roster([{ id: 'A' }], 1, peers);
    expect(current()).toBe(first);
    observer.pairing('B', 2);
    expect(first?.connection.active).toBe(false);
    observer.listen('B', b.rtc);
    observer.roster([{ id: 'A' }, { id: 'B' }], 2, peers);
    b.state('failed');
    observer.reset();
    observer.roster([{ id: 'B' }], 1, peers);
    a.state('connected');
    expect(current()).toBeNull();
    b.state('connected');
    expect(current()?.peerId).toBe('B');
    expect(current()?.connection).not.toBe(first?.connection);
    expect(first?.connection.active).toBe(false);
  });

  it('revokes an old click immediately and assigns a new handle across interruptions or a same-ID offer', () => {
    const { a, b, observer, peers, current } = probe();
    observer.roster([{ id: 'A' }], 1, peers);
    a.state('connected');
    const first = current();
    a.rtc.dispatchEvent(new Event('iceconnectionstatechange'));
    expect(current()).toBe(first);
    a.state('disconnected');
    a.state('connected');
    const second = current();
    expect(second?.connection.active).toBe(true);
    expect(first?.connection.active).toBe(false);
    observer.pairing('A', 1);
    observer.listen('A', b.rtc);
    expect(second?.connection.active).toBe(false);
    a.state('connected');
    expect(current()).toBeNull();
    b.state('connected');
    const third = current();
    expect(third?.connection.active).toBe(true);
    expect(third?.connection).not.toBe(second?.connection);
    observer.reset();
    expect(third?.connection.active).toBe(false);
    expect(current()).toBeNull();
  });

  it('rejects ambiguous counts and accepts ICE-only WebViews only with an actual connected guest', () => {
    const { a, observer, current, peers } = probe();
    a.state(undefined, 'completed');
    observer.roster([{ id: 'A' }], 2, peers);
    expect(current()).toBeNull();
    observer.roster([{ id: 'A' }, { id: 'B' }], 1, peers);
    expect(current()).toBeNull();
    observer.roster([{ id: 'A' }], 1, peers);
    const ice = current();
    expect(ice?.connection.active).toBe(true);
    a.state('connecting', 'completed');
    expect(current()).toBeNull();
    expect(ice?.connection.active).toBe(false);
  });
});
