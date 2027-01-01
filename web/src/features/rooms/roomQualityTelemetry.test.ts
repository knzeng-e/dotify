import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearRoomQualityTelemetry,
  getRoomQualityTelemetrySnapshot,
  installRoomQualityTelemetry,
  publishCurrentPeerQuality,
  publishRoomQualityMetric,
  recordRoomQualityMetric,
  summarizeRoomPeerStats,
  type RoomQualityMetric,
  type RoomQualityTelemetryApi
} from './roomQualityTelemetry';

type TestTarget = EventTarget & {
  __DOTIFY_ROOM_QUALITY__?: RoomQualityTelemetryApi;
};

const joinedMetric: RoomQualityMetric = {
  phase: 'room-joined',
  role: 'listener',
  roomId: 'AB12CD',
  elapsedMs: 220,
  timestamp: 1_700_000_000_000,
  listenerCount: 1,
  socketTransport: 'websocket'
};

const pair = { id: 'pair', type: 'candidate-pair', state: 'succeeded', localCandidateId: 'local', remoteCandidateId: 'remote', currentRoundTripTime: 0.1 };
const transport = { id: 'transport', type: 'transport', selectedCandidatePairId: pair.id };
const local = { id: 'local', type: 'local-candidate', candidateType: 'relay' };
const remote = { id: 'remote', type: 'remote-candidate', candidateType: 'host' };

describe('room quality telemetry', () => {
  afterEach(() => {
    clearRoomQualityTelemetry();
  });

  it('records room quality metrics in a bounded frontend snapshot', () => {
    recordRoomQualityMetric(joinedMetric);
    recordRoomQualityMetric({
      phase: 'remote-audio-cued',
      role: 'listener',
      roomId: 'AB12CD',
      elapsedMs: 680,
      timestamp: 1_700_000_000_100
    });
    recordRoomQualityMetric({
      phase: 'peer-connected',
      role: 'listener',
      roomId: 'AB12CD',
      elapsedMs: 740,
      timestamp: 1_700_000_000_200,
      stats: { relay: true, localCandidateType: 'relay' }
    });

    expect(getRoomQualityTelemetrySnapshot()).toEqual({
      events: [
        joinedMetric,
        {
          phase: 'remote-audio-cued',
          role: 'listener',
          roomId: 'AB12CD',
          elapsedMs: 680,
          timestamp: 1_700_000_000_100
        },
        {
          phase: 'peer-connected',
          role: 'listener',
          roomId: 'AB12CD',
          elapsedMs: 740,
          timestamp: 1_700_000_000_200,
          stats: { relay: true, localCandidateType: 'relay' }
        }
      ],
      latestJoinToConnectedMs: 740,
      latestRemoteAudioMs: 680,
      relayConnectionCount: 1
    });
  });

  it('installs window event listeners and exposes the QA snapshot API', () => {
    const target = new EventTarget() as TestTarget;
    const cleanup = installRoomQualityTelemetry(target);

    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: joinedMetric }));
    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: { phase: 'bad' } }));

    expect(target.__DOTIFY_ROOM_QUALITY__?.snapshot().events).toEqual([{ ...joinedMetric, roomId: undefined }]);
    expect(getRoomQualityTelemetrySnapshot().events).toEqual([joinedMetric]);

    cleanup();
    expect(target.__DOTIFY_ROOM_QUALITY__).toBeUndefined();
    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: joinedMetric }));
    expect(getRoomQualityTelemetrySnapshot().events).toHaveLength(1);
  });

  it('keeps local room correlation and socket reconnect signals while omitting identifiers from QA exports', () => {
    const target = new EventTarget() as TestTarget;
    const cleanup = installRoomQualityTelemetry(target);
    const received: RoomQualityMetric[] = [];
    target.addEventListener('dotify:room-quality', event => received.push((event as CustomEvent<RoomQualityMetric>).detail));
    const metric = { ...joinedMetric, phase: 'room-join-started' as const, detail: 'socket-reconnect', peerId: 'private-peer', sdp: 'private-offer' };
    publishRoomQualityMetric(metric, target);
    publishRoomQualityMetric({ ...joinedMetric, phase: 'room-created', role: 'host' }, target);
    expect(received[0]).toMatchObject({ roomId: 'AB12CD', detail: 'socket-reconnect' });
    expect(JSON.stringify(received)).not.toContain('private');
    expect(getRoomQualityTelemetrySnapshot().events[1]).toMatchObject({ roomId: 'AB12CD', phase: 'room-created', role: 'host' });
    const snapshot = target.__DOTIFY_ROOM_QUALITY__!.snapshot();
    expect(snapshot.events[0]).not.toHaveProperty('roomId');
    expect(snapshot.events[0]).not.toHaveProperty('peerId');
    expect(JSON.stringify(snapshot)).not.toContain('AB12CD');
    cleanup();
  });

  it('projects only typed fields from both raw events and direct recordings', () => {
    const target = new EventTarget() as TestTarget;
    const cleanup = installRoomQualityTelemetry(target);
    const untrusted = {
      ...joinedMetric,
      phase: 'peer-connected' as const,
      roomId: '192.0.2.1',
      peerId: 'private-socket',
      socketTransport: 'private-transport',
      connectionState: 'private-state',
      iceConnectionState: 'private-ice-state',
      detail: 'private-error-message',
      sdp: 'private-session-description',
      stats: { relay: true, localCandidateType: 'private-candidate', remoteCandidateType: 'host', bytesReceived: 45, address: '192.0.2.1' }
    };
    Object.defineProperty(untrusted, 'toJSON', { value: () => 'private', enumerable: true });
    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: untrusted }));
    recordRoomQualityMetric(untrusted);
    const expected = {
      role: joinedMetric.role,
      phase: 'peer-connected',
      elapsedMs: joinedMetric.elapsedMs,
      listenerCount: joinedMetric.listenerCount,
      timestamp: joinedMetric.timestamp,
      stats: { relay: null, remoteCandidateType: 'host', bytesReceived: 45 }
    };
    expect(getRoomQualityTelemetrySnapshot().events).toEqual([expected, expected]);
    expect(target.__DOTIFY_ROOM_QUALITY__?.snapshot().relayConnectionCount).toBe(0);
    cleanup();
  });

  it('rejects invalid event identities and ignores non-numeric measurements or non-boolean TURN flags', () => {
    const target = new EventTarget() as TestTarget;
    const cleanup = installRoomQualityTelemetry(target);
    for (const patch of [{ timestamp: NaN }, { role: 'private' }, { phase: 'private' }]) {
      target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: { ...joinedMetric, ...patch } }));
    }
    const detail = {
      ...joinedMetric,
      phase: 'peer-connected',
      connectionState: 'connected',
      iceConnectionState: 'completed',
      elapsedMs: Infinity,
      turnRelayAvailable: 'private',
      stats: { localCandidateType: 'relay', bytesSent: 'private', packetsLost: -Infinity }
    };
    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail }));
    const { events, latestJoinToConnectedMs } = getRoomQualityTelemetrySnapshot();
    expect(latestJoinToConnectedMs).toBeNull();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ connectionState: 'connected', iceConnectionState: 'completed' });
    expect(events[0].turnRelayAvailable).toBeUndefined();
    expect(events[0].stats).toEqual({ relay: true, localCandidateType: 'relay' });
    cleanup();
  });

  it('isolates retained events and relay tallies from mutations before and after snapshot export', () => {
    const target = new EventTarget() as TestTarget;
    const cleanup = installRoomQualityTelemetry(target);
    const stats = { relay: true, localCandidateType: 'relay' };
    const event = { ...joinedMetric, phase: 'peer-connected', stats };
    target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: event }));
    event.phase = 'peer-failed';
    stats.relay = false;
    const api = target.__DOTIFY_ROOM_QUALITY__!;
    for (const snapshot of [api.snapshot(), getRoomQualityTelemetrySnapshot()]) {
      expect(snapshot.relayConnectionCount).toBe(1);
      snapshot.events[0].phase = 'peer-disconnected';
      snapshot.events[0].stats!.relay = false;
      snapshot.events.length = 0;
    }
    expect(api.snapshot().relayConnectionCount).toBe(1);
    api.clear();
    expect(getRoomQualityTelemetrySnapshot()).toMatchObject({ events: [], relayConnectionCount: 0 });
    cleanup();
  });

  it('does not count configured TURN, unsupported relay claims or disconnected peers as relay connections', () => {
    recordRoomQualityMetric({ ...joinedMetric, phase: 'ice-servers-resolved', turnRelayAvailable: true, iceServerCount: 3 });
    recordRoomQualityMetric({ ...joinedMetric, phase: 'peer-connected', stats: { relay: true } });
    recordRoomQualityMetric({ ...joinedMetric, phase: 'peer-disconnected', stats: { relay: true, localCandidateType: 'relay' } });
    const snapshot = getRoomQualityTelemetrySnapshot();
    expect(snapshot.relayConnectionCount).toBe(0);
    expect(snapshot.events[1].stats?.relay).toBeNull();
    expect(snapshot.events[2].stats?.relay).toBe(true);
  });

  it('keeps only the most recent telemetry records', () => {
    for (let index = 0; index < 210; index += 1) {
      recordRoomQualityMetric({ ...joinedMetric, elapsedMs: index });
    }

    const snapshot = getRoomQualityTelemetrySnapshot();
    expect(snapshot.events).toHaveLength(200);
    expect(snapshot.events[0].elapsedMs).toBe(10);
    expect(snapshot.events[snapshot.events.length - 1]?.elapsedMs).toBe(209);
  });

  it('summarizes listener WebRTC stats without exposing candidate addresses', () => {
    const report = new Map<string, Record<string, unknown>>([
      ['transport', { id: 'transport', type: 'transport', selectedCandidatePairId: 'pair-1' }],
      [
        'pair-1',
        {
          id: 'pair-1',
          type: 'candidate-pair',
          state: 'succeeded',
          localCandidateId: 'local-1',
          remoteCandidateId: 'remote-1',
          currentRoundTripTime: 0.083,
          availableOutgoingBitrate: 320_000
        }
      ],
      ['local-1', { id: 'local-1', type: 'local-candidate', candidateType: 'relay', address: '192.0.2.10' }],
      ['remote-1', { id: 'remote-1', type: 'remote-candidate', candidateType: 'srflx', address: '198.51.100.10' }],
      ['audio-in', { id: 'audio-in', type: 'inbound-rtp', kind: 'audio', jitter: 0.012, packetsLost: 2, packetsReceived: 144, bytesReceived: 8840 }]
    ]);

    expect(summarizeRoomPeerStats(report, 'listener')).toEqual({
      relay: true,
      localCandidateType: 'relay',
      remoteCandidateType: 'srflx',
      currentRoundTripTimeMs: 83,
      availableOutgoingBitrate: 320_000,
      jitterMs: 12,
      packetsLost: 2,
      packetsSent: undefined,
      packetsReceived: 144,
      bytesSent: undefined,
      bytesReceived: 8840
    });
  });

  it('summarizes host outbound and receiver-observed audio stats', () => {
    const report = [
      { id: 'pair-1', type: 'candidate-pair', selected: true, localCandidateId: 'local-1', remoteCandidateId: 'remote-1' },
      { id: 'local-1', type: 'local-candidate', candidateType: 'host' },
      { id: 'remote-1', type: 'remote-candidate', candidateType: 'host' },
      { id: 'audio-out', type: 'outbound-rtp', kind: 'audio', packetsSent: 88, bytesSent: 4096 },
      { id: 'remote-in', type: 'remote-inbound-rtp', kind: 'audio', roundTripTime: 0.044, jitter: 0.021, packetsLost: 1 }
    ];

    expect(summarizeRoomPeerStats(report, 'host')).toMatchObject({
      relay: false,
      localCandidateType: 'host',
      remoteCandidateType: 'host',
      currentRoundTripTimeMs: 44,
      jitterMs: 21,
      packetsLost: 1,
      packetsSent: 88,
      bytesSent: 4096
    });
  });

  it.each([
    ['succeeded alone', [pair]],
    ['a lone nomination', [{ ...pair, nominated: true }]],
    [
      'multiple nominations',
      [
        { ...pair, nominated: true },
        { ...pair, id: 'other', nominated: true }
      ]
    ],
    [
      'multiple selected flags',
      [
        { ...pair, selected: true },
        { ...pair, id: 'other', selected: true }
      ]
    ],
    ['conflicting transports', [transport, { ...transport, id: 'other-transport', selectedCandidatePairId: 'other' }, pair, { ...pair, id: 'other' }]],
    ['conflicting selectors', [transport, pair, { ...pair, id: 'other', selected: true }]],
    ['negative selection flag', [transport, { ...pair, selected: false }]],
    ['malformed selection flag', [transport, { ...pair, selected: 'false' }]],
    ['the same ID for both endpoints', [transport, { ...pair, remoteCandidateId: 'local' }]],
    ['failed pair', [transport, { ...pair, state: 'failed' }]],
    ['missing transport target', [transport, { ...pair, id: 'other', selected: true }]],
    ['wrong transport target', [transport, { ...pair, type: 'inbound-rtp' }]],
    ['duplicate pair IDs', [transport, pair, { ...pair, localCandidateId: 'other' }]]
  ] as const)('leaves the route unknown for %s regardless of report order', (_description, records) => {
    const report = [...records, local, remote, { type: 'inbound-rtp', kind: 'audio', packetsReceived: 12 }];
    for (const ordered of [report, [...report].reverse()]) {
      const summary = summarizeRoomPeerStats(ordered, 'listener');
      expect(summary.relay).toBeNull();
      expect(summary.localCandidateType).toBeUndefined();
      expect(summary.remoteCandidateType).toBeUndefined();
      expect(summary.currentRoundTripTimeMs).toBeUndefined();
      expect(summary.packetsReceived).toBe(12);
    }
  });

  it('uses the single explicit selection over unrelated successful checks and nominations', () => {
    const otherPair = { ...pair, id: 'other', nominated: true, localCandidateId: 'other-local' };
    const otherLocal = { ...local, id: 'other-local' };
    const report = [otherPair, otherLocal, transport, { ...pair, selected: true }, { ...local, candidateType: 'prflx' }, remote];
    expect(summarizeRoomPeerStats(report, 'host')).toMatchObject({ relay: false, localCandidateType: 'prflx', remoteCandidateType: 'host' });
  });

  it.each([
    ['only a local relay', [local], true],
    ['only a remote relay', [{ ...remote, candidateType: 'relay' }], true],
    ['only a remote direct candidate', [remote], null],
    ['only a local direct candidate', [{ ...local, candidateType: 'srflx' }], null],
    [
      'two direct candidates',
      [
        { ...local, candidateType: 'srflx' },
        { ...remote, candidateType: 'prflx' }
      ],
      false
    ],
    ['an invalid candidate type', [{ ...local, candidateType: 'candidate:private 192.0.2.10' }, remote], null],
    ['a candidate on the wrong side', [{ ...local, type: 'remote-candidate' }, remote], null],
    ['a duplicate candidate ID', [local, { ...local, candidateType: 'host' }, remote], null],
    ['no candidate records', [], null]
  ] as const)('classifies a selected pair with %s', (_description, candidates, expected) => {
    const summary = summarizeRoomPeerStats([transport, pair, ...candidates], 'listener');
    expect(summary.relay).toBe(expected);
    expect(JSON.stringify(summary)).not.toContain('private');
  });

  it('reports missing WebRTC statistics as unknown', () => {
    expect(summarizeRoomPeerStats(undefined, 'host')).toEqual({ relay: null });
  });

  it('discards non-finite times and totals without losing valid packet measurements', () => {
    const report = [
      { type: 'outbound-rtp', kind: 'audio', bytesSent: Number.MAX_VALUE, packetsSent: 8 },
      { type: 'outbound-rtp', kind: 'audio', bytesSent: Number.MAX_VALUE, packetsSent: 10 },
      { type: 'remote-inbound-rtp', kind: 'audio', jitter: Number.MAX_VALUE }
    ];
    expect(summarizeRoomPeerStats(report, 'host')).toEqual({ relay: null, packetsSent: 18 });
  });
});

describe('asynchronous peer samples', () => {
  afterEach(() => {
    vi.useRealTimers();
    clearRoomQualityTelemetry();
  });
  const change = { ...joinedMetric, phase: 'peer-connected' as const };
  const makePeer = () => ({
    connectionState: 'connected' as RTCPeerConnectionState,
    iceConnectionState: 'connected' as RTCIceConnectionState,
    getStats: async (): Promise<RTCStatsReport> => new Map()
  });

  it.each(['room change', 'peer replaced', 'peer closed', 'cleared'] as const)('drops a report after %s', async reason => {
    const peer = makePeer();
    const publish = vi.fn();
    let room = 'AB12CD';
    let active = peer;
    const pending = publishCurrentPeerQuality(change, peer, () => room === change.roomId && active === peer, publish);
    if (reason === 'room change') room = 'CD34EF';
    if (reason === 'peer replaced') active = makePeer();
    if (reason === 'peer closed') peer.connectionState = 'closed';
    if (reason === 'cleared') clearRoomQualityTelemetry();
    await pending;
    expect(publish).not.toHaveBeenCalled();
  });

  it.each(['checking', 'closed'] as const)('drops a pending read when an ICE-only peer changes to %s', async state => {
    const peer = makePeer();
    Reflect.deleteProperty(peer, 'connectionState');
    const publish = vi.fn();
    const pending = publishCurrentPeerQuality(change, peer, () => true, publish);
    peer.iceConnectionState = state;
    await pending;
    expect(publish).not.toHaveBeenCalled();
  });

  it('treats ICE completion as the same connected transition for an older WebView', async () => {
    const peer = makePeer();
    Reflect.deleteProperty(peer, 'connectionState');
    const publish = vi.fn();
    const pending = publishCurrentPeerQuality(change, peer, () => true, publish);
    peer.iceConnectionState = 'completed';
    await pending;
    expect(publish).toHaveBeenCalledWith(expect.objectContaining({ connectionState: 'connected' }));
  });

  it.each(['disconnected', 'failed'] as const)('reports an interruption synchronously before a rapid reconnect from %s', async state => {
    const peer = makePeer();
    const publish = vi.fn();
    const stale = publishCurrentPeerQuality(change, peer, () => true, publish);
    peer.connectionState = state;
    const interruption = publishCurrentPeerQuality({ ...change, phase: state === 'failed' ? 'peer-failed' : 'peer-disconnected' }, peer, () => true, publish);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0]).toMatchObject({ connectionState: state });
    expect(publish.mock.calls[0][0]).not.toHaveProperty('stats');
    peer.connectionState = 'connected';
    const recovered = publishCurrentPeerQuality({ ...change, timestamp: change.timestamp + 3 }, peer, () => true, publish);
    await Promise.all([stale, interruption, recovered]);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish.mock.calls[1][0]).toMatchObject({ timestamp: change.timestamp + 3, phase: 'peer-connected' });
  });

  it('only reports the latest transition for that peer while retaining independent listener timings', async () => {
    const peer = makePeer();
    const other = makePeer();
    const received: RoomQualityMetric[] = [];
    const publish = (e: RoomQualityMetric) => received.push(e);
    const stale = publishCurrentPeerQuality(change, peer, () => true, publish);
    const active = publishCurrentPeerQuality(change, other, () => true, publish);
    const current = publishCurrentPeerQuality({ ...change, timestamp: change.timestamp + 12 }, peer, () => true, publish);
    await Promise.all([stale, active, current]);
    expect(received.map(e => e.timestamp)).toEqual([change.timestamp, change.timestamp + 12]);
  });

  it('uses one later report when the selected route appears just after connection', async () => {
    vi.useFakeTimers();
    const report = new Map([transport, pair, local, remote].map(row => [row.id, row]));
    const peer = { ...makePeer(), getStats: vi.fn().mockResolvedValueOnce(new Map()).mockResolvedValue(report) };
    const publish = vi.fn();
    const pending = publishCurrentPeerQuality(change, peer, () => true, publish);
    await vi.runAllTimersAsync();
    await pending;
    expect(peer.getStats).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0]).toMatchObject({ ...change, stats: { relay: true } });
  });

  it('keeps the original connection time and an unknown route when the stats read never settles', async () => {
    vi.useFakeTimers();
    const peer = { ...makePeer(), getStats: vi.fn(() => new Promise<RTCStatsReport>(() => {})) };
    const publish = vi.fn();
    const pending = publishCurrentPeerQuality(change, peer, () => true, publish);
    await vi.advanceTimersByTimeAsync(1500);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0]).toMatchObject(change);
    expect(publish.mock.calls[0][0].stats?.relay ?? null).toBeNull();
    expect(peer.getStats).toHaveBeenCalledOnce();
    await pending;
  });

  it('does not resample a connection after clearing during the short observation window', async () => {
    vi.useFakeTimers();
    const peer = { ...makePeer(), getStats: vi.fn().mockResolvedValue(new Map()) };
    const publish = vi.fn();
    const pending = publishCurrentPeerQuality(change, peer, () => true, publish);
    await vi.advanceTimersByTimeAsync(10);
    clearRoomQualityTelemetry();
    await vi.runAllTimersAsync();
    await pending;
    expect(peer.getStats).toHaveBeenCalledOnce();
    expect(publish).not.toHaveBeenCalled();
  });

  it('keeps timing without claiming a route if the current browser refuses stats', async () => {
    const peer = makePeer();
    peer.getStats = async () => {
      throw new Error('device detail');
    };
    const publish = vi.fn();
    await publishCurrentPeerQuality(change, peer, () => true, publish);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0]).toEqual({ ...change, connectionState: 'connected', iceConnectionState: 'connected' });
    await publishCurrentPeerQuality(change, peer, () => false, publish);
    expect(publish).toHaveBeenCalledOnce();
  });
});
