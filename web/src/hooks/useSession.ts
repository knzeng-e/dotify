import { currentLanguage } from '../i18n/language';
import { guestPermissionMessage, hostPermissionMessage, usePlayerCopy } from '../i18n/player';
import { createRoomCaptureDestination } from '../features/player/roomCaptureDestination';
import { normalizedAudioCapture } from '../features/player/audioNormalization';
import { directRoomIceServers } from '../features/rooms/roomIce';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isProductionReadinessPanelEnabled } from '../features/observability/productionReadiness';
import { HostedGuestObserver, type HostedGuest } from '../features/productHost/hostedGuest';
import { RoomRequestNotSent, type RoomRealtimePort, type RoomRequests, type RoomTrackEmitter } from '../features/rooms/roomRealtimePort';
import type { RoomTyping, RoomActivity, RoomArtist } from '../shared/types';
import {
  createRoomJoinE2eCaptureStream,
  isRoomJoinE2e,
  recordRoomJoinE2eOffer,
  recordRoomJoinE2eRemotePlaybackCue,
  recordRoomJoinE2eReplaceTrack,
  recordRoomJoinE2eStreamReadySignal,
  recordRoomJoinE2eWebAudioCapture,
  recordRoomJoinE2eWebAudioCaptureClose,
  recordRoomJoinE2eWebAudioMonitorGain,
  roomJoinE2eOfferDelayMs,
  roomJoinE2eOfferSnapshot,
  shouldUseRoomJoinE2eSyntheticCapture
} from '../e2e/roomJoinMock';
import { buildSessionLink, getInitialRoomCode, listenerPeerState, roomHostDisplayName } from '../features/rooms/roomState';
import {
  publishRoomQualityMetric,
  publishCurrentPeerQuality,
  type RoomQualityMetric,
  type RoomQualityPhase,
  type RoomQualityRole
} from '../features/rooms/roomQualityTelemetry';
import { safeRoomDiagnostic } from '../../shared/room-diagnostic.mjs';
import { createRoomRealtime, describeSignalConnectError, publishPlayerState } from '../features/rooms/signalClient';
import { useRoomRealtimeObservation } from './useRoomRealtimeObservation';
import { diagnoseSignalFailure } from '../features/rooms/signalDiagnostics';
import {
  ensureProductHostRoomPermissions,
  isProductHostWebRtcUnavailable,
  openProductHostExternalUrl,
  type ProductHostRoomPermissionResult
} from '../features/productHost/productHost';
import { isChosenDisplayName, sanitizeDisplayName, storeDisplayName } from '../features/identity/walletIdentity';
import { roomCredits, sameLineup } from '../features/rooms/hostPlayback';
import { nextCaptureAttempt, shouldReuseCapture, type CaptureAttempt } from '../features/rooms/streamCapture';
import { RoomCreationController } from '../features/rooms/roomCreation';
import { HostRoomSession } from '../features/rooms/hostRoomSession';
import { queuePendingIce } from '../features/rooms/pendingIce';
import {
  pauseHostAudio,
  registerHostAudioOutput,
  releaseHostAudioOutput,
  resumeHostAudioOutput,
  syncHostAudioOutput
} from '../features/player/hostAudioOutput';
import { CHAT_CLIENT_LIMIT, CHAT_TEXT_MAX_LENGTH, REQUEST_QUEUE_CLIENT_LIMIT, REQUEST_TEXT_MAX_LENGTH, ROOM_LINEUP_CLIENT_LIMIT } from '../shared/social';
import { normalizeRoomCode, normalizeRooms, getPeerStatus } from '../shared/utils/format';
import { getTurnIceServers, hasTurnIceServer } from '../services/turn';
import type {
  CapturableMediaElement,
  CreateRoomResponse,
  JoinRoomResponse,
  ListenerRecord,
  Mode,
  OpenRoom,
  PeerStatus,
  PlayerState,
  RoomPresenceListener,
  RoomChatMessage,
  RoomPlaybackMode,
  RoomReactionEvent,
  RoomRequest,
  RoomLineupItem,
  SessionAction,
  SoloListeningByTrackHash,
  SocketStatus,
  TrackInfo
} from '../shared/types';
import type { FormEvent } from 'react';

// E2E room-join runs loopback-only ICE (no public STUN) so two browser contexts
// in the same headless Chromium connect deterministically without internet.

// Hosts must show liveness to the signaling server; rooms with silent hosts
// are swept server-side to avoid zombie rooms.
const HOST_HEARTBEAT_INTERVAL_MS = 25_000;
const SIGNAL_ACK_TIMEOUT_MS = 8_000;
const WEBRTC_CONNECTION_TIMEOUT_MS = 10_000;
const WEBRTC_AUTOMATIC_RETRIES = 1;
const dotifyApiUrl = (import.meta.env.VITE_DOTIFY_API_URL as string | undefined)?.trim();

type AudioContextWindow = Window & { webkitAudioContext?: typeof AudioContext };

type WebAudioElementCapture = {
  context: AudioContext;
  source: MediaElementAudioSourceNode;
  destination: MediaStreamAudioDestinationNode;
  playbackGain: GainNode;
  monitorGain: GainNode;
  stream: MediaStream;
  onVolumeChange: () => void;
};

type PlaceholderAudioStream = {
  context: AudioContext;
  oscillator: OscillatorNode;
  stream: MediaStream;
};

type CreateSessionOptions = {
  displayName?: string;
  profile?: { name: string; introduction: string };
  audioSourceHint?: string | null;
  onCreated?: (roomId: string) => void;
  creationSignal?: AbortSignal;
};

type WebRtcDiagnosticDetails = {
  errorCode?: number;
  peer?: RTCPeerConnection | null;
};

type HostListener = { offer?: symbol };
type HostVisit = {
  id: symbol;
  creationSignal: AbortSignal;
  onAdmissionCommit?: () => void;
  credits?: TrackInfo | null;
  // Echoes have no edit ID. After A → A+B → A the first echo can equal
  // the latest choice, even though the last packet never arrived.
  chosenLineup?: RoomLineupItem[];
};
type HostConnection = {
  socket: RoomRealtimePort;
  socketId: string | undefined;
  roomId: string;
  listeners: Map<string, HostListener>;
};

const webAudioElementCaptures = new WeakMap<HTMLMediaElement, WebAudioElementCapture>();

function syncWebAudioMonitorGain(audio: HTMLMediaElement, capture: WebAudioElementCapture) {
  const playing = !audio.paused && !audio.ended && !audio.seeking && audio.readyState >= 3;
  capture.playbackGain.gain.value = playing ? 1 : 0;
  const gain = !playing || audio.muted ? 0 : audio.volume;
  capture.monitorGain.gain.value = Number.isFinite(gain) ? gain : 1;
  if (isRoomJoinE2e) recordRoomJoinE2eWebAudioMonitorGain(capture.monitorGain.gain.value);
}

function retireWebAudioElementCapture(audio: HTMLMediaElement) {
  const capture = webAudioElementCaptures.get(audio);
  if (!capture) return false;
  webAudioElementCaptures.delete(audio);
  // This path can retire a fallback graph before PersistentAudio unmounts it.
  releaseHostAudioOutput(audio);
  audio.removeEventListener('volumechange', capture.onVolumeChange);
  for (const node of [capture.source, capture.playbackGain, capture.monitorGain, capture.destination]) {
    try {
      node.disconnect();
    } catch {
      // The browser may have already detached part of the retired graph.
    }
  }
  capture.stream.getTracks().forEach(track => track.stop());
  void capture.context.close().catch(() => undefined);
  if (isRoomJoinE2e) recordRoomJoinE2eWebAudioCaptureClose();
  return true;
}

function shouldMaterializeRemoteSource(source: string) {
  if (!source) return false;
  if (source.startsWith('blob:') || source.startsWith('data:')) return false;
  try {
    const url = new URL(source, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function hasAudioMediaSection(description: RTCSessionDescriptionInit | null): boolean {
  return Boolean(description?.sdp && /(?:^|\r?\n)m=audio\s/i.test(description.sdp));
}

function hasIceCandidate(description: RTCSessionDescriptionInit | null): boolean {
  return Boolean(description?.sdp && /(?:^|\r?\n)a=candidate:/i.test(description.sdp));
}

function webRtcConnectionFailureMessage(turnRelayAvailable: boolean) {
  if (!turnRelayAvailable) {
    return 'Live audio can’t travel between these two networks. Try another connection or ask the host to reconnect.';
  }
  return 'Live audio didn’t connect in time. Try the audio again.';
}

function describeWebRtcError(error: unknown): { errorName: string; message: string } {
  if (error instanceof Error) {
    return { errorName: error.name || 'Error', message: error.message || 'Unknown WebRTC error' };
  }
  return { errorName: 'Error', message: String(error || 'Unknown WebRTC error') };
}

export type UseSessionDeps = {
  signalUrl: string;
  // Canonical externally reachable app URL. Product-host builds use this
  // instead of sharing an internal container/gateway location.
  publicAppUrl?: string | null;
  // Optional local identity key used only to remember a display name on this
  // browser. It never crosses the anonymous room signaling boundary.
  identityAddress?: string | null;
  audioSource: string | null;
  trackInfo: TrackInfo | null;
  setTrackInfo: (info: TrackInfo | null) => void;
  setPlayerState: (state: PlayerState | null) => void;
  localAudioRef: React.RefObject<HTMLAudioElement | null>;
  objectUrlsRef: React.RefObject<Set<string>>;
  resolvedAudioSourcesRef: React.RefObject<Map<string, string>>;
  navigateToView: (view: 'listen' | 'player' | 'rooms', options?: { replace?: boolean }) => void;
  clearRoomLink: () => void;
  setAudioSource: (source: string | null) => void;
  onListenerAdmission: () => void;
};

export function useSession(deps: UseSessionDeps) {
  const {
    signalUrl,
    publicAppUrl,
    identityAddress,
    audioSource,
    trackInfo,
    setTrackInfo,
    setPlayerState,
    localAudioRef,
    objectUrlsRef,
    resolvedAudioSourcesRef,
    navigateToView,
    clearRoomLink,
    setAudioSource
  } = deps;

  const productHostWebRtcUnavailable = isProductHostWebRtcUnavailable();

  const [{ roomId, hostVisit }, setRoom] = useState<{ roomId: string; hostVisit?: symbol }>({ roomId: '' });
  const [hostName, setHostName] = useState('');
  const [listeners, setListeners] = useState<ListenerRecord[]>([]);
  const [listenerCount, setListenerCount] = useState(0);
  const [sessionStatus, setSessionStatus] = useState('Ready');
  const [sessionAction, setSessionAction] = useState<SessionAction>('idle');
  // The local player owns transport until the server admits this guest.
  const [mode, setMode] = useState<Mode>('host');
  const [remoteReady, setRemoteReady] = useState(false);
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Discovery may disconnect, diagnose a problem and reconnect at any time.
  // Keep the outcome of an explicit entry separate from discovery status.
  const [entryFailure, setEntryFailure] = useState<{ status: 'Join failed' | 'Error'; message: string } | null>(null);
  const browserRequest = useRef<symbol | null>(null);
  const entryConnection = useRef(0);
  const dismissRoomFailure = useCallback(() => {
    browserRequest.current = null;
    if (!entryFailure) return;
    setEntryFailure(null);
    setError(null);
  }, [entryFailure]);
  const [signalRooms, setSignalRooms] = useState<OpenRoom[]>([]);
  // Global Statement Store announcements cannot enforce a Nearby radius or
  // immediate opt-out. Discovery now belongs to the consented Nearby session.
  const openRooms = signalRooms;
  const [soloListeningByTrackHash, setSoloListeningByTrackHash] = useState<SoloListeningByTrackHash>({});
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('offline');
  const [joinCode, setJoinCode] = useState('');
  const [displayName, setDisplayName] = useState('Listener');
  const [localStreamReady, setLocalStreamReady] = useState(false);
  const [liveGuest, setLiveGuest] = useState<HostedGuest | null>(null);
  const [guestObservation] = useState(() =>
    isProductionReadinessPanelEnabled({ VITE_DOTIFY_DEBUG_PANEL: import.meta.env.VITE_DOTIFY_DEBUG_PANEL }) ||
    import.meta.env.VITE_E2E_READINESS_PANEL === 'true'
      ? new HostedGuestObserver(setLiveGuest)
      : null
  );
  const pendingJoinRef = useRef<{ controller: AbortController; sentOn?: number } | null>(null);
  const unsentArtistJoin = useRef<AbortController | null>(null);
  const [isRefreshingRooms, setIsRefreshingRooms] = useState(false);
  // `preview` is retained only for backward-compatible signaling payloads.
  // Access model v2 creates and updates current rooms in `full` mode; a host
  // without access sends no protected audio.
  const [roomPlaybackMode, setRoomPlaybackMode] = useState<'full' | 'preview'>('full');
  // Room social layer. Chat mirrors the server's capped in-room history;
  // the reaction feed keeps a short sliding window that the player view
  // turns into rising petals.
  const [chatMessages, setChatMessages] = useState<RoomChatMessage[]>([]);
  const [roomArtist, setRoomArtist] = useState<RoomArtist | null>(null);
  const [roomActivity, setRoomActivity] = useState<RoomActivity[]>([]);
  const [roomTyping, setRoomTyping] = useState<RoomTyping[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<RoomChatMessage | null>(null);
  // The socket outlives individual visits. Keep the admitted private alias
  // with this visit's token, separate from drafts and the public artist name.
  const listenerVisitRef = useRef<{ displayName: string; token: string; acceptingOffers: boolean; rejoin?: symbol | 'uncertain' } | null>(null);
  const pendingRenameRef = useRef<symbol | null>(null);
  const [reactionFeed, setReactionFeed] = useState<RoomReactionEvent[]>([]);
  // Collaborative request queue: server-authoritative full-list broadcast,
  // so the client only ever mirrors what the room actually holds.
  const [requestQueue, setRequestQueue] = useState<RoomRequest[]>([]);
  const [roomLineup, setRoomLineup] = useState<RoomLineupItem[]>([]);

  const roomIdRef = useRef('');
  const hostIdRef = useRef('');
  const hostRoomRef = useRef<HostRoomSession | null>(null);
  const modeRef = useRef<Mode>(mode);
  const listenersRef = useRef<ListenerRecord[]>([]);
  const socketRef = useRef<RoomRealtimePort | null>(null);
  const roomCreationRef = useRef(new RoomCreationController());
  const soloTrackHashRef = useRef<string | null>(null);
  const listenerPeerRef = useRef<RTCPeerConnection | null>(null);
  const listenerOfferRef = useRef<symbol | null>(null);
  const hostRequestRef = useRef<symbol | null>(null);
  const hostConnectionRef = useRef<HostConnection | null>(null);
  // Audio belongs to one creation, even across a transport interruption.
  // Never reuse it for a new visit that happens to have the same room code.
  const hostVisitRef = useRef<HostVisit | null>(null);
  // The host can skip while the server is admitting this particular visit.
  const openingCredits = useRef(new WeakMap<AbortSignal, TrackInfo | null>());
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const listenerConnectionTimerRef = useRef<number | null>(null);
  const hostConnectionTimersRef = useRef<Map<string, number>>(new Map());
  const listenerOfferReceivedRef = useRef(false);
  const listenerAudioRetryCountRef = useRef(0);
  const hostRoomStartedAtRef = useRef<number | null>(null);
  const hostPeerStartedAtRef = useRef<Map<string, number>>(new Map());
  const listenerJoinStartedAtRef = useRef<number | null>(null);
  const listenerConnectionStartedAtRef = useRef<number | null>(null);
  const turnRelayAvailableRef = useRef(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const placeholderAudioStreamRef = useRef<PlaceholderAudioStream | null>(null);
  const audioSourceRef = useRef<string | null>(audioSource);
  const trackInfoRef = useRef<TrackInfo | null>(trackInfo);
  // Which media element and audioSource the current local stream was captured
  // from. Capturing is idempotent only while both remain current: a resolved URL
  // may be reused by a later element generation. New captures replace the sender
  // track while the listener keeps the same receiver; renegotiation is a recovery
  // fallback.
  const capturedAudioElementRef = useRef<HTMLAudioElement | null>(null);
  const capturedSourceRef = useRef<string | null>(null);
  const captureReads = useRef(new WeakMap<HTMLAudioElement, { source: string; owner: AbortSignal | undefined }>());
  const captureStartedPausedRef = useRef(false);
  // Counts consecutive capture attempts that produced no live track for a
  // source, so a genuinely trackless asset (unsupported codec, silent file)
  // surfaces a failure instead of retrying forever on every play event.
  const captureAttemptRef = useRef<CaptureAttempt>({ source: null, count: 0 });
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastPlayerStateEmitRef = useRef(0);

  // Capture and resume callbacks can run before passive effects on a new element.
  useLayoutEffect(() => {
    audioSourceRef.current = audioSource;
    trackInfoRef.current = trackInfo;
  }, [audioSource, trackInfo]);

  // The old render declines callbacks as soon as the server admits us.
  // Reconcile once after the new handlers and audio refs have committed.
  useLayoutEffect(() => {
    const visit = hostVisitRef.current;
    if (!visit || visit.id !== hostVisit) return;
    const reconcile = visit.onAdmissionCommit;
    delete visit.onAdmissionCommit;
    reconcile?.();
  }, [hostVisit]);

  function monotonicNow() {
    return typeof performance === 'undefined' ? Date.now() : performance.now();
  }

  function elapsedSince(startedAt: number | null) {
    return startedAt === null ? undefined : Math.max(0, Math.round(monotonicNow() - startedAt));
  }

  function socketTransportName() {
    return socketRef.current?.transportName;
  }

  function publishRoomQuality(phase: RoomQualityPhase, role: RoomQualityRole, details: Partial<Omit<RoomQualityMetric, 'phase' | 'role' | 'timestamp'>> = {}) {
    publishRoomQualityMetric({
      phase,
      role,
      timestamp: Date.now(),
      roomId: roomIdRef.current || undefined,
      socketTransport: socketTransportName(),
      ...details
    });
  }

  function publishPeerRoomQuality(
    phase: RoomQualityPhase,
    role: RoomQualityRole,
    peer: RTCPeerConnection,
    details: Pick<RoomQualityMetric, 'elapsedMs' | 'listenerCount'> & { peerId: string }
  ) {
    const roomId = roomIdRef.current;
    const { peerId, ...timing } = details;
    return publishCurrentPeerQuality(
      { phase, role, roomId, timestamp: Date.now(), socketTransport: socketTransportName(), ...timing },
      peer,
      () => Boolean(roomId) && roomIdRef.current === roomId && (role === 'host' ? ownsHostPeer(peerId, peer) : listenerPeerRef.current === peer)
    );
  }

  function upsertListener(listener: ListenerRecord) {
    setListeners(previous => {
      const next = previous.some(item => item.id === listener.id)
        ? previous.map(item => (item.id === listener.id ? { ...item, ...listener } : item))
        : [...previous, listener];
      listenersRef.current = next;
      return next;
    });
  }

  function upsertListenerStatus(listenerId: string, status: PeerStatus) {
    setListeners(previous => {
      const next = previous.map(listener => (listener.id === listenerId ? { ...listener, status } : listener));
      listenersRef.current = next;
      return next;
    });
  }

  function removeListener(listenerId: string) {
    setListeners(previous => {
      const next = previous.filter(listener => listener.id !== listenerId);
      listenersRef.current = next;
      return next;
    });
  }

  async function requestTurnCapability(): Promise<string | null> {
    const socket = socketRef.current;
    if (!dotifyApiUrl || !socket?.connected || !roomIdRef.current) return null;
    return new Promise(resolve => {
      socket.request('room:turn-capability', {}, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS, connectedOnly: true }, (error, response) => {
        resolve(!error && response?.ok ? response.capability : null);
      });
    });
  }

  async function resolveRoomIceServers(isCurrent: () => boolean = () => true): Promise<RTCIceServer[]> {
    if (isRoomJoinE2e) {
      const iceServers = directRoomIceServers();
      turnRelayAvailableRef.current = false;
      publishRoomQuality('ice-servers-resolved', modeRef.current, {
        turnRelayAvailable: false,
        iceServerCount: iceServers.length
      });
      return iceServers;
    }

    const roomCapability = await requestTurnCapability();
    if (!isCurrent()) return [];
    const turnServers = await getTurnIceServers({ roomCapability });
    if (!isCurrent()) return [];
    const iceServers = [...directRoomIceServers(), ...turnServers];
    turnRelayAvailableRef.current = hasTurnIceServer(iceServers);
    publishRoomQuality('ice-servers-resolved', modeRef.current, {
      turnRelayAvailable: turnRelayAvailableRef.current,
      iceServerCount: iceServers.length
    });
    return iceServers;
  }

  function emitWebRtcDiagnostic(phase: string, { peer, errorCode }: WebRtcDiagnosticDetails = {}) {
    const port = socketRef.current;
    if (!port?.connected || !roomIdRef.current) return;
    const diagnostic = safeRoomDiagnostic(modeRef.current, {
      phase,
      errorCode,
      peerConnectionAvailable: typeof window.RTCPeerConnection === 'function',
      turnRelayAvailable: turnRelayAvailableRef.current,
      embedded: window.self !== window.top,
      connectionState: peer?.connectionState,
      iceConnectionState: peer?.iceConnectionState,
      iceGatheringState: peer?.iceGatheringState,
      signalingState: peer?.signalingState
    });
    if (diagnostic.phase) port.emit('webrtc:diagnostic', diagnostic);
  }

  function createRoomPeerConnection(iceServers: RTCIceServer[]) {
    if (typeof window.RTCPeerConnection !== 'function') {
      throw new Error('This Polkadot Mobile build blocks Product WebRTC. Continue this room in the browser to hear live audio.');
    }
    return new window.RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
  }

  async function openRoomInBrowser() {
    const attempt = Symbol();
    browserRequest.current = attempt;
    try {
      if (publicAppUrl) {
        const target = roomIdRef.current ? buildSessionLink(roomIdRef.current, publicAppUrl) : new URL(publicAppUrl).toString();
        if ((await openProductHostExternalUrl(target)).ok) return;
      }
    } catch {
      // A host rejection may include a URL or internal details. Keep it local.
    }
    if (attempt !== browserRequest.current) return;
    const message = 'Couldn’t open the browser. Try again or return to Music.';
    if (entryFailure) setEntryFailure({ ...entryFailure, message });
    else setError(message);
  }

  function applyListenerRoster(roster: RoomPresenceListener[]) {
    setListeners(previous => {
      const previousById = new Map(previous.map(listener => [listener.id, listener]));
      const next = roster.map(listener => {
        const current = previousById.get(listener.id);
        return {
          id: listener.id,
          displayName: listener.displayName,
          status: current?.status ?? (modeRef.current === 'host' && localStreamRef.current ? 'connecting' : 'connected')
        };
      });
      listenersRef.current = next;
      return next;
    });
    setListenerCount(roster.length);
  }

  function clearListenerConnectionTimer() {
    if (listenerConnectionTimerRef.current === null) return;
    window.clearTimeout(listenerConnectionTimerRef.current);
    listenerConnectionTimerRef.current = null;
  }

  function clearHostConnectionTimer(listenerId: string) {
    const timer = hostConnectionTimersRef.current.get(listenerId);
    if (timer !== undefined) window.clearTimeout(timer);
    hostConnectionTimersRef.current.delete(listenerId);
  }

  function closeListenerPeer(options: { clearPendingCandidates?: boolean } = {}) {
    listenerOfferRef.current = null;
    clearListenerConnectionTimer();
    listenerPeerRef.current?.close();
    listenerPeerRef.current = null;
    if (options.clearPendingCandidates !== false) {
      pendingIceCandidatesRef.current.clear();
      listenerOfferReceivedRef.current = false;
    }
    const remoteAudio = remoteAudioRef.current;
    if (remoteAudio) {
      remoteAudio.pause();
      remoteAudio.srcObject = null;
    }
    setRemoteReady(false);
    setRemoteStreamVersion(version => version + 1);
  }

  function setRoomId(roomId: string) {
    setRoom({ roomId, hostVisit: hostVisitRef.current?.id });
  }

  function currentHost() {
    const host = hostConnectionRef.current;
    return host &&
      hostVisitRef.current &&
      modeRef.current === 'host' &&
      roomIdRef.current === host.roomId &&
      socketRef.current === host.socket &&
      host.socket.connected &&
      host.socket.id === host.socketId
      ? host
      : null;
  }

  function ownsHostPeer(listenerId: string, peer: RTCPeerConnection) {
    return Boolean(currentHost()) && hostPeersRef.current.get(listenerId) === peer;
  }

  function closeHostPeer(listenerId: string) {
    const peer = hostPeersRef.current.get(listenerId);
    // A denied track or failed offer retires the observation, but the same
    // visitor can get a new peer without another signaling join.
    const host = currentHost();
    if (peer && host?.listeners.has(listenerId)) guestObservation?.pairing(listenerId, host.listeners.size);
    hostPeersRef.current.delete(listenerId);
    clearHostConnectionTimer(listenerId);
    hostPeerStartedAtRef.current.delete(listenerId);
    pendingIceCandidatesRef.current.delete(listenerId);
    peer?.close();
  }

  function retireHostCapture(expected: symbol | undefined) {
    if (!expected || playbackVisit() !== expected) return;
    const visit = hostVisitRef.current;
    // Denial invalidates the source immediately, before React commits the
    // empty player. A transport interruption alone must keep the capture.
    if (visit) visit.credits = undefined;
    else {
      const opening = roomCreationRef.current.pendingSignal;
      if (opening) openingCredits.current.set(opening, null);
    }
    audioSourceRef.current = null;
    setLocalStreamReady(false);
    disconnectHostPeers();
  }

  function disconnectHostPeers() {
    // Access denial also closes the peers. Keep those listeners in the room
    // for the next playable track, but retire all work on the old capture.
    const host = hostConnectionRef.current;
    if (host) {
      for (const id of host.listeners.keys()) host.listeners.set(id, {});
    }
    for (const id of hostPeersRef.current.keys()) closeHostPeer(id);
    pendingIceCandidatesRef.current.clear();
  }

  function closeHostConnection() {
    guestObservation?.reset();
    hostRequestRef.current = null;
    hostConnectionRef.current = null;
    disconnectHostPeers();
  }

  function retireCapturedAudioElement(audio: HTMLAudioElement, stream: MediaStream | null) {
    const retiredWebAudio = retireWebAudioElementCapture(audio);
    if (!retiredWebAudio && stream) {
      stream.getTracks().forEach(track => track.stop());
    }
    if (capturedAudioElementRef.current === audio) {
      capturedAudioElementRef.current = null;
      capturedSourceRef.current = null;
      captureStartedPausedRef.current = false;
      if (localStreamRef.current === stream) localStreamRef.current = null;
    }
  }

  function closeAllPeers() {
    hostVisitRef.current = null;
    closeHostConnection();
    closeListenerPeer();
    const placeholderStream = placeholderAudioStreamRef.current?.stream ?? null;
    closePlaceholderAudioStream();
    if (localStreamRef.current === placeholderStream) localStreamRef.current = null;
    // Keep ownership of a real host capture while solo playback continues.
    // A later source generation can then retire that graph even though the room
    // peers have already gone away.
    captureAttemptRef.current = { source: null, count: 0 };
    listenerAudioRetryCountRef.current = 0;
    hostRoomStartedAtRef.current = null;
    listenerJoinStartedAtRef.current = null;
    listenerConnectionStartedAtRef.current = null;
    setLocalStreamReady(false);
  }

  function cancelPendingJoin() {
    const pending = pendingJoinRef.current;
    pendingJoinRef.current = null;
    unsentArtistJoin.current = null;
    pending?.controller.abort();
    if (pending?.sentOn !== entryConnection.current || !socketRef.current?.connected) return false;
    socketRef.current.emit('room:leave');
    return true;
  }

  function cancelPendingCreation() {
    if (!roomCreationRef.current.cancel()) return false;
    // Keep create, leave and any replacement in order on this connection.
    // Disconnect already retired the old creation request.
    if (hostRequestRef.current && socketRef.current?.connected) socketRef.current.emit('room:leave');
    hostRequestRef.current = null;
    return true;
  }

  function clearRoomState(status: string, errorMessage: string | null, options: { closePeers?: boolean } = {}) {
    pendingJoinRef.current?.controller.abort();
    pendingJoinRef.current = null;
    unsentArtistJoin.current = null;
    browserRequest.current = null;
    cancelPendingCreation();
    hostVisitRef.current = null;
    if (options.closePeers !== false) {
      closeAllPeers();
    }
    roomIdRef.current = '';
    hostIdRef.current = '';
    hostRoomRef.current?.close();
    hostRoomRef.current = null;
    setRoomId('');
    setRoomArtist(null);
    // Outside a room, transport belongs to the local source again. Keeping
    // the guest role here leaves Play/seek targeting a cleared remote stream.
    changeMode('host');
    setHostName('');
    setListeners([]);
    listenersRef.current = [];
    setListenerCount(0);
    setRoomPlaybackMode('full');
    setChatMessages([]);
    setRoomActivity([]);
    setRoomTyping([]);
    setPinnedMessage(null);
    listenerVisitRef.current = null;
    pendingRenameRef.current = null;
    setReactionFeed([]);
    setRequestQueue([]);
    setRoomLineup([]);
    setPlayerState(null);
    setRemoteReady(false);
    setRemoteStreamVersion(version => version + 1);
    setSessionAction('idle');
    setSessionStatus(status);
    setError(errorMessage);
    setEntryFailure(null);
  }

  function cueRemotePlayback(status = 'Live') {
    const remoteAudio = remoteAudioRef.current;
    const peer = listenerPeerRef.current;
    // A track can arrive with the offer before either browser has found a
    // route. Keep the connection timer armed until both signals are present.
    if (!remoteAudio?.srcObject || !peer || listenerPeerState(peer) !== 'connected') return;
    clearListenerConnectionTimer();
    listenerAudioRetryCountRef.current = 0;
    setRemoteReady(true);
    setRemoteStreamVersion(version => version + 1);
    setSessionStatus(status);
    if (isRoomJoinE2e) recordRoomJoinE2eRemotePlaybackCue();
    publishRoomQuality('remote-audio-cued', 'listener', {
      elapsedMs: elapsedSince(listenerJoinStartedAtRef.current),
      detail: status
    });
  }

  function getSocket() {
    if (socketRef.current) return socketRef.current;

    const socket = createRoomRealtime(signalUrl);
    let diagnosisStarted = false;

    socket.on('connect', () => {
      diagnosisStarted = false;
      setSocketStatus('online');
      setError(null);
      socket.emit('rooms:list', (rooms: OpenRoom[]) => setSignalRooms(normalizeRooms(rooms)));
      if (soloTrackHashRef.current && !roomIdRef.current) {
        socket.emit('presence:solo', { trackHash: soloTrackHashRef.current });
      }

      if (modeRef.current === 'host' && roomIdRef.current && hostRoomRef.current?.port === socket) {
        closeHostConnection();
        if (!hostVisitRef.current) return;
        setSessionStatus('Reconnecting room');
        resumeHostedRoom();
        return;
      }

      // A listener whose socket dropped mid-session rejoins the same room
      // automatically (the server sees a fresh socket id, so a clean re-join
      // is the correct recovery; the host then re-offers WebRTC).
      if (modeRef.current === 'listener' && roomIdRef.current) {
        setSessionStatus('Reconnecting');
        rejoinRoom(roomIdRef.current);
      }
    });
    socket.on('connect_error', connectError => {
      setSocketStatus('error');
      // Only the active join/create can finish its action. Public discovery
      // may fail while a Product permission prompt is still open.
      setIsRefreshingRooms(false);
      const unavailable = 'Room service unavailable.';
      setError(unavailable);
      console.error('Dotify signaling connection failed', {
        reason: describeSignalConnectError(connectError)
      });
      if (diagnosisStarted) return;
      diagnosisStarted = true;
      // Socket.IO cannot tell us why. Ask the server's public /health and
      // upgrade the message in place once it answers; the generic reason above
      // already stands if it does not.
      void diagnoseSignalFailure(signalUrl, window.location.origin).then(reason => {
        if (socketRef.current !== socket || socket.connected) return;
        setError(current => (current === unavailable ? reason : current));
      });
    });
    socket.on('disconnect', () => {
      entryConnection.current++;
      hostRequestRef.current = null;
      pendingRenameRef.current = null;
      if (listenerVisitRef.current) {
        listenerVisitRef.current.acceptingOffers = false;
        listenerVisitRef.current.rejoin = 'uncertain';
      }
      setRoomTyping([]);
      setSocketStatus('offline');
      setRoomArtist(null);
      if (modeRef.current === 'host' && roomIdRef.current) {
        if (hostRoomRef.current?.port === socket) hostRoomRef.current.disconnected();
        closeHostConnection();
        setSessionStatus('Reconnecting room');
        setError('The room connection was interrupted. Reconnecting...');
        publishRoomQuality('host-reconnecting', 'host', { listenerCount: listenersRef.current.length, detail: 'signal-disconnect' });
        return;
      }
      if (roomIdRef.current) {
        setSessionStatus('Reconnecting');
        publishRoomQuality('peer-disconnected', 'listener', { detail: 'signal-disconnect' });
      }
    });
    socket.on('rooms:updated', (rooms: OpenRoom[]) => setSignalRooms(normalizeRooms(rooms)));
    socket.on('presence:solo:updated', (payload: unknown) => {
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        setSoloListeningByTrackHash({});
        return;
      }

      const counts: SoloListeningByTrackHash = {};
      for (const [trackHash, count] of Object.entries(payload)) {
        if (!/^0x[0-9a-f]{64}$/.test(trackHash) || !Number.isSafeInteger(count) || Number(count) <= 0) continue;
        counts[trackHash] = Number(count);
      }
      setSoloListeningByTrackHash(counts);
    });

    function pairListener(payload: { listenerId: string; displayName: string; listenerCount: number }, joined: boolean) {
      const host = currentHost();
      if (!host) return;
      guestObservation?.pairing(payload.listenerId, payload.listenerCount);
      publishRoomQuality('listener-ready', 'host', {
        peerId: payload.listenerId,
        listenerCount: payload.listenerCount,
        detail: joined ? 'joined' : undefined
      });
      const ready = hasReusableLocalCapture();
      upsertListener({
        id: payload.listenerId,
        displayName: payload.displayName,
        status: ready ? 'connecting' : 'waiting'
      });
      setListenerCount(payload.listenerCount);
      setSessionStatus(ready ? 'Pairing listener' : 'Room open');
      void pairListenerOrPrepareStream(host, payload.listenerId);
    }
    socket.on('listener:joined', payload => pairListener(payload, true));
    socket.on('listener:ready', payload => pairListener(payload, false));
    socket.on('listener:left', (payload: { listenerId: string; listenerCount: number }) => {
      const host = currentHost();
      if (!host) return;
      host.listeners.delete(payload.listenerId);
      closeHostPeer(payload.listenerId);
      guestObservation?.reset();
      removeListener(payload.listenerId);
      setListenerCount(payload.listenerCount);
    });
    socket.on('listener:renamed', (payload: { listenerId: string; displayName: string }) => {
      setListeners(previous => {
        const next = previous.map(listener => (listener.id === payload.listenerId ? { ...listener, displayName: payload.displayName } : listener));
        listenersRef.current = next;
        return next;
      });
    });
    socket.on('room:listeners', (payload: { listenerCount: number; listeners: RoomPresenceListener[] }) => {
      const roster = Array.isArray(payload.listeners) ? payload.listeners : [];
      if (currentHost()) guestObservation?.roster(roster, payload.listenerCount, hostPeersRef.current);
      applyListenerRoster(roster);
      setListenerCount(payload.listenerCount);
    });
    socket.on('host:renamed', (payload: { displayName: string }) => {
      setHostName(payload.displayName);
    });
    socket.on('room:listener-count', (payload: { listenerCount: number }) => {
      if (payload.listenerCount !== 1) guestObservation?.reset();
      setListenerCount(payload.listenerCount);
    });
    socket.on('room:track', (track: TrackInfo | null) => {
      if (socketRef.current !== socket || modeRef.current !== 'listener' || !listenerVisitRef.current?.acceptingOffers) return;
      if (track === null) {
        // A host clearing a denied selection retires the old stream now.
        // Keep this visit ready for the next authorized offer.
        closeListenerPeer();
        setSessionStatus('Waiting for host audio');
      }
      setTrackInfo(track);
    });
    socket.on('room:lineup', (lineup: RoomLineupItem[]) => {
      if (!Array.isArray(lineup)) return;
      const visit = hostVisitRef.current;
      if (modeRef.current === 'host') {
        if (!visit || currentHost()?.socket !== socket) return;
        if (visit.chosenLineup && !sameLineup(visit.chosenLineup, lineup)) return;
      }
      setRoomLineup(lineup.slice(0, ROOM_LINEUP_CLIENT_LIMIT));
    });
    socket.on('player:state', (state: PlayerState | null) => setPlayerState(state));
    socket.on('room:playback-mode', (payload: { playbackMode?: 'full' | 'preview' }) => {
      const playbackMode = payload?.playbackMode === 'preview' ? 'preview' : 'full';
      setRoomPlaybackMode(playbackMode);
      if (modeRef.current === 'listener') {
        // A playback-mode echo may follow an explicit track clear. It
        // does not establish a new receiver.
        if (playbackMode === 'preview') setSessionStatus('Host preview mode');
        else if (remoteAudioRef.current?.srcObject) setSessionStatus('Live');
      }
    });
    socket.on('room:closed', (payload: { reason?: string }) => {
      // This event has no room ID. A closure in flight after leaving cannot
      // apply to a new join that has not been acknowledged yet.
      if (!roomIdRef.current) return;
      // The room is gone (host left, expired, or timed out): forget it so the
      // reconnect logic does not try to rejoin a dead room.
      publishRoomQuality('room-closed', modeRef.current, { detail: payload.reason ?? 'Room closed' });
      clearRoomState(payload.reason ?? 'Room closed', payload.reason ?? 'Room closed');
    });
    socket.on('room:host-connection', (payload: { status?: string }) => {
      const visit = listenerVisitRef.current;
      if (modeRef.current !== 'listener' || !visit || visit.rejoin) return;
      if (payload?.status === 'reconnecting') {
        visit.acceptingOffers = false;
        setRoomArtist(null);
        closeListenerPeer({ clearPendingCandidates: false });
        setSessionStatus('Host reconnecting');
        setError('The host connection was interrupted. The room is being restored.');
        publishRoomQuality('host-reconnecting', 'listener');
        return;
      }
      if (payload?.status === 'online') {
        // The resume notice has no new host ID. Signaling routes offers from
        // the current host only, so the first one identifies the new socket.
        hostIdRef.current = '';
        visit.acceptingOffers = true;
        setSessionStatus('Waiting stream');
        setError(null);
        publishRoomQuality('host-online', 'listener');
      }
    });
    socket.on('webrtc:offer', (payload: { from: string; offer: RTCSessionDescriptionInit }) => {
      void acceptOffer(payload.from, payload.offer);
    });
    socket.on('webrtc:answer', (payload: { from: string; answer: RTCSessionDescriptionInit }) => {
      void acceptAnswer(payload.from, payload.answer);
    });
    socket.on('webrtc:ice-candidate', (payload: { from: string; candidate: RTCIceCandidateInit }) => {
      void addRemoteCandidate(payload.from, payload.candidate);
    });
    socket.on('peer:connected', (payload: { from: string }) => {
      if (!currentHost() || !hostPeersRef.current.has(payload.from)) return;
      upsertListenerStatus(payload.from, 'connected');
    });
    socket.on('room:stream-ready', () => {
      if (modeRef.current !== 'listener') return;
      publishRoomQuality('stream-ready', 'listener', {
        elapsedMs: elapsedSince(listenerJoinStartedAtRef.current)
      });
      cueRemotePlayback('Live');
    });

    // Social layer: the server is the source of truth (it sanitizes,
    // rate-limits, and buffers); the client only mirrors what it relays.
    socket.on('room:chat', (message: RoomChatMessage) => {
      if (!message || typeof message.text !== 'string' || typeof message.id !== 'string') return;
      setChatMessages(previous => [...previous, message].slice(-CHAT_CLIENT_LIMIT));
    });
    socket.on('room:artist-presence', event => {
      if (!roomIdRef.current || event?.roomId !== roomIdRef.current) return;
      const artist = event.artist;
      setRoomArtist(
        artist &&
          typeof artist.runtime === 'string' &&
          typeof artist.hash === 'string' &&
          typeof artist.name === 'string' &&
          artist.name.trim() &&
          typeof artist.title === 'string' &&
          artist.title.trim()
          ? artist
          : null
      );
    });
    socket.on('room:activity', event => {
      if (!event || typeof event.id !== 'string' || typeof event.text !== 'string') return;
      setRoomActivity(previous => [...previous.filter(item => item.id !== event.id), event].slice(-50));
    });
    socket.on('room:typing', entries =>
      setRoomTyping(Array.isArray(entries) ? entries.slice(0, 25).map(entry => ({ ...entry, expiresAt: Date.now() + 4500 })) : [])
    );
    socket.on('room:pin', message => setPinnedMessage(message));
    socket.on('room:reaction', (reaction: RoomReactionEvent) => {
      if (!reaction || typeof reaction.emoji !== 'string' || typeof reaction.id !== 'string') return;
      setReactionFeed(previous => [...previous.slice(-19), reaction]);
    });
    socket.on('room:requests', (requests: RoomRequest[]) => {
      // Full-list broadcast: guard each item's shape before accepting, matching
      // the per-message validation the chat handler above uses.
      const valid = Array.isArray(requests) ? requests.filter(request => request && typeof request.id === 'string' && typeof request.text === 'string') : [];
      setRequestQueue(valid.slice(-REQUEST_QUEUE_CLIENT_LIMIT));
    });

    socketRef.current = socket;
    return socket;
  }

  function connectSocket() {
    const socket = getSocket();
    if (!socket.connected) {
      setSocketStatus('connecting');
      socket.connect();
    }
    return socket;
  }

  async function emitAckWhenConnected<K extends keyof RoomRequests>(
    event: K,
    payload: RoomRequests[K]['input'],
    onAck: (response: RoomRequests[K]['output']) => void,
    onFailure: (message: string, leavePossibleMembership?: boolean) => void,
    signal: AbortSignal,
    onSend?: () => void
  ) {
    if (signal.aborted) return;
    // Product grants can be revoked between attempts. Ask on every explicit
    // join or creation before sending this person's nickname.
    const result = await ensureProductHostRoomPermissions(signalUrl, undefined, {
      signal,
      remoteUrls: [dotifyApiUrl, import.meta.env.VITE_DOTIFY_MEDIA_EDGE_URL].filter((url): url is string => Boolean(url))
    }).catch((): ProductHostRoomPermissionResult => ({ ok: false, reason: 'Room service unavailable.' }));
    if (signal.aborted) return;
    if (!result.ok) {
      const messages = event === 'room:join' ? guestPermissionMessage : hostPermissionMessage;
      onFailure(result.denied ? messages[result.denied] : 'Room service unavailable.');
      return;
    }
    const activeSocket = connectSocket();
    let settled = false;
    let timeoutId = 0;

    function cleanup() {
      activeSocket.off('connect', send);
      activeSocket.off('connect_error', fail);
      if (timeoutId) window.clearTimeout(timeoutId);
      signal.removeEventListener('abort', cancel);
    }

    function cancel() {
      settled = true;
      cleanup();
    }

    function fail() {
      if (settled) return;
      settled = true;
      cleanup();
      if (!signal.aborted) onFailure('Room service unavailable.');
    }

    function send() {
      if (settled || signal.aborted) return;
      settled = true;
      cleanup();
      // Only a synchronous adapter refusal proves there is no membership
      // to release. Once handed off, a lost reply must never trigger replay.
      const connection = entryConnection.current;
      const socketId = activeSocket.id;
      let answered = false;
      let sent = false;
      function dispatched() {
        if (sent || signal.aborted) return;
        sent = true;
        onSend?.();
      }
      activeSocket.request(event, payload, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS, connectedOnly: true }, (error, response) => {
        if (answered || signal.aborted) return;
        answered = true;
        if (!sent && error instanceof RoomRequestNotSent) {
          onFailure('The connection dropped before your request was sent.');
          return;
        }
        dispatched();
        const current = activeSocket === socketRef.current && activeSocket.connected && activeSocket.id === socketId && entryConnection.current === connection;
        if (error || response === undefined || !current)
          onFailure(event === 'room:create' ? 'We couldn’t confirm that your room opened.' : 'We couldn’t confirm you joined.', current);
        else onAck(response);
      });
      if (!answered) dispatched();
    }

    signal.addEventListener('abort', cancel, { once: true });
    timeoutId = window.setTimeout(fail, SIGNAL_ACK_TIMEOUT_MS);
    if (activeSocket.connected) {
      send();
    } else {
      activeSocket.once('connect', send);
      activeSocket.once('connect_error', fail);
    }

    return activeSocket;
  }

  async function requestOpenRooms(showBusy = false) {
    if (showBusy) {
      setIsRefreshingRooms(true);
    }
    // Discovery is public metadata and does not capture or receive media. Do
    // not gate it on Product WebRTC/Remote permission preflight: Product Web
    // can reject that passive prompt before Socket.IO gets a chance to list a
    // perfectly live room. Join/create request their own
    // permissions from the user's explicit gesture.
    const socket = connectSocket();
    socket.emit('rooms:list', (rooms: OpenRoom[]) => {
      setSignalRooms(normalizeRooms(rooms));
      if (showBusy) {
        setIsRefreshingRooms(false);
      }
    });
  }

  function changeMode(nextMode: Mode) {
    modeRef.current = nextMode;
    setMode(nextMode);
  }

  function captureAudioStream(audio: HTMLMediaElement) {
    // E2E: stream a synthetic near-silent track instead of capturing the local
    // element, so the host always has a transmittable audio track in CI.
    if (isRoomJoinE2e && shouldUseRoomJoinE2eSyntheticCapture()) return createRoomJoinE2eCaptureStream();
    // One Web Audio destination survives pause/seek on this element. Next
    // creates a new generation and replaces the sender's track. Native capture
    // can retire tracks between metadata and playing; prefer the stable graph.
    const normalized = normalizedAudioCapture(audio);
    if (normalized) {
      normalized.sync();
      void normalized.resume().catch(() => undefined);
      return normalized.stream;
    }
    const contextCtor = window.AudioContext ?? (window as AudioContextWindow).webkitAudioContext;
    if (!contextCtor) {
      const capturable = audio as CapturableMediaElement;
      const stream = capturable.captureStream?.() ?? capturable.mozCaptureStream?.();
      if (stream) return stream;
      throw new Error('This browser cannot host room audio streams. Join as a listener from this device, or host from a browser with WebRTC audio capture.');
    }

    const existing = webAudioElementCaptures.get(audio);
    if (existing) {
      syncWebAudioMonitorGain(audio, existing);
      void resumeHostAudioOutput(audio).catch(() => undefined);
      return existing.stream;
    }

    const context = new contextCtor();
    const source = context.createMediaElementSource(audio);
    const destination = createRoomCaptureDestination(context);
    const playbackGain = context.createGain();
    const monitorGain = context.createGain();
    playbackGain.gain.value = 0;
    source.connect(playbackGain);
    playbackGain.connect(destination);
    // Once a media element is routed through Web Audio, monitor it locally too.
    // The WebRTC leg is connected before this gain, so host mute only affects
    // the host's local output and never silences room listeners.
    playbackGain.connect(monitorGain).connect(context.destination);
    const fallbackCapture: WebAudioElementCapture = {
      context,
      source,
      destination,
      playbackGain,
      monitorGain,
      stream: destination.stream,
      onVolumeChange: () => undefined
    };
    fallbackCapture.onVolumeChange = () => syncWebAudioMonitorGain(audio, fallbackCapture);
    syncWebAudioMonitorGain(audio, fallbackCapture);
    audio.addEventListener('volumechange', fallbackCapture.onVolumeChange);
    webAudioElementCaptures.set(audio, fallbackCapture);
    registerHostAudioOutput(audio, {
      context,
      sync: () => syncWebAudioMonitorGain(audio, fallbackCapture),
      silence: () => {
        playbackGain.gain.value = 0;
        monitorGain.gain.value = 0;
      },
      release: () => retireWebAudioElementCapture(audio)
    });
    void resumeHostAudioOutput(audio).catch(() => undefined);
    if (isRoomJoinE2e) recordRoomJoinE2eWebAudioCapture();
    // Do NOT throw when there is no audio track yet: capture can legitimately
    // run before the element starts producing audio (e.g. at loadedmetadata,
    // before play). The caller checks for a live track and retries on play,
    // rather than failing the whole room with "no audio track".
    return fallbackCapture.stream;
  }

  function streamHasLiveAudio(stream: MediaStream | null): boolean {
    return Boolean(stream && stream.getAudioTracks().some(track => track.readyState === 'live'));
  }

  function hasReusableLocalCapture(): boolean {
    const audio = localAudioRef.current;
    const source = audioSourceRef.current;
    if (!audio || !source || !ownsCaptureSource(audio, source)) return false;
    return shouldReuseCapture(
      capturedSourceRef.current,
      source,
      streamHasLiveAudio(localStreamRef.current),
      captureStartedPausedRef.current,
      audio.paused,
      capturedAudioElementRef.current === audio
    );
  }

  function closePlaceholderAudioStream() {
    const placeholder = placeholderAudioStreamRef.current;
    if (!placeholder) return;
    placeholderAudioStreamRef.current = null;
    try {
      placeholder.oscillator.stop();
    } catch {
      // Already stopped.
    }
    for (const track of placeholder.stream.getTracks()) {
      track.stop();
    }
    void placeholder.context.close().catch(() => undefined);
  }

  function createPlaceholderAudioStream(): MediaStream | null {
    const existing = placeholderAudioStreamRef.current;
    if (existing && streamHasLiveAudio(existing.stream)) return existing.stream;

    closePlaceholderAudioStream();
    const contextCtor = window.AudioContext ?? (window as AudioContextWindow).webkitAudioContext;
    if (!contextCtor) return null;

    const context = new contextCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const destination = createRoomCaptureDestination(context);
    // Near-silent track: enough for WebRTC negotiation, inaudible while the
    // real media element capture finishes preparing.
    gain.gain.value = 0.0001;
    oscillator.connect(gain).connect(destination);
    oscillator.start();
    void context.resume().catch(() => undefined);

    placeholderAudioStreamRef.current = { context, oscillator, stream: destination.stream };
    return destination.stream;
  }

  function ownsCaptureSource(audio: HTMLAudioElement, source: string) {
    return modeRef.current === 'host' && localAudioRef.current === audio && audio.getAttribute('src') === source;
  }

  // The intent spans permission, preparation and admission. A new room with
  // the same code, song and DOM element still has a different owner.
  function captureOwner() {
    return hostVisitRef.current?.creationSignal ?? roomCreationRef.current.pendingSignal;
  }

  async function ensureCapturableAudioSource(audio: HTMLAudioElement, source: string, owner: AbortSignal | undefined, stillCurrent: () => boolean) {
    if (!shouldMaterializeRemoteSource(source)) {
      return source;
    }

    // Solo playback shares host mode and media callbacks with a Room.
    // Only a pending or admitted Room needs an HTTP source copied for
    // capture. Even a cache hit would replace the playing solo element.
    if (!owner || owner.aborted) return null;

    // loadedmetadata, play and playing can all arrive before the first
    // download finishes. Only the first call may replace this element.
    // A replay of the same URL on a new element owns a separate attempt.
    const previous = captureReads.current.get(audio);
    if (previous?.source === source && previous.owner === owner) return null;
    const read = { source, owner };
    captureReads.current.set(audio, read);
    const cachedSource = resolvedAudioSourcesRef.current?.get(source);
    if (cachedSource) return cachedSource;
    let replaced = false;
    try {
      const response = await fetch(source);
      if (!response.ok) throw new Error(`Unable to load audio source (${response.status})`);
      const blob = await response.blob();
      if (captureReads.current.get(audio) !== read || !stillCurrent()) return null;
      const objectUrl = URL.createObjectURL(blob);
      objectUrlsRef.current?.add(objectUrl);
      resolvedAudioSourcesRef.current?.set(source, objectUrl);
      replaced = true;
      return objectUrl;
    } finally {
      if (!replaced && captureReads.current.get(audio) === read) captureReads.current.delete(audio);
    }
  }

  // A skip or an unlock may finish on the other side of the creation ACK.
  // Resume requests reuse hostRequestRef, but they do not start a new visit.
  function dispatchedOpening() {
    return roomCreationRef.current.pendingSignal ? (hostRequestRef.current ?? undefined) : undefined;
  }

  function playbackVisit() {
    return hostVisitRef.current?.id ?? dispatchedOpening();
  }

  function beginPlaybackSelection() {
    // A media key can arrive after the ACK but before the matching layout
    // commit. Only that narrow window may borrow this not-yet-rendered visit.
    const admitting = hostVisitRef.current;
    const opening = admitting?.onAdmissionCommit ? admitting.id : dispatchedOpening();
    const expected = hostVisit ?? (!roomId ? opening : undefined);
    // Permission and connection can both be pending before dispatch. A solo
    // skip then supersedes the opening, so that source can never go live.
    if (!expected && !roomId && !roomIdRef.current && modeRef.current === 'host' && roomCreationRef.current.pendingSignal) {
      cancelRoomCreation();
    }
    const current = () => modeRef.current === 'host' && (expected ? playbackVisit() === expected : !roomId && !roomIdRef.current && !captureOwner());
    return {
      forRoomCapture: Boolean(expected),
      current,
      socketEmit: trackEmitter(expected),
      closeHostPeers: () => retireHostCapture(expected)
    };
  }

  const trackEmitter =
    (expected: symbol | undefined): RoomTrackEmitter =>
    (event, ...args) => {
      const visit = hostVisitRef.current;
      if (!visit || visit.id !== expected) return;
      const host = currentHost();
      // A catalogue selection alone does not establish a playable capture.
      // An explicit clear, however, supersedes any pending credits.
      if (event === 'room:track') {
        const track = args[0];
        if (track === null) {
          retireHostCapture(expected);
          visit.credits = null;
          host?.socket.emit('room:track', null);
        } else if ('title' in track) host?.socket.emit('room:track', roomCredits(track));
        return;
      }
      if (host) host.socket.emit(event, ...args);
    };

  const socketEmit: RoomTrackEmitter = (event, ...args) => trackEmitter(hostVisit)(event, ...args);
  const closeHostPeers = () => retireHostCapture(hostVisit);

  function prepareLocalStream(source: string | null, info: TrackInfo | null) {
    if (hostVisitRef.current?.id !== hostVisit) return Promise.resolve();
    return prepareCurrentStream(source, info);
  }

  async function prepareCurrentStream(currentAudioSource: string | null, currentTrackInfo: TrackInfo | null) {
    const audio = localAudioRef.current;
    if (!audio) return;
    const previousCapturedAudio = capturedAudioElementRef.current;
    const previousStream = localStreamRef.current;
    if (modeRef.current !== 'host') {
      if (previousCapturedAudio && previousCapturedAudio !== audio) {
        retireCapturedAudioElement(previousCapturedAudio, previousStream);
      }
      return;
    }
    if (!currentAudioSource || !ownsCaptureSource(audio, currentAudioSource)) return;

    const owner = captureOwner();
    const stillCurrent = () =>
      owner === captureOwner() && (!owner || audioSourceRef.current === currentAudioSource) && ownsCaptureSource(audio, currentAudioSource);
    if (!stillCurrent()) return;
    try {
      const capturableSource = await ensureCapturableAudioSource(audio, currentAudioSource, owner, stillCurrent);
      // A slow fetch must never publish a source superseded by another Next.
      if (!capturableSource || !stillCurrent()) return;
      if (capturableSource !== currentAudioSource) {
        setSessionStatus('Preparing source');
        setAudioSource(capturableSource);
        return;
      }

      // Already streaming this exact source with a live track? Do nothing.
      // This is what makes play/pause/seek cheap: they re-trigger this path but
      // must not rebuild every listener peer. Only a real source change
      // (skip/next/loop-into-new-track) falls through to re-capture.
      if (hasReusableLocalCapture()) {
        setLocalStreamReady(true);
        return;
      }

      const stream = captureAudioStream(audio);
      if (!streamHasLiveAudio(stream)) {
        // No live track yet. This is normal for the first attempt (captured at
        // loadedmetadata, before playback), so we keep the old stream and let
        // onPlay retry. But a source that never yields a track (unsupported
        // codec, genuinely silent asset) would retry forever; after a few
        // attempts, surface the failure instead of leaving a silent player.
        const { attempt, exhausted } = nextCaptureAttempt(captureAttemptRef.current, currentAudioSource);
        captureAttemptRef.current = attempt;
        if (exhausted) {
          setError('Audio capture is unavailable for this track in this browser.');
          setSessionStatus('Capture unavailable');
        }
        return;
      }
      // A live track appeared: clear the trackless-attempt counter.
      captureAttemptRef.current = { source: null, count: 0 };

      const track: TrackInfo = {
        ...(currentTrackInfo ?? {
          title: 'Untitled',
          artist: 'Unknown artist',
          hash: '',
          bulletinRef: '',
          duration: 0,
          updatedAt: Date.now()
        }),
        duration: Number.isFinite(audio.duration) ? audio.duration : 0,
        updatedAt: Date.now()
      };

      const previousPlaceholderStream = placeholderAudioStreamRef.current?.stream ?? null;
      localStreamRef.current = stream;
      capturedAudioElementRef.current = audio;
      capturedSourceRef.current = currentAudioSource;
      captureStartedPausedRef.current = audio.paused;
      setLocalStreamReady(true);
      setTrackInfo(track);
      const credits = roomCredits(track);
      const visit = hostVisitRef.current;
      if (visit) visit.credits = credits;
      else if (owner) openingCredits.current.set(owner, credits);
      const host = currentHost();
      if (host) {
        setSessionStatus('Live');
        host.socket.emit('room:track', credits);
      } else if (!roomIdRef.current) setSessionStatus('Audio ready');
      emitPlayerState(true);

      await publishLocalStreamToListeners(stream);
      if (previousCapturedAudio && previousCapturedAudio !== audio) {
        retireCapturedAudioElement(previousCapturedAudio, previousStream);
      }
      if (previousPlaceholderStream && previousPlaceholderStream !== stream) {
        closePlaceholderAudioStream();
      }
      // A recapture on the same element can share browser-owned tracks. Old
      // generations may already be retired by PersistentAudio; this cleanup
      // also covers captures that outlive a mode transition.
    } catch (streamError) {
      if (!stillCurrent()) return;
      setError(streamError instanceof Error ? streamError.message : 'Audio capture unavailable in this browser');
      setSessionStatus('Capture unavailable');
    }
  }

  async function publishLocalStreamToListeners(stream: MediaStream) {
    const host = currentHost();
    if (!host) return;
    const audioTrack = stream.getAudioTracks().find(track => track.readyState === 'live');
    if (!audioTrack) return;

    const listeners = [...host.listeners];
    const ownsStream = (id: string, listener: HostListener) =>
      currentHost() === host && localStreamRef.current === stream && host.listeners.get(id) === listener;
    await Promise.all(
      listeners.map(async ([id, listener]) => {
        const peer = hostPeersRef.current.get(id);
        const sender = peer?.getSenders().find(candidate => candidate.track?.kind === 'audio');
        if (peer && sender && listenerPeerState(peer) !== 'closed') {
          try {
            if (sender.track !== audioTrack) {
              await sender.replaceTrack(audioTrack);
              if (!ownsStream(id, listener) || !ownsHostPeer(id, peer)) return;
              if (isRoomJoinE2e) recordRoomJoinE2eReplaceTrack();
            }
            upsertListenerStatus(id, getPeerStatus(listenerPeerState(peer)));
            return;
          } catch {
            if (!ownsStream(id, listener) || !ownsHostPeer(id, peer)) return;
            console.warn('Could not replace the room track. Reconnecting audio.');
          }
        }

        await createOfferForListener(id);
      })
    );

    if (listeners.some(([id, listener]) => ownsStream(id, listener) && hostPeersRef.current.has(id))) {
      host.socket.emit('room:stream-ready');
      if (isRoomJoinE2e) recordRoomJoinE2eStreamReadySignal();
      publishRoomQuality('stream-ready', 'host', {
        listenerCount: listenersRef.current.length
      });
    }
  }

  async function pairListenerOrPrepareStream(host: HostConnection, listenerId: string) {
    // Both joined and ready are authoritative, even before React commits a
    // roster. A retry with the same socket ID starts a fresh negotiation.
    const listener: HostListener = {};
    host.listeners.set(listenerId, listener);
    closeHostPeer(listenerId);
    if (localStreamRef.current && hasReusableLocalCapture()) {
      setLocalStreamReady(true);
      await createOfferForListener(listenerId, { allowPlaceholder: Boolean(audioSourceRef.current) });
      return;
    }

    const audio = localAudioRef.current;
    const source = audioSourceRef.current;
    if (!audio || !source || !ownsCaptureSource(audio, source)) return;
    setSessionStatus('Preparing audio');
    await prepareCurrentStream(source, trackInfoRef.current);
    // A trackless attempt retains the previous stream only for cleanup.
    if (localStreamRef.current && localStreamRef.current !== placeholderAudioStreamRef.current?.stream && !hasReusableLocalCapture()) return;
    if (currentHost() === host && host.listeners.get(listenerId) === listener && !listener.offer && ownsCaptureSource(audio, source)) {
      await createOfferForListener(listenerId, { allowPlaceholder: true });
    }
  }

  function emitPlayerState(force = false) {
    const audio = localAudioRef.current;
    if (!audio || modeRef.current !== 'host') return;
    syncHostAudioOutput(audio);
    const playing = !audio.paused && !audio.ended && !audio.seeking && audio.readyState >= 3;
    // Disable captured output during pause/seek/stall without ending tracks.
    localStreamRef.current?.getAudioTracks().forEach(track => {
      track.enabled = playing;
    });

    const timestamp = Date.now();
    if (!force && timestamp - lastPlayerStateEmitRef.current < 900) return;

    lastPlayerStateEmitRef.current = timestamp;
    const state: PlayerState = {
      playing,
      currentTime: audio.currentTime,
      duration: Number.isFinite(audio.duration) ? audio.duration : 0,
      updatedAt: timestamp
    };

    setPlayerState(state);
    const host = currentHost();
    if (host) publishPlayerState(host.socket, state, force);
  }

  function startHostConnectionTimeout(listenerId: string, peer: RTCPeerConnection) {
    clearHostConnectionTimer(listenerId);
    const timer = window.setTimeout(() => {
      if (hostConnectionTimersRef.current.get(listenerId) !== timer || !ownsHostPeer(listenerId, peer)) return;
      hostConnectionTimersRef.current.delete(listenerId);
      const state = listenerPeerState(peer);
      if (state === 'connected' || state === 'closed') return;
      upsertListenerStatus(listenerId, 'disconnected');
      setSessionStatus('Listener audio blocked');
      setError(webRtcConnectionFailureMessage(turnRelayAvailableRef.current));
      publishRoomQuality('connection-timeout', 'host', {
        peerId: listenerId,
        elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
        listenerCount: listenersRef.current.length
      });
      emitWebRtcDiagnostic('host:connection-timeout', { peer });
    }, WEBRTC_CONNECTION_TIMEOUT_MS);
    hostConnectionTimersRef.current.set(listenerId, timer);
  }

  function requestListenerAudioOffer(status: string) {
    if (modeRef.current !== 'listener' || !roomIdRef.current) return;

    const retryCount = listenerAudioRetryCountRef.current;
    const retryElapsedMs = retryCount > 0 ? elapsedSince(listenerConnectionStartedAtRef.current) : undefined;
    pendingIceCandidatesRef.current.clear();
    closeListenerPeer();
    listenerOfferReceivedRef.current = false;
    listenerConnectionStartedAtRef.current = monotonicNow();
    setError(null);
    setSessionStatus(status);
    publishRoomQuality(retryCount > 0 || /^retrying/i.test(status) ? 'retry-requested' : 'listener-ready', 'listener', {
      retryCount,
      elapsedMs: retryElapsedMs,
      detail: status
    });
    connectSocket().emit('listener:ready');
    startListenerConnectionTimeout();
  }

  function startListenerConnectionTimeout() {
    clearListenerConnectionTimer();
    listenerConnectionTimerRef.current = window.setTimeout(() => {
      listenerConnectionTimerRef.current = null;
      const peer = listenerPeerRef.current;
      if (peer && listenerPeerState(peer) === 'connected' && remoteAudioRef.current?.srcObject) return;

      if (listenerAudioRetryCountRef.current < WEBRTC_AUTOMATIC_RETRIES && roomIdRef.current && socketRef.current?.connected) {
        listenerAudioRetryCountRef.current += 1;
        requestListenerAudioOffer('Retrying live audio');
        return;
      }

      setSessionStatus(listenerOfferReceivedRef.current ? 'Audio connection failed' : 'Waiting for host audio');
      setError(
        listenerOfferReceivedRef.current
          ? webRtcConnectionFailureMessage(turnRelayAvailableRef.current)
          : 'The host did not send a live-audio offer. Ask the host to retry the room.'
      );
      publishRoomQuality('connection-timeout', 'listener', {
        retryCount: listenerAudioRetryCountRef.current,
        elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current),
        detail: listenerOfferReceivedRef.current ? 'connection-timeout' : 'offer-timeout'
      });
      emitWebRtcDiagnostic(listenerOfferReceivedRef.current ? 'listener:connection-timeout' : 'listener:offer-timeout', { peer });
    }, WEBRTC_CONNECTION_TIMEOUT_MS);
  }

  function createHostPeer(listenerId: string, iceServers: RTCIceServer[], stream: MediaStream | null = localStreamRef.current) {
    hostPeerStartedAtRef.current.set(listenerId, monotonicNow());
    const peer = createRoomPeerConnection(iceServers);
    hostPeersRef.current.set(listenerId, peer);
    guestObservation?.listen(listenerId, peer);

    if (stream) {
      for (const track of stream.getAudioTracks()) {
        peer.addTrack(track, stream);
      }
    }

    let emittedIceCandidate = false;
    peer.onicecandidate = event => {
      if (!ownsHostPeer(listenerId, peer)) return;
      if (event.candidate) {
        emittedIceCandidate = true;
        socketRef.current?.emit('webrtc:ice-candidate', {
          targetId: listenerId,
          candidate: event.candidate.toJSON()
        });
        return;
      }
      if (!emittedIceCandidate && !hasIceCandidate(peer.localDescription) && listenerPeerState(peer) !== 'closed') {
        setSessionStatus('WebRTC permission blocked');
        setError('The Product host did not expose a WebRTC network route. Confirm that WebRTC permission is allowed for Dotify.');
      }
    };
    peer.onicecandidateerror = event => {
      if (!ownsHostPeer(listenerId, peer)) return;
      emitWebRtcDiagnostic('host:ice-candidate-error', {
        errorCode: event.errorCode,
        peer
      });
    };
    const onHostConnectionChange = () => {
      if (!ownsHostPeer(listenerId, peer)) return;
      const state = listenerPeerState(peer);
      const status = getPeerStatus(state);
      upsertListenerStatus(listenerId, status);
      if (status === 'connected') {
        clearHostConnectionTimer(listenerId);
        setSessionStatus('Live');
        setError(null);
        void publishPeerRoomQuality('peer-connected', 'host', peer, {
          peerId: listenerId,
          elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
          listenerCount: listenersRef.current.length
        });
      } else if (state === 'failed') {
        void publishPeerRoomQuality('peer-failed', 'host', peer, {
          peerId: listenerId,
          elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
          listenerCount: listenersRef.current.length
        });
      } else if (state === 'disconnected') {
        void publishPeerRoomQuality('peer-disconnected', 'host', peer, {
          peerId: listenerId,
          elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
          listenerCount: listenersRef.current.length
        });
      }
    };

    if (peer.connectionState) peer.onconnectionstatechange = onHostConnectionChange;
    else peer.oniceconnectionstatechange = onHostConnectionChange;
    return peer;
  }

  async function createOfferForListener(listenerId: string, options: { allowPlaceholder?: boolean } = {}) {
    const host = currentHost();
    const listener = host?.listeners.get(listenerId);
    if (!host || !listener) return;
    if (listener.offer) closeHostPeer(listenerId);
    const attempt = Symbol();
    listener.offer = attempt;
    const ownsOffer = () => currentHost() === host && host.listeners.get(listenerId) === listener && listener.offer === attempt;
    try {
      let stream = localStreamRef.current;
      if (!stream && options.allowPlaceholder && audioSourceRef.current) {
        stream = createPlaceholderAudioStream();
        if (stream) {
          localStreamRef.current = stream;
          setSessionStatus('Preparing live audio');
        }
      }

      if (!stream) {
        upsertListenerStatus(listenerId, 'waiting');
        return;
      }

      const iceServers = await resolveRoomIceServers(ownsOffer);
      if (!ownsOffer()) return;
      const peer = createHostPeer(listenerId, iceServers, stream);
      upsertListenerStatus(listenerId, 'connecting');

      if (isRoomJoinE2e) recordRoomJoinE2eOffer();
      const offer = await peer.createOffer();
      if (!ownsOffer()) return;
      await peer.setLocalDescription(offer);
      if (!ownsOffer()) return;
      if (!hasAudioMediaSection(peer.localDescription)) {
        throw new Error('The host WebRTC offer contains no audio track. Retry playback before opening the room.');
      }
      const outboundOffer = roomJoinE2eOfferSnapshot(peer.localDescription?.toJSON() ?? offer);
      const offerDelayMs = roomJoinE2eOfferDelayMs();
      if (offerDelayMs > 0) {
        await new Promise(resolve => window.setTimeout(resolve, offerDelayMs));
        if (!ownsOffer()) return;
      }
      host.socket.emit('webrtc:offer', {
        targetId: listenerId,
        offer: outboundOffer
      });
      publishRoomQuality('offer-sent', 'host', {
        peerId: listenerId,
        elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
        listenerCount: listenersRef.current.length
      });
      startHostConnectionTimeout(listenerId, peer);
    } catch (offerError) {
      if (!ownsOffer()) return;
      upsertListenerStatus(listenerId, 'disconnected');
      setError(offerError instanceof Error ? offerError.message : 'Unable to create WebRTC offer');
      publishRoomQuality('peer-failed', 'host', {
        peerId: listenerId,
        elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
        detail: 'create-offer-failed'
      });
      emitWebRtcDiagnostic('host:create-offer-failed');
      closeHostPeer(listenerId);
    }
  }

  async function acceptOffer(from: string, offer: RTCSessionDescriptionInit) {
    if (modeRef.current !== 'listener' || !roomIdRef.current) return;
    const visit = listenerVisitRef.current;
    const socket = socketRef.current;
    if (!visit?.acceptingOffers || !socket?.connected || !from || (hostIdRef.current && from !== hostIdRef.current)) return;
    if (!hasAudioMediaSection(offer)) {
      setSessionStatus('Host audio unavailable');
      setError('The host sent a room offer without an audio track. Ask the host to restart playback and retry the room.');
      return;
    }

    hostIdRef.current = from;
    // ICE candidates may precede the offer on Product Mobile. Preserve that
    // queue while cancelling work for any previous offer, even in this room.
    closeListenerPeer({ clearPendingCandidates: false });
    const attempt = Symbol();
    listenerOfferRef.current = attempt;
    const socketId = socket.id;
    const ownsOffer = () =>
      listenerOfferRef.current === attempt &&
      listenerVisitRef.current === visit &&
      visit.acceptingOffers &&
      hostIdRef.current === from &&
      socketRef.current === socket &&
      socket.connected &&
      socket.id === socketId;
    let phase = 'prepare-answer';
    let peer: RTCPeerConnection | null = null;
    try {
      listenerOfferReceivedRef.current = true;
      setSessionStatus('Negotiating live audio');
      publishRoomQuality('offer-received', 'listener', {
        peerId: from,
        elapsedMs: elapsedSince(listenerJoinStartedAtRef.current)
      });

      phase = 'resolve-ice';
      const iceServers = await resolveRoomIceServers(ownsOffer);
      if (!ownsOffer()) return;
      phase = 'create-peer';
      peer = createRoomPeerConnection(iceServers);
      listenerPeerRef.current = peer;

      peer.ontrack = event => {
        if (!ownsOffer()) return;
        const [stream] = event.streams;
        if (remoteAudioRef.current && stream) {
          remoteAudioRef.current.srcObject = stream;
          publishRoomQuality('remote-track', 'listener', {
            peerId: from,
            elapsedMs: elapsedSince(listenerJoinStartedAtRef.current)
          });
          cueRemotePlayback('Live');
          // Playback is triggered by usePlayback which correctly surfaces
          // 'autoplay-blocked' to the UI when the browser policy blocks autoplay.
        }
      };
      peer.onicecandidate = event => {
        if (ownsOffer() && event.candidate) {
          socket.emit('webrtc:ice-candidate', {
            targetId: from,
            candidate: event.candidate.toJSON()
          });
        }
      };
      peer.onicecandidateerror = event => {
        if (!ownsOffer()) return;
        emitWebRtcDiagnostic('listener:ice-candidate-error', {
          errorCode: event.errorCode,
          peer
        });
      };
      const onConnectionChange = () => {
        if (!peer || !ownsOffer()) return;
        const state = listenerPeerState(peer);
        if (state === 'connected') {
          cueRemotePlayback();
          setError(null);
          socket.emit('peer:connected', { targetId: from });
          void publishPeerRoomQuality('peer-connected', 'listener', peer, {
            peerId: from,
            elapsedMs: elapsedSince(listenerJoinStartedAtRef.current)
          });
          return;
        }
        setRemoteReady(false);
        if (state === 'failed') {
          setSessionStatus('Audio connection failed');
          clearListenerConnectionTimer();
          setError(webRtcConnectionFailureMessage(turnRelayAvailableRef.current));
          void publishPeerRoomQuality('peer-failed', 'listener', peer, {
            peerId: from,
            elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current)
          });
          emitWebRtcDiagnostic('listener:connection-failed', { peer });
        } else if (state === 'disconnected') {
          setSessionStatus('Reconnecting audio');
          void publishPeerRoomQuality('peer-disconnected', 'listener', peer, {
            peerId: from,
            elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current)
          });
        } else setSessionStatus('Connecting audio');
      };
      if (peer.connectionState) peer.onconnectionstatechange = onConnectionChange;
      else peer.oniceconnectionstatechange = onConnectionChange;

      phase = 'set-remote-description';
      await peer.setRemoteDescription(offer);
      if (!ownsOffer()) return;
      phase = 'flush-remote-candidates';
      await flushRemoteCandidates(from, peer, ownsOffer);
      if (!ownsOffer()) return;
      phase = 'create-answer';
      const answer = await peer.createAnswer();
      if (!ownsOffer()) return;
      phase = 'set-local-description';
      await peer.setLocalDescription(answer);
      if (!ownsOffer()) return;
      phase = 'send-answer';
      socket.emit('webrtc:answer', {
        targetId: from,
        answer: peer.localDescription
      });
      publishRoomQuality('answer-sent', 'listener', {
        peerId: from,
        elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current)
      });
      startListenerConnectionTimeout();
    } catch (answerError) {
      if (!ownsOffer()) return;
      clearListenerConnectionTimer();
      emitWebRtcDiagnostic(`listener:${phase}-failed`, { peer });
      const detail = describeWebRtcError(answerError).message;
      setError(`Live audio could not start on this device (${phase}): ${detail}`);
      setSessionStatus('WebRTC error');
      publishRoomQuality('peer-failed', 'listener', {
        peerId: from,
        elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current),
        detail: phase
      });
    }
  }

  async function acceptAnswer(from: string, answer: RTCSessionDescriptionInit) {
    const peer = hostPeersRef.current.get(from);
    if (!peer || !ownsHostPeer(from, peer)) return;

    try {
      await peer.setRemoteDescription(answer);
      if (!ownsHostPeer(from, peer)) return;
      await flushRemoteCandidates(from, peer, () => ownsHostPeer(from, peer));
    } catch (answerError) {
      if (!ownsHostPeer(from, peer)) return;
      upsertListenerStatus(from, 'disconnected');
      setError(answerError instanceof Error ? answerError.message : 'Invalid WebRTC answer');
      closeHostPeer(from);
    }
  }

  function queueRemoteCandidate(from: string, candidate: RTCIceCandidateInit) {
    queuePendingIce(pendingIceCandidatesRef.current, from, candidate);
  }

  async function flushRemoteCandidates(from: string, peer: RTCPeerConnection, isCurrent: () => boolean) {
    const pending = pendingIceCandidatesRef.current.get(from);
    if (!pending?.length) return;

    pendingIceCandidatesRef.current.delete(from);
    for (const candidate of pending) {
      if (!isCurrent()) return;
      try {
        await peer.addIceCandidate(candidate);
      } catch {
        if (!isCurrent()) return;
        console.warn('ICE candidate rejected');
      }
    }
  }

  async function addRemoteCandidate(from: string, candidate: RTCIceCandidateInit) {
    if (!candidate || !roomIdRef.current) return;
    const hosting = modeRef.current === 'host';
    if (hosting && !currentHost()?.listeners.has(from)) return;
    if (modeRef.current === 'listener' && (!listenerVisitRef.current?.acceptingOffers || (hostIdRef.current && hostIdRef.current !== from))) return;
    const peer = hosting ? hostPeersRef.current.get(from) : listenerPeerRef.current;
    if (!peer || !peer.remoteDescription) {
      queueRemoteCandidate(from, candidate);
      return;
    }

    try {
      await peer.addIceCandidate(candidate);
    } catch {
      if (hosting ? !ownsHostPeer(from, peer) : listenerPeerRef.current !== peer) return;
      console.warn('ICE candidate rejected');
    }
  }

  function cancelRoomCreation() {
    if (cancelPendingCreation()) {
      clearRoomState('Ready', null);
    } else {
      setSessionAction(previous => (previous === 'creating' ? 'idle' : previous));
    }
  }

  function beginRoomCreation() {
    dismissRoomFailure();
    cancelPendingJoin();
    cancelRoomCreation();
    const signal = roomCreationRef.current.begin();
    setSessionAction('creating');
    return signal;
  }

  function createSession(
    currentTrackInfo: TrackInfo | null,
    playbackMode: RoomPlaybackMode = 'full',
    event?: FormEvent<HTMLFormElement>,
    options: CreateSessionOptions = {}
  ) {
    event?.preventDefault();
    const creationSignal = options.creationSignal ?? beginRoomCreation();
    if (!roomCreationRef.current.isCurrent(creationSignal)) return;
    const chosenDisplayName = sanitizeDisplayName(options.displayName ?? displayName);
    if (!roomHostDisplayName(chosenDisplayName)) {
      roomCreationRef.current.cancel();
      setSessionAction('idle');
      setError('Choose the name people will see in the room.');
      return;
    }
    if (productHostWebRtcUnavailable) {
      roomCreationRef.current.cancel();
      setSessionAction('idle');
      changeMode('host');
      navigateToView('player');
      setSessionStatus('Browser required');
      setError('This Polkadot Mobile build does not expose Product WebRTC. Open Dotify in the browser to host live audio.');
      return;
    }
    if (options.audioSourceHint) {
      audioSourceRef.current = options.audioSourceHint;
    }
    // Persist the chosen name on submit (not on every keystroke): storeDisplayName
    // no-ops for the untouched default, so a connected host is remembered without
    // recording a partial name typed into the create sheet.
    storeDisplayName(identityAddress, chosenDisplayName);
    setDisplayName(chosenDisplayName);
    setSessionAction('creating');
    changeMode('host');
    navigateToView('player');
    setError(null);
    setSessionStatus('Opening room');
    closeListenerPeer();
    hostRoomStartedAtRef.current = monotonicNow();
    publishRoomQuality('room-create-started', 'host', {
      listenerCount: 0
    });

    const request = Symbol();
    let socketId: string | undefined;
    emitAckWhenConnected(
      'room:create',
      {
        displayName: chosenDisplayName,
        track: currentTrackInfo && roomCredits(currentTrackInfo),
        playbackMode,
        ...(options.profile ? { profile: options.profile } : {})
      },
      (response: CreateRoomResponse) => {
        if (!roomCreationRef.current.finish(creationSignal)) return;
        const socket = socketRef.current;
        if (hostRequestRef.current !== request || !socket?.connected || socket.id !== socketId) {
          clearRoomState('Ready', null);
          setEntryFailure({ status: 'Error', message: 'We couldn’t confirm that your room opened.' });
          return;
        }
        hostRequestRef.current = null;
        setSessionAction('idle');
        if (!response.ok) {
          setEntryFailure({ status: 'Error', message: response.error });
          setSessionStatus('Ready');
          return;
        }

        roomIdRef.current = response.roomId;
        hostRoomRef.current?.close();
        hostRoomRef.current = new HostRoomSession(socket, response.roomId, response.hostResumeToken);
        hostConnectionRef.current = { socket, socketId, roomId: response.roomId, listeners: new Map() };
        const selected = options.audioSourceHint;
        const opening = openingCredits.current.get(creationSignal);
        const retainedCaptureReady = opening !== null && hasReusableLocalCapture();
        const credits = retainedCaptureReady || opening === null ? opening : undefined;
        openingCredits.current.delete(creationSignal);
        hostVisitRef.current = {
          id: request,
          creationSignal,
          credits,
          onAdmissionCommit() {
            const source = audioSourceRef.current;
            if (credits === null || !selected || !source || (localAudioRef.current?.readyState ?? 0) < 1 || hasReusableLocalCapture()) return;
            if (source !== selected && source !== resolvedAudioSourcesRef.current?.get(selected)) return;
            void prepareCurrentStream(source, currentTrackInfo);
          }
        };
        publishRoomQuality('room-created', 'host', {
          roomId: response.roomId,
          elapsedMs: elapsedSince(hostRoomStartedAtRef.current),
          listenerCount: 0
        });
        setRoomId(response.roomId);
        if (credits !== undefined) socket.emit('room:track', credits);
        options.onCreated?.(response.roomId);
        emitPlayerState(true);
        setHostName(response.hostName);
        setListeners([]);
        listenersRef.current = [];
        setListenerCount(0);
        setRoomPlaybackMode(playbackMode);
        setChatMessages([]);
        setRoomActivity([]);
        setRoomTyping([]);
        setPinnedMessage(null);
        setReactionFeed([]);
        setRequestQueue([]);
        setRoomLineup([]);
        setLocalStreamReady(retainedCaptureReady);
        setSessionStatus(retainedCaptureReady ? 'Live' : 'Room open');
        requestOpenRooms();
      },
      (message, leavePossibleMembership) => {
        if (!roomCreationRef.current.isCurrent(creationSignal)) return;
        if (!leavePossibleMembership) roomCreationRef.current.finish(creationSignal);
        clearRoomState('Ready', null, { closePeers: false });
        setEntryFailure({ status: 'Error', message });
      },
      creationSignal,
      () => {
        socketId = socketRef.current?.id;
        hostRequestRef.current = request;
        roomCreationRef.current.markSent(creationSignal);
      }
    );
  }

  function failRoomJoin(message: string) {
    setJoinCode('');
    if (getInitialRoomCode()) clearRoomLink();
    clearRoomState('Ready', null);
    setEntryFailure({ status: 'Join failed', message });
  }

  function joinRoom(roomCode: string, options: { displayName?: string; announceArtist?: boolean; artistToken?: string } = {}) {
    dismissRoomFailure();
    const normalizedRoomId = normalizeRoomCode(roomCode);
    if (!normalizedRoomId) {
      setError('Room code required');
      return;
    }
    cancelRoomCreation();
    // Discovery can show our own room. Returning is navigation, not a join:
    // joining again would discard host authority and close its live peers.
    if (normalizedRoomId === roomIdRef.current) {
      navigateToView('player');
      return;
    }
    cancelPendingJoin();
    const joinController = new AbortController();
    pendingJoinRef.current = { controller: joinController };
    unsentArtistJoin.current = options.announceArtist ? joinController : null;
    const joinDisplayName = sanitizeDisplayName(options.displayName ?? displayName);

    // Persist the chosen name on a real join (not on every keystroke). No-ops
    // for the untouched default, so link/QR guests joining as "Listener" are
    // not recorded. A silent reconnect goes through rejoinRoom, not here.
    storeDisplayName(identityAddress, joinDisplayName);
    setDisplayName(joinDisplayName);
    // Joining can stall at a permission prompt before signaling leaves the old Room.
    hostRoomRef.current?.nearby?.stop();
    hostRoomRef.current?.close();
    hostRoomRef.current = null;
    setSessionAction('joining');
    // Replace the invitation entry so Back cannot restore a failed link or
    // open the location radar the person never selected.
    navigateToView('player', { replace: Boolean(getInitialRoomCode()) });
    setError(null);
    setSessionStatus('Joining room');
    hostVisitRef.current = null;
    closeHostConnection();
    closeListenerPeer();
    listenerJoinStartedAtRef.current = monotonicNow();
    listenerConnectionStartedAtRef.current = listenerJoinStartedAtRef.current;
    publishRoomQuality('room-join-started', 'listener', {
      roomId: normalizedRoomId
    });

    emitAckWhenConnected(
      'room:join',
      { roomId: normalizedRoomId, displayName: joinDisplayName, announceArtist: options.announceArtist, artistToken: options.artistToken },
      (response: JoinRoomResponse) => {
        pendingJoinRef.current = null;
        if (!response.ok) {
          failRoomJoin(response.error);
          return;
        }

        setSessionAction('idle');
        changeMode('listener');
        if (localAudioRef.current && !localAudioRef.current.paused) pauseHostAudio(localAudioRef.current);
        // Retire pending catalogue access and key reads before a guest owns
        // the player. A denied or cancelled invitation leaves solo intact.
        deps.onListenerAdmission();
        roomIdRef.current = response.roomId;
        hostIdRef.current = response.hostId;
        publishRoomQuality('room-joined', 'listener', {
          roomId: response.roomId,
          elapsedMs: elapsedSince(listenerJoinStartedAtRef.current),
          listenerCount: response.listenerCount
        });
        setRoomId(response.roomId);
        setJoinCode(response.roomId);
        setHostName(response.hostName);
        setTrackInfo(response.track);
        setPlayerState(response.playerState);
        if (response.listeners) {
          applyListenerRoster(response.listeners);
        } else {
          setListenerCount(response.listenerCount);
        }
        setRoomPlaybackMode(response.playbackMode === 'preview' ? 'preview' : 'full');
        setChatMessages(response.chatHistory ?? []);
        setRoomActivity(response.activity ?? []);
        setRoomTyping([]);
        setPinnedMessage(response.pinnedMessage ?? null);
        listenerVisitRef.current = { displayName: joinDisplayName, token: response.listenerResumeToken ?? '', acceptingOffers: true };
        if (options.announceArtist && !response.artistAnnounced)
          setError('You joined as an ordinary participant. This room service could not announce your artist visit.');
        setRequestQueue(response.requests ?? []);
        setRoomLineup(response.lineup ?? []);
        setSessionStatus(response.track ? 'Waiting stream' : 'Connected');
        listenerOfferReceivedRef.current = false;
        listenerAudioRetryCountRef.current = 0;
        listenerConnectionStartedAtRef.current = monotonicNow();
        startListenerConnectionTimeout();
        requestOpenRooms();
      },
      (message, leavePossibleMembership) => {
        // Never send a leave to a replacement connection.
        if (leavePossibleMembership) socketRef.current?.emit('room:leave');
        failRoomJoin(message);
      },
      joinController.signal,
      () => {
        if (pendingJoinRef.current?.controller === joinController) pendingJoinRef.current.sentOn = entryConnection.current;
        unsentArtistJoin.current = null;
      }
    );
  }

  // Silent re-join after a socket reconnect: same room, fresh socket id.
  // The host receives listener:joined and re-offers WebRTC.
  function rejoinRoom(targetRoomId: string) {
    const socket = socketRef.current;
    const visit = listenerVisitRef.current;
    if (!socket?.connected || !visit) return;
    const socketId = socket.id;
    const listenerResumeToken = visit.token;
    const attempt = Symbol();
    visit.rejoin = attempt;

    visit.acceptingOffers = false;
    closeListenerPeer();
    listenerJoinStartedAtRef.current = monotonicNow();
    listenerConnectionStartedAtRef.current = listenerJoinStartedAtRef.current;
    listenerOfferReceivedRef.current = false;
    listenerAudioRetryCountRef.current = 0;
    publishRoomQuality('room-join-started', 'listener', {
      roomId: targetRoomId,
      detail: 'socket-reconnect'
    });

    socket.request(
      'room:join',
      { roomId: targetRoomId, displayName: visit.displayName, listenerResumeToken },
      { timeoutMs: SIGNAL_ACK_TIMEOUT_MS, connectedOnly: true },
      (error, response) => {
        // A delayed reply belongs only to that membership and connection,
        // even if the person has since entered the same room again.
        if (visit !== listenerVisitRef.current || visit.rejoin !== attempt || !socket.connected || socketId !== socket.id || roomIdRef.current !== targetRoomId)
          return;
        if (error || !response || (response.ok && response.roomId !== targetRoomId)) {
          visit.rejoin = 'uncertain';
          setSessionStatus('Reconnecting');
          setError('The room connection is still recovering.');
          return;
        }
        if (!response.ok) {
          clearRoomState('Room closed', response.error);
          return;
        }

        roomIdRef.current = response.roomId;
        hostIdRef.current = response.hostId;
        visit.rejoin = undefined;
        visit.acceptingOffers = true;
        setError(null);
        publishRoomQuality('room-rejoined', 'listener', {
          roomId: response.roomId,
          elapsedMs: elapsedSince(listenerJoinStartedAtRef.current),
          listenerCount: response.listenerCount
        });
        setHostName(response.hostName);
        setTrackInfo(response.track);
        setPlayerState(response.playerState);
        if (response.listeners) {
          applyListenerRoster(response.listeners);
        } else {
          setListenerCount(response.listenerCount);
        }
        setRoomPlaybackMode(response.playbackMode === 'preview' ? 'preview' : 'full');
        setChatMessages(response.chatHistory ?? []);
        setRoomActivity(response.activity ?? []);
        setRoomTyping([]);
        setPinnedMessage(response.pinnedMessage ?? null);
        // An intervening account change may have withdrawn the artist visit.
        if (visit.token === listenerResumeToken) visit.token = response.listenerResumeToken ?? '';
        setRequestQueue(response.requests ?? []);
        setRoomLineup(response.lineup ?? []);
        setSessionStatus(response.track ? 'Waiting stream' : 'Connected');
        listenerConnectionStartedAtRef.current = monotonicNow();
        startListenerConnectionTimeout();
      }
    );
  }

  // A mobile host can briefly lose its signaling transport while the webview
  // remains alive. The opaque token proves continuity to the server without a
  // wallet prompt or public identifier; it is kept in memory for this room only.
  function resumeHostedRoom() {
    const host = hostRoomRef.current;
    if (!host || host.port !== socketRef.current || host.roomId !== roomIdRef.current || !host.port.connected) return;
    const socket = host.port;
    const socketId = socket.id;
    const request = Symbol();
    hostRequestRef.current = request;

    host.resume(SIGNAL_ACK_TIMEOUT_MS, response => {
      if (hostRequestRef.current !== request) return;
      hostRequestRef.current = null;
      if (
        modeRef.current !== 'host' ||
        hostRoomRef.current !== host ||
        roomIdRef.current !== host.roomId ||
        socketRef.current !== socket ||
        !socket.connected ||
        socket.id !== socketId
      )
        return;
      if (!response) {
        setSessionStatus('Reconnecting room');
        setError('The room connection is still recovering.');
        return;
      }
      const visit = hostVisitRef.current;
      if (!visit || socketRef.current !== socket || modeRef.current !== 'host') return;
      if (response.ok && response.roomId !== roomIdRef.current) {
        setSessionStatus('Reconnecting room');
        setError('The room connection is still recovering.');
        return;
      }
      if (!response.ok) {
        clearRoomState('Room closed', response.error);
        return;
      }

      hostConnectionRef.current = { socket, socketId, roomId: response.roomId, listeners: new Map() };
      // Socket emission does not prove delivery. Restore only this visit's
      // playable capture or explicit clear before the clock and guest pairing.
      const retainedCaptureReady = hasReusableLocalCapture();
      if (visit.credits === null || (visit.credits && retainedCaptureReady)) socket.emit('room:track', visit.credits);
      const lineup = response.lineup ?? [];
      if (visit.chosenLineup && !sameLineup(visit.chosenLineup, lineup)) {
        socket.emit('room:lineup', visit.chosenLineup);
      } else {
        setRoomLineup(lineup);
      }
      emitPlayerState(true);
      setHostName(response.hostName);
      applyListenerRoster(response.listeners);
      setChatMessages(response.chatHistory ?? []);
      setRoomActivity(response.activity ?? []);
      setPinnedMessage(response.pinnedMessage ?? null);
      setLocalStreamReady(retainedCaptureReady);
      setSessionStatus(retainedCaptureReady ? 'Live' : 'Room open');
      setError(null);
      publishRoomQuality('host-online', 'host', {
        roomId: response.roomId,
        listenerCount: response.listenerCount
      });
      requestOpenRooms();
    });
  }

  function joinSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    joinRoom(joinCode);
  }

  function updateDisplayName(nextDisplayName: string) {
    pendingRenameRef.current = null;
    const clean = sanitizeDisplayName(nextDisplayName);
    if (!isChosenDisplayName(clean)) {
      setError('Enter your name or nickname first.');
      return;
    }

    if (!roomIdRef.current) {
      setDisplayName(clean);
      storeDisplayName(identityAddress, clean);
      return;
    }

    const socket = socketRef.current;
    if (!socket?.connected) {
      setError('Your nickname could not be updated. Try again.');
      return;
    }
    const socketId = socket.id;
    const rename = Symbol();
    pendingRenameRef.current = rename;
    socket.request('room:rename', { displayName: clean }, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS, connectedOnly: true }, (error, response) => {
      if (pendingRenameRef.current !== rename || socket.id !== socketId) return;
      pendingRenameRef.current = null;
      if (error || !response?.ok) {
        setError(response?.error ?? 'Your nickname could not be updated. Try again.');
        return;
      }
      const confirmed = response.displayName ?? clean;
      if (listenerVisitRef.current) listenerVisitRef.current.displayName = confirmed;
      setDisplayName(confirmed);
      storeDisplayName(identityAddress, confirmed);
      setError(null);
    });
  }

  function requestRoomAudio() {
    if (modeRef.current !== 'listener' || !roomIdRef.current) return;
    if (productHostWebRtcUnavailable) {
      setSessionStatus('Browser required');
      setError('This Polkadot Mobile build does not expose Product WebRTC. Continue this room in the browser to hear live audio.');
      return;
    }
    const visit = listenerVisitRef.current;
    // A missed reply leaves membership uncertain. The host cannot safely
    // offer audio until signaling confirms this visit on this connection.
    if (visit?.rejoin === 'uncertain') {
      if (socketRef.current?.connected) rejoinRoom(roomIdRef.current);
      else connectSocket();
      return;
    }
    if (!visit?.acceptingOffers) return;
    listenerAudioRetryCountRef.current = 0;
    requestListenerAudioOffer('Connecting audio');
  }

  function releaseMembership() {
    // Discovery alone is not membership. Leaving during an unsent permission
    // request would also clear the still-playing solo track on the server.
    const creating = cancelPendingCreation();
    const joining = cancelPendingJoin();
    if (!creating && !joining && roomIdRef.current && socketRef.current?.connected) socketRef.current.emit('room:leave');
  }

  function leaveSession() {
    releaseMembership();
    clearRoomState('Ready', null);
    requestOpenRooms();
  }

  // Host heartbeat: proves liveness to the signaling server so the room is
  // not swept as a zombie. Only active while hosting an open room.
  useEffect(() => {
    if (mode !== 'host' || !roomId) return;

    const timer = setInterval(() => {
      socketRef.current?.emit('host:heartbeat');
    }, HOST_HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [mode, roomId]);

  useRoomRealtimeObservation({
    roomId,
    port: socketRef.current,
    isHosting: mode === 'host' && Boolean(hostRoomRef.current),
    online: socketStatus === 'online' && sessionAction === 'idle',
    listenerCount
  });

  async function copySessionLink() {
    const link = buildSessionLink(roomId, publicAppUrl || window.location.href);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setSessionStatus('Link copied');
    } catch {
      setSessionStatus('Copy unavailable');
    }
  }

  async function shareSessionLink() {
    const link = buildSessionLink(roomId, publicAppUrl || window.location.href);
    if (!link) return;
    if (typeof navigator.share !== 'function') {
      await copySessionLink();
      return;
    }

    try {
      const t = usePlayerCopy.forLanguage(currentLanguage());
      await navigator.share({
        title: t('Listen together on Dotify'),
        text: t('Join this listening room.'),
        url: link
      });
      setSessionStatus('Invite shared');
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name === 'AbortError') return;
      await copySessionLink();
    }
  }

  function setSoloListeningTrack(trackHash: string | null) {
    const normalized = typeof trackHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(trackHash) ? trackHash.toLowerCase() : null;
    soloTrackHashRef.current = normalized;

    if (normalized) {
      const socket = connectSocket();
      if (socket.connected) socket.emit('presence:solo', { trackHash: normalized });
      return;
    }

    if (socketRef.current?.connected) socketRef.current.emit('presence:solo', { trackHash: null });
  }

  // Social layer sends. The server validates, rate-limits, and echoes back to
  // the whole room (sender included), so local state only updates on receipt:
  // one render path, no optimistic divergence.
  function sendRoomText(
    event: 'room:chat' | 'room:request',
    text: string,
    maxLength: number,
    details: { replyTo?: string; mentions?: string[] } = {}
  ): Promise<{ ok: boolean; message?: string }> {
    const socket = socketRef.current;
    if (!roomIdRef.current || !socket?.connected) return Promise.resolve({ ok: false, message: 'Reconnecting. Your draft stays here.' });
    const trimmed = text.trim().slice(0, maxLength);
    if (!trimmed) return Promise.resolve({ ok: false, message: 'Write something first.' });
    // Connected sends must survive polling backpressure; volatile sends drop
    // when an HTTP write is in flight. Refuse disconnected sends at the port.
    // Never render optimistically or automatically retry uncertain delivery.
    // Older signaling servers can echo without acknowledging: retain the
    // draft on timeout and ask the sender to check before resending.
    return new Promise(resolve => {
      socket.request(event, { text: trimmed, ...details }, { timeoutMs: 5000, connectedOnly: true }, (error, result) => {
        resolve(
          error || !result
            ? { ok: false, message: 'Couldn’t confirm delivery. Check the room before resending.' }
            : { ok: result.ok === true, message: result.message }
        );
      });
    });
  }

  function sendChatMessage(text: string, details?: { replyTo?: string; mentions?: string[] }) {
    return sendRoomText('room:chat', text, CHAT_TEXT_MAX_LENGTH, details);
  }

  function sendRoomReaction(emoji: string) {
    if (!roomIdRef.current || !socketRef.current?.connected) return;
    // An intentional tap can wait behind a busy Product polling write. Keep
    // disconnected taps out of the reconnect buffer and render only the echo.
    socketRef.current.emit('room:reaction', { emoji });
  }

  function sendRoomRequest(text: string) {
    return sendRoomText('room:request', text, REQUEST_TEXT_MAX_LENGTH);
  }

  function removeRoomRequest(id: string) {
    if (!roomIdRef.current || !id) return;
    socketRef.current?.emit('room:request:remove', { id });
  }

  function clearRoomRequests() {
    if (!roomIdRef.current) return;
    socketRef.current?.emit('room:request:clear');
  }

  function updateRoomLineup(lineup: RoomLineupItem[]) {
    const visit = hostVisitRef.current;
    if (!visit || visit.id !== hostVisit || modeRef.current !== 'host') return;
    const next = lineup.slice(0, ROOM_LINEUP_CLIENT_LIMIT);
    visit.chosenLineup = next;
    setRoomLineup(next);
    currentHost()?.socket.emit('room:lineup', next);
  }

  function destroySession() {
    releaseMembership();
    listenerVisitRef.current = null;
    pendingRenameRef.current = null;
    hostRoomRef.current?.close();
    hostRoomRef.current = null;
    socketRef.current?.disconnect();
    closeAllPeers();
  }

  return {
    // State
    roomId,
    hostName,
    hostDiscovery: hostRoomRef.current?.nearby ?? null,
    listeners,
    listenerCount,
    liveGuest:
      mode === 'host' && roomId && socketStatus === 'online' && listenerCount === 1 && listeners.length === 1 && listeners[0].id === liveGuest?.peerId
        ? liveGuest
        : null,
    sessionStatus: entryFailure?.status ?? sessionStatus,
    setSessionStatus,
    sessionAction,
    mode,
    remoteReady,
    remoteStreamVersion,
    error: entryFailure?.message ?? error,
    dismissRoomFailure,
    setError,
    openRooms,
    soloListeningByTrackHash,
    socketStatus,
    joinCode,
    setJoinCode,
    displayName,
    setDisplayName,
    localStreamReady,
    setLocalStreamReady,
    isRefreshingRooms,
    roomPlaybackMode,
    productHostWebRtcUnavailable,
    chatMessages,
    roomActivity,
    roomArtist:
      socketStatus === 'online' &&
      roomId &&
      trackInfo?.runtimeAddress &&
      trackInfo.hash &&
      roomArtist?.runtime?.toLowerCase() === trackInfo.runtimeAddress.toLowerCase() &&
      roomArtist?.hash?.toLowerCase() === trackInfo.hash.toLowerCase()
        ? roomArtist
        : null,
    roomTyping,
    pinnedMessage,
    clearArtistPresence: () => {
      // The Product permission prompt can outlast the original wallet. An
      // unsent join must never carry that wallet's token into the next session.
      const pending = unsentArtistJoin.current;
      unsentArtistJoin.current = null;
      if (pending && pending === pendingJoinRef.current?.controller && !pending.signal.aborted) {
        failRoomJoin('Your account changed. Review your name and join again.');
      }
      if (listenerVisitRef.current) listenerVisitRef.current.token = '';
      socketRef.current?.emit('room:artist-clear');
    },
    reactionFeed,
    requestQueue,
    roomLineup,
    // Refs
    roomIdRef,
    hostIdRef,
    modeRef,
    listenersRef,
    socketRef,
    listenerPeerRef,
    hostPeersRef,
    localStreamRef,
    remoteAudioRef,
    lastPlayerStateEmitRef,
    // Functions
    connectSocket,
    getSocket,
    requestOpenRooms,
    beginRoomCreation,
    beginPlaybackSelection,
    cancelRoomCreation,
    createSession,
    joinRoom,
    joinSession,
    updateDisplayName,
    requestRoomAudio,
    openRoomInBrowser,
    leaveSession,
    createHostPeer,
    createOfferForListener,
    acceptOffer,
    acceptAnswer,
    addRemoteCandidate,
    captureAudioStream,
    ensureCapturableAudioSource,
    prepareLocalStream,
    emitPlayerState,
    copySessionLink,
    shareSessionLink,
    closeAllPeers,
    closeHostPeers,
    closeListenerPeer,
    changeMode,
    upsertListener,
    upsertListenerStatus,
    removeListener,
    socketEmit,
    setSoloListeningTrack,
    sendChatMessage,
    sendRoomReaction,
    sendRoomRequest,
    removeRoomRequest,
    clearRoomRequests,
    updateRoomLineup,
    destroySession,
    sessionLink: buildSessionLink(roomId, publicAppUrl || window.location.href)
  };
}
