import {
  clearMediaSessionObservations,
  mediaSessionObservations,
  serializeAudioOutput,
  type MediaSessionObservation
} from '../player/mediaSessionObservations';
import { sanitizeHostSoftwareObservation, type HostSoftwareObservation } from '../productHost/productHostInfo';
import {
  clearSystemArtworkObservations,
  systemArtworkObservations,
  serializeSystemArtworkObservations,
  type SystemArtworkObservation
} from '../player/systemArtworkObservation';
import { audioOutputObservations, clearAudioOutputObservations, type AudioOutputObservation } from '../player/audioOutputLifecycle';
import type { StreamingReadTimings } from './streamingReadTimings';
import { playbackContinuity } from '../player/playbackContinuity';
export type StreamingStartupPhase =
  | 'preparation-started'
  | 'prepared-source-reused'
  | 'compatibility-downloaded'
  | 'prepared-source-adopted'
  | 'rendition-selected'
  | 'key-authorized'
  | 'gateway-selected'
  | 'manifest-ready'
  | 'first-object-ready'
  | 'first-segment-decrypted'
  | 'first-segment-appended'
  | 'compatibility-ready'
  | 'compatibility-reader'
  | 'error';

export type StreamingStartupErrorKind = 'key-unavailable' | 'authentication' | 'transport' | 'timeout';
export type HostAudioTerminalReason = 'access-denied' | 'selection-failed' | 'selection-interrupted' | 'autoplay-blocked' | 'media-error' | 'muted-output';

export type StreamingStartupMetric = {
  phase: StreamingStartupPhase;
  attemptId?: string;
  readAttempt?: number;
  selectionElapsedMs?: number;
  forRoomCapture?: boolean;
  readTimings?: StreamingReadTimings;
  audioRef: string;
  cid: string;
  elapsedMs: number;
  timestamp: number;
  gatewayUrl?: string;
  objectPath?: string;
  objectBytes?: number;
  segmentIndex?: number;
  gatewayRecovered?: boolean;
  fromCache?: boolean;
  errorKind?: StreamingStartupErrorKind;
  bitrateKbps?: number;
  bufferedSeconds?: number;
  throughputKbps?: number;
  detail?: string;
};

export type HostAudioStartupMetric = {
  /** Local QA context for the solo selection only. Never part of exported diagnostics. */
  accessClass?: 'free' | 'protected';
  forRoomCapture?: boolean;
  phase: 'playback-intent' | 'source-selected' | 'metadata-ready' | 'media-playing' | 'error';
  attemptId: string;
  source: string;
  elapsedMs: number;
  timestamp: number;
  durationSeconds?: number;
  terminalReason?: HostAudioTerminalReason;
};

export type AudioStartupTelemetrySnapshot = {
  commands?: MediaSessionObservation[];
  artwork?: SystemArtworkObservation[];
  output?: AudioOutputObservation[];
  continuity?: ReturnType<typeof playbackContinuity.snapshot>;
  streaming: StreamingStartupMetric[];
  host: HostAudioStartupMetric[];
  latestMediaPlayingMs: number | null;
};

export type AudioStartupTelemetryApi = {
  snapshot: () => AudioStartupTelemetrySnapshot;
  clear: () => void;
};

type AudioStartupTelemetryTarget = {
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  __DOTIFY_AUDIO_STARTUP__?: AudioStartupTelemetryApi;
};

declare global {
  interface Window {
    __DOTIFY_AUDIO_STARTUP__?: AudioStartupTelemetryApi;
  }
}

const MAX_AUDIO_STARTUP_EVENTS = 160;
const streamingPhases = new Set<StreamingStartupPhase>([
  'preparation-started',
  'prepared-source-reused',
  'compatibility-downloaded',
  'prepared-source-adopted',
  'rendition-selected',
  'key-authorized',
  'gateway-selected',
  'manifest-ready',
  'first-object-ready',
  'first-segment-decrypted',
  'first-segment-appended',
  'compatibility-reader',
  'compatibility-ready',
  'error'
]);
const hostPhases = new Set<HostAudioStartupMetric['phase']>(['playback-intent', 'source-selected', 'metadata-ready', 'media-playing', 'error']);
const streamingErrorKinds = new Set<StreamingStartupErrorKind>(['key-unavailable', 'authentication', 'transport', 'timeout']);
const hostTerminalReasons = new Set<HostAudioTerminalReason>([
  'access-denied',
  'selection-failed',
  'selection-interrupted',
  'autoplay-blocked',
  'media-error',
  'muted-output'
]);

let streamingMetrics: StreamingStartupMetric[] = [];
let hostMetrics: HostAudioStartupMetric[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function optionalNumber(value: unknown): value is number | undefined {
  return value === undefined || isFiniteNumber(value);
}

function optionalBoolean(value: unknown): value is boolean | undefined {
  return value === undefined || typeof value === 'boolean';
}

function optionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isStreamingStartupMetric(value: unknown): value is StreamingStartupMetric {
  if (!isRecord(value)) return false;
  return (
    streamingPhases.has(value.phase as StreamingStartupPhase) &&
    optionalString(value.attemptId) &&
    optionalNumber(value.readAttempt) &&
    optionalNumber(value.selectionElapsedMs) &&
    optionalBoolean(value.forRoomCapture) &&
    typeof value.audioRef === 'string' &&
    typeof value.cid === 'string' &&
    isFiniteNumber(value.elapsedMs) &&
    isFiniteNumber(value.timestamp) &&
    optionalString(value.gatewayUrl) &&
    optionalString(value.objectPath) &&
    optionalNumber(value.objectBytes) &&
    optionalNumber(value.segmentIndex) &&
    optionalBoolean(value.gatewayRecovered) &&
    optionalBoolean(value.fromCache) &&
    (value.errorKind === undefined || streamingErrorKinds.has(value.errorKind as StreamingStartupErrorKind)) &&
    optionalNumber(value.bitrateKbps) &&
    optionalNumber(value.bufferedSeconds) &&
    optionalNumber(value.throughputKbps) &&
    optionalString(value.detail)
  );
}

function isHostAudioStartupMetric(value: unknown): value is HostAudioStartupMetric {
  if (!isRecord(value)) return false;
  return (
    hostPhases.has(value.phase as HostAudioStartupMetric['phase']) &&
    optionalBoolean(value.forRoomCapture) &&
    typeof value.attemptId === 'string' &&
    value.attemptId.length > 0 &&
    typeof value.source === 'string' &&
    isFiniteNumber(value.elapsedMs) &&
    isFiniteNumber(value.timestamp) &&
    optionalNumber(value.durationSeconds) &&
    (value.terminalReason === undefined || hostTerminalReasons.has(value.terminalReason as HostAudioTerminalReason))
  );
}

function pushBounded<T>(items: T[], item: T): T[] {
  const next = [...items, item];
  return next.length > MAX_AUDIO_STARTUP_EVENTS ? next.slice(next.length - MAX_AUDIO_STARTUP_EVENTS) : next;
}

export function clearAudioStartupTelemetry(): void {
  playbackContinuity.reset();
  clearAudioOutputObservations();
  clearMediaSessionObservations();
  clearSystemArtworkObservations();
  streamingMetrics = [];
  hostMetrics = [];
}

export function recordStreamingStartupMetric(metric: StreamingStartupMetric): void {
  streamingMetrics = pushBounded(streamingMetrics, metric);
}

export function recordHostAudioStartupMetric(metric: HostAudioStartupMetric): void {
  // Keep an unclassified intent in sequence so a later valid one cannot replace it.
  const { accessClass, ...event } = metric;
  if (event.phase === 'playback-intent' && (accessClass === 'free' || accessClass === 'protected')) {
    hostMetrics = pushBounded(hostMetrics, { ...event, accessClass });
  } else {
    hostMetrics = pushBounded(hostMetrics, event);
  }
}

export function publishStreamingStartupMetric(detail: StreamingStartupMetric): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('dotify:streaming-startup', { detail }));
}

export function publishHostAudioStartupMetric(detail: HostAudioStartupMetric): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('dotify:host-audio-startup', { detail }));
  if (import.meta.env.DEV) {
    const { accessClass: _accessClass, ...logged } = detail;
    console.info('[dotify.audio.startup]', logged);
  }
}

export function getAudioStartupTelemetrySnapshot(): AudioStartupTelemetrySnapshot {
  const latestMediaPlaying = [...hostMetrics].reverse().find(metric => metric.phase === 'media-playing');
  return {
    continuity: playbackContinuity.snapshot(),
    artwork: systemArtworkObservations(),
    output: audioOutputObservations(),
    commands: mediaSessionObservations(),
    streaming: [...streamingMetrics],
    host: hostMetrics.map(metric => ({ ...metric })),
    latestMediaPlayingMs: latestMediaPlaying?.elapsedMs ?? null
  };
}

/** Explicit support export: never serialize source URLs, CIDs or arbitrary error detail. */
export function serializeAudioDiagnostics(snapshot: AudioStartupTelemetrySnapshot, buildSha?: string | null, hostSoftware?: HostSoftwareObservation): string {
  // Correlate within this export only; never disclose internal selection/source IDs.
  const attempts = new Map<string, number>();
  const attemptNumber = (id?: string) => {
    if (!id) return undefined;
    if (!attempts.has(id)) attempts.set(id, attempts.size + 1);
    return attempts.get(id);
  };
  // Event targets and the QA snapshot may be shared with other code on the page.
  // Read once, revalidate at the point of export and select fields below.
  const validTime = ({ timestamp, elapsedMs }: { timestamp: number; elapsedMs: number }) =>
    timestamp >= 0 && timestamp <= Number.MAX_SAFE_INTEGER && elapsedMs >= 0 && elapsedMs <= Number.MAX_SAFE_INTEGER;
  const host = snapshot.host
    .slice(-MAX_AUDIO_STARTUP_EVENTS)
    .map(event => ({ ...event }))
    .filter(isHostAudioStartupMetric)
    .filter(validTime);
  const streaming = snapshot.streaming
    .slice(-MAX_AUDIO_STARTUP_EVENTS)
    .map(event => ({ ...event }))
    .filter(isStreamingStartupMetric)
    .filter(validTime);
  [...host, ...streaming].sort((a, b) => a.timestamp - b.timestamp).forEach(event => attemptNumber(event.attemptId));
  const safeNumber = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : undefined;
  const readTimings = (value?: StreamingReadTimings) =>
    !isRecord(value)
      ? undefined
      : Object.fromEntries(
          [
            'objectsRead',
            'objectsDecrypted',
            'encryptedBytes',
            'cachedObjects',
            'hostObjects',
            'httpObjects',
            'recoveredObjects',
            'readWorkMs',
            'decryptWorkMs',
            'maxReadMs',
            'relayWaitMs',
            'nativeReadMs',
            'httpHeadersMs',
            'httpBodyMs',
            'nativeReadAttempts',
            'nativeReadFailures',
            'httpRequests',
            'httpBodyReads',
            'httpFailures'
          ].map(key => [key, safeNumber(value[key as keyof StreamingReadTimings])])
        );
  return JSON.stringify(
    {
      schema: 'dotify.audio-diagnostics.v1',
      hostSoftware: sanitizeHostSoftwareObservation(hostSoftware),
      artwork: serializeSystemArtworkObservations(snapshot.artwork ?? []),
      buildSha: typeof buildSha === 'string' && /^[a-f0-9]{40}$/i.test(buildSha) ? buildSha : null,
      observedAt: new Date().toISOString(),
      streaming: streaming.map(
        ({
          phase,
          elapsedMs,
          timestamp,
          objectPath,
          fromCache,
          errorKind,
          attemptId,
          readAttempt,
          selectionElapsedMs,
          forRoomCapture,
          readTimings: timings
        }) => ({
          attempt: attemptNumber(attemptId),
          readAttempt: safeNumber(readAttempt),
          selectionElapsedMs: safeNumber(selectionElapsedMs),
          forRoomCapture: typeof forRoomCapture === 'boolean' ? forRoomCapture : undefined,
          readTimings: readTimings(timings),
          phase,
          elapsedMs,
          timestamp,
          fromCache,
          errorKind,
          objectPath:
            typeof objectPath === 'string' && /^(manifest\.json|(?:96|160|320)\/(?:init|segment-[0-9]{3})\.bin)$/.test(objectPath ?? '')
              ? objectPath
              : undefined
        })
      ),
      host: host.map(({ phase, elapsedMs, timestamp, terminalReason, attemptId, forRoomCapture }) => ({
        attempt: attemptNumber(attemptId),
        phase,
        elapsedMs,
        timestamp,
        terminalReason,
        forRoomCapture: typeof forRoomCapture === 'boolean' ? forRoomCapture : undefined
      })),
      commands: mediaSessionObservations(snapshot.commands ?? []),
      output: serializeAudioOutput(snapshot.output ?? [])
    },
    null,
    2
  );
}

export function streamingStartupPhaseLabel(metric: Pick<StreamingStartupMetric, 'phase'>): string {
  switch (metric.phase) {
    case 'key-authorized':
      return 'Loading your track…';
    case 'rendition-selected':
    case 'prepared-source-adopted':
    case 'gateway-selected':
    case 'manifest-ready':
    case 'first-object-ready':
    case 'first-segment-decrypted':
    case 'first-segment-appended':
    case 'compatibility-reader':
      return 'Loading your track…';
    case 'error':
      return 'Audio unavailable';
    default:
      return 'Loading your track…';
  }
}

export function installAudioStartupTelemetry(target: AudioStartupTelemetryTarget | undefined = typeof window === 'undefined' ? undefined : window): () => void {
  if (!target) return () => undefined;

  const handleStreamingMetric = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (isStreamingStartupMetric(detail)) recordStreamingStartupMetric(detail);
  };
  const handleHostMetric = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (isHostAudioStartupMetric(detail)) recordHostAudioStartupMetric(detail);
  };
  const telemetryApi: AudioStartupTelemetryApi = {
    snapshot: getAudioStartupTelemetrySnapshot,
    clear: clearAudioStartupTelemetry
  };

  target.__DOTIFY_AUDIO_STARTUP__ = telemetryApi;
  target.addEventListener('dotify:streaming-startup', handleStreamingMetric);
  target.addEventListener('dotify:host-audio-startup', handleHostMetric);

  return () => {
    target.removeEventListener('dotify:streaming-startup', handleStreamingMetric);
    target.removeEventListener('dotify:host-audio-startup', handleHostMetric);
    if (target.__DOTIFY_AUDIO_STARTUP__ === telemetryApi) {
      delete target.__DOTIFY_AUDIO_STARTUP__;
    }
  };
}
