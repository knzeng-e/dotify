import { listenerPeerState } from './roomState';

export type RoomQualityRole = (typeof roomQualityRoles)[number];
export type RoomQualityPhase = (typeof roomQualityPhases)[number];

export type RoomPeerStatsSummary = {
  relay: boolean | null;
  localCandidateType?: string;
  remoteCandidateType?: string;
  currentRoundTripTimeMs?: number;
  availableOutgoingBitrate?: number;
  jitterMs?: number;
  packetsLost?: number;
  packetsSent?: number;
  packetsReceived?: number;
  bytesSent?: number;
  bytesReceived?: number;
};

export type RoomQualityMetric = {
  phase: RoomQualityPhase;
  role: RoomQualityRole;
  timestamp: number;
  roomId?: string;
  peerId?: string;
  elapsedMs?: number;
  listenerCount?: number;
  retryCount?: number;
  turnRelayAvailable?: boolean;
  iceServerCount?: number;
  socketTransport?: string;
  connectionState?: string;
  iceConnectionState?: string;
  stats?: RoomPeerStatsSummary;
  detail?: string;
};

export type RoomQualityTelemetrySnapshot = {
  events: RoomQualityMetric[];
  latestJoinToConnectedMs: number | null;
  latestRemoteAudioMs: number | null;
  relayConnectionCount: number;
};

export type RoomQualityTelemetryApi = {
  snapshot: () => RoomQualityTelemetrySnapshot;
  clear: () => void;
};

type RoomQualityTelemetryTarget = EventTarget & {
  __DOTIFY_ROOM_QUALITY__?: RoomQualityTelemetryApi;
};

type StatsRecord = Record<string, unknown> & { id?: string; type?: string };

declare global {
  interface Window {
    __DOTIFY_ROOM_QUALITY__?: RoomQualityTelemetryApi;
  }
}

const MAX_ROOM_QUALITY_EVENTS = 200;
const roomQualityRoles = ['host', 'listener'] as const;
const roomQualityPhases = [
  'room-create-started',
  'room-created',
  'room-join-started',
  'room-joined',
  'room-rejoined',
  'ice-servers-resolved',
  'listener-ready',
  'offer-sent',
  'offer-received',
  'answer-sent',
  'stream-ready',
  'remote-track',
  'remote-audio-cued',
  'peer-connected',
  'peer-disconnected',
  'peer-failed',
  'connection-timeout',
  'retry-requested',
  'host-reconnecting',
  'host-online',
  'room-closed'
] as const;
const roomQualityDetails = [
  'socket-reconnect',
  'signal-disconnect',
  'joined',
  'Live',
  'Connecting audio',
  'Retrying live audio',
  'connection-timeout',
  'offer-timeout',
  'create-offer-failed',
  'prepare-answer',
  'resolve-ice',
  'create-peer',
  'set-remote-description',
  'flush-remote-candidates',
  'create-answer',
  'set-local-description',
  'send-answer',
  'Room closed',
  'Room expired',
  'Host connection lost',
  'Host left the room'
];
const candidateTypes = ['host', 'srflx', 'prflx', 'relay'];

let roomQualityEvents: RoomQualityMetric[] = [];
type QualityPeer = Pick<RTCPeerConnection, 'connectionState' | 'iceConnectionState' | 'getStats'>;
let latestRead = new WeakMap<QualityPeer, symbol>();

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function allowed<T extends string>(value: unknown, choices: readonly T[]): T | undefined {
  return choices.find(choice => choice === value);
}

function routeSummary(local: unknown, remote: unknown): RoomPeerStatsSummary {
  const localCandidateType = allowed(local, candidateTypes);
  const remoteCandidateType = allowed(remote, candidateTypes);
  let relay: boolean | null = null;
  if (localCandidateType === 'relay' || remoteCandidateType === 'relay') relay = true;
  else if (localCandidateType && remoteCandidateType) relay = false;
  return { relay, localCandidateType, remoteCandidateType };
}

function projectPeerStats(value: unknown): RoomPeerStatsSummary | undefined {
  if (!isRecord(value)) return;
  return {
    ...routeSummary(value.localCandidateType, value.remoteCandidateType),
    currentRoundTripTimeMs: numberValue(value.currentRoundTripTimeMs),
    availableOutgoingBitrate: numberValue(value.availableOutgoingBitrate),
    jitterMs: numberValue(value.jitterMs),
    packetsLost: numberValue(value.packetsLost),
    packetsSent: numberValue(value.packetsSent),
    packetsReceived: numberValue(value.packetsReceived),
    bytesSent: numberValue(value.bytesSent),
    bytesReceived: numberValue(value.bytesReceived)
  };
}

// Custom events are page input. Never retain a caller-owned object, free text
// or a socket ID. Room codes correlate Product and first-sound checks locally.
function projectMetric(value: unknown): RoomQualityMetric | undefined {
  if (!isRecord(value)) return;
  const phase = allowed(value.phase, roomQualityPhases);
  const role = allowed(value.role, roomQualityRoles);
  const { timestamp, roomId, turnRelayAvailable } = value;
  if (!phase || !role || !isFiniteNumber(timestamp)) return;
  return {
    phase,
    role,
    timestamp,
    roomId: typeof roomId === 'string' && /^[A-Z0-9]{1,12}$/.test(roomId) ? roomId : undefined,
    elapsedMs: numberValue(value.elapsedMs),
    listenerCount: numberValue(value.listenerCount),
    retryCount: numberValue(value.retryCount),
    turnRelayAvailable: typeof turnRelayAvailable === 'boolean' ? turnRelayAvailable : undefined,
    iceServerCount: numberValue(value.iceServerCount),
    socketTransport: allowed(value.socketTransport, ['websocket', 'polling']),
    connectionState: allowed(value.connectionState, ['new', 'connecting', 'connected', 'disconnected', 'failed', 'closed']),
    iceConnectionState: allowed(value.iceConnectionState, ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed']),
    stats: projectPeerStats(value.stats),
    detail: allowed(value.detail, roomQualityDetails)
  };
}

function pushBounded<T>(items: T[], item: T, maxItems: number): T[] {
  const next = [...items, item];
  return next.length > maxItems ? next.slice(next.length - maxItems) : next;
}

function numberValue(value: unknown): number | undefined {
  return isFiniteNumber(value) ? value : undefined;
}

function secondsToMs(value: unknown): number | undefined {
  const seconds = numberValue(value);
  return seconds === undefined ? undefined : numberValue(Math.round(seconds * 1000));
}

function collectStats(report: unknown): StatsRecord[] {
  if (!report) return [];
  const stats: StatsRecord[] = [];

  if (typeof (report as { forEach?: unknown }).forEach === 'function') {
    (report as { forEach: (callback: (value: unknown) => void) => void }).forEach(value => {
      if (isRecord(value)) stats.push(value as StatsRecord);
    });
    return stats;
  }

  if (Symbol.iterator in Object(report)) {
    for (const entry of report as Iterable<unknown>) {
      const stat = Array.isArray(entry) ? entry[1] : entry;
      if (isRecord(stat)) stats.push(stat as StatsRecord);
    }
  }

  return stats;
}

function sumNumber(stats: StatsRecord[], field: string): number | undefined {
  let total = 0;
  let seen = false;
  for (const stat of stats) {
    const value = numberValue(stat[field]);
    if (value === undefined) continue;
    total += value;
    seen = true;
  }
  return seen ? numberValue(total) : undefined;
}

function firstMs(stats: StatsRecord[], field: string): number | undefined {
  for (const stat of stats) {
    const value = secondsToMs(stat[field]);
    if (value !== undefined) return value;
  }
  return undefined;
}

function indexStats(stats: StatsRecord[]) {
  const byId = new Map<string, StatsRecord | undefined>();
  for (const stat of stats) {
    if (typeof stat.id !== 'string' || !stat.id) continue;
    byId.set(stat.id, byId.has(stat.id) ? undefined : stat);
  }
  return byId;
}

function findSelectedPair(stats: StatsRecord[], byId: Map<string, StatsRecord | undefined>): StatsRecord | undefined {
  // Succeeded and nominated pairs can be stale or unused. Every explicit
  // selector must resolve to the same pair, regardless of report order.
  let selected: StatsRecord | undefined;
  for (const stat of stats) {
    let pair: StatsRecord | undefined;
    if (stat.type === 'transport' && stat.selectedCandidatePairId !== undefined) {
      if (typeof stat.selectedCandidatePairId !== 'string') return;
      pair = byId.get(stat.selectedCandidatePairId);
    } else if (stat.type === 'candidate-pair' && stat.selected === true) {
      if (stat.id !== undefined && byId.get(stat.id) !== stat) return;
      pair = stat;
    } else continue;
    if (pair?.type !== 'candidate-pair' || (selected && selected !== pair)) return;
    if (pair.selected !== undefined && pair.selected !== true) return;
    if (pair.state !== undefined && pair.state !== 'succeeded') return;
    if (pair.localCandidateId !== undefined && pair.localCandidateId === pair.remoteCandidateId) return;
    selected = pair;
  }
  return selected;
}

function audioStats(stats: StatsRecord[], type: string): StatsRecord[] {
  return stats.filter(stat => stat.type === type && (stat.kind === 'audio' || stat.mediaType === 'audio'));
}

export function clearRoomQualityTelemetry(): void {
  latestRead = new WeakMap();
  roomQualityEvents = [];
}

function ingestMetric(value: unknown): void {
  const metric = projectMetric(value);
  if (metric) roomQualityEvents = pushBounded(roomQualityEvents, metric, MAX_ROOM_QUALITY_EVENTS);
}

export function recordRoomQualityMetric(metric: RoomQualityMetric): void {
  ingestMetric(metric);
}

function snapshot(includeRoomId: boolean): RoomQualityTelemetrySnapshot {
  const latestJoin = [...roomQualityEvents].reverse().find(metric => metric.phase === 'peer-connected' && metric.role === 'listener');
  const latestRemoteAudio = [...roomQualityEvents].reverse().find(metric => metric.phase === 'remote-audio-cued');
  return {
    events: roomQualityEvents.map(({ roomId, stats, ...event }) => ({
      ...event,
      ...(includeRoomId && roomId ? { roomId } : {}),
      ...(stats ? { stats: { ...stats } } : {})
    })),
    latestJoinToConnectedMs: latestJoin?.elapsedMs ?? null,
    latestRemoteAudioMs: latestRemoteAudio?.elapsedMs ?? null,
    relayConnectionCount: roomQualityEvents.filter(metric => metric.phase === 'peer-connected' && metric.stats?.relay === true).length
  };
}

export function getRoomQualityTelemetrySnapshot(): RoomQualityTelemetrySnapshot {
  return snapshot(true);
}

export function installRoomQualityTelemetry(target: RoomQualityTelemetryTarget | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!target) return () => undefined;

  const handleMetric = (event: Event) => {
    ingestMetric((event as CustomEvent<unknown>).detail);
  };
  const telemetryApi: RoomQualityTelemetryApi = {
    snapshot: () => snapshot(false),
    clear: clearRoomQualityTelemetry
  };

  target.__DOTIFY_ROOM_QUALITY__ = telemetryApi;
  target.addEventListener('dotify:room-quality', handleMetric);

  return () => {
    target.removeEventListener('dotify:room-quality', handleMetric);
    if (target.__DOTIFY_ROOM_QUALITY__ === telemetryApi) {
      delete target.__DOTIFY_ROOM_QUALITY__;
    }
  };
}

export function publishRoomQualityMetric(
  metric: RoomQualityMetric,
  target: Pick<EventTarget, 'dispatchEvent'> | undefined = typeof window === 'undefined' ? undefined : window
): void {
  if (!target || typeof CustomEvent !== 'function') return;
  const detail = projectMetric(metric);
  if (detail) target.dispatchEvent(new CustomEvent('dotify:room-quality', { detail }));
}

// getStats is optional evidence. Never let a stalled report suppress the
// timing indefinitely or force another request while a read is outstanding.
async function connectedStats(peer: QualityPeer, role: RoomQualityRole) {
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    const report = await Promise.race([
      peer.getStats(),
      new Promise<undefined>(resolve => {
        deadline = setTimeout(() => resolve(undefined), 500);
      })
    ]);
    return report && summarizeRoomPeerStats(report, role);
  } catch {
    return undefined;
  } finally {
    clearTimeout(deadline);
  }
}

// A slow browser report can resolve after a retry, a Room switch, or Clear.
// Keep the original transition time, and report only for the same live peer.
export async function publishCurrentPeerQuality(
  metric: Omit<RoomQualityMetric, 'stats' | 'connectionState' | 'iceConnectionState'>,
  peer: QualityPeer,
  isCurrent: () => boolean,
  publish = publishRoomQualityMetric
) {
  if (!isCurrent()) return;
  const connectionState = listenerPeerState(peer);
  if (connectionState === 'closed') return;
  const event: RoomQualityMetric = { ...metric, connectionState, iceConnectionState: peer.iceConnectionState };
  // An interruption invalidates the first-sound sample immediately, even
  // if the peer recovers before an outstanding stats read returns.
  if (metric.phase !== 'peer-connected') {
    latestRead.delete(peer);
    publish(event);
    return;
  }
  const id = Symbol();
  latestRead.set(peer, id);
  const current = () => latestRead.get(peer) === id && isCurrent() && listenerPeerState(peer) === connectionState;
  event.stats = await connectedStats(peer, event.role);
  if (!current()) return;
  if (event.stats?.relay === null) {
    // Transport selection can lag the browser's connected signal. Check
    // one more complete report without combining candidates across reads.
    await new Promise(resolve => setTimeout(resolve, 250));
    if (!current()) return;
    event.stats = (await connectedStats(peer, event.role)) ?? event.stats;
    if (!current()) return;
  }
  latestRead.delete(peer);
  publish(event);
}

export function summarizeRoomPeerStats(report: unknown, role: RoomQualityRole): RoomPeerStatsSummary {
  const stats = collectStats(report);
  const byId = indexStats(stats);
  const selectedPair = findSelectedPair(stats, byId);
  const localCandidate = typeof selectedPair?.localCandidateId === 'string' ? byId.get(selectedPair.localCandidateId) : undefined;
  const remoteCandidate = typeof selectedPair?.remoteCandidateId === 'string' ? byId.get(selectedPair.remoteCandidateId) : undefined;
  const outbound = audioStats(stats, 'outbound-rtp');
  const inbound = audioStats(stats, 'inbound-rtp');
  const remoteInbound = audioStats(stats, 'remote-inbound-rtp');
  const receiverObservedAudio = role === 'host' ? remoteInbound : inbound;
  const roundTripTimeMs = secondsToMs(selectedPair?.currentRoundTripTime) ?? firstMs(remoteInbound, 'roundTripTime');

  return {
    ...routeSummary(
      localCandidate?.type === 'local-candidate' ? localCandidate.candidateType : undefined,
      remoteCandidate?.type === 'remote-candidate' ? remoteCandidate.candidateType : undefined
    ),
    currentRoundTripTimeMs: roundTripTimeMs,
    availableOutgoingBitrate: numberValue(selectedPair?.availableOutgoingBitrate),
    jitterMs: firstMs(receiverObservedAudio, 'jitter'),
    packetsLost: sumNumber(receiverObservedAudio, 'packetsLost'),
    packetsSent: sumNumber(outbound, 'packetsSent'),
    packetsReceived: sumNumber(inbound, 'packetsReceived'),
    bytesSent: sumNumber(outbound, 'bytesSent'),
    bytesReceived: sumNumber(inbound, 'bytesReceived')
  };
}
