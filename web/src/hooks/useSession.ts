import { currentLanguage } from '../i18n/language';
import { usePlayerCopy } from '../i18n/player';
import { normalizedAudioCapture } from '../features/player/audioNormalization';
import { directRoomIceServers } from '../features/rooms/roomIce';
import { useEffect, useRef, useState } from 'react';
import { isProductionReadinessPanelEnabled } from '../features/observability/productionReadiness';
import { HostedGuestObserver, type HostedGuest } from '../features/productHost/hostedGuest';
import type { RoomRealtimePort, RoomRequests, RoomTrackEmitter } from '../features/rooms/roomRealtimePort';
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
  summarizeRoomPeerStats,
  type RoomQualityMetric,
  type RoomQualityPhase,
  type RoomQualityRole
} from '../features/rooms/roomQualityTelemetry';
import { createRoomRealtime, describeSignalConnectError, publishPlayerState } from '../features/rooms/signalClient';
import { useRoomRealtimeObservation } from './useRoomRealtimeObservation';
import { diagnoseSignalFailure } from '../features/rooms/signalDiagnostics';
import { ensureProductHostRoomPermissions, isProductHostWebRtcUnavailable, openProductHostExternalUrl } from '../features/productHost/productHost';
import { isChosenDisplayName, sanitizeDisplayName, storeDisplayName } from '../features/identity/walletIdentity';
import { nextCaptureAttempt, shouldReuseCapture, type CaptureAttempt } from '../features/rooms/streamCapture';
import { RoomCreationController } from '../features/rooms/roomCreation';
import { queuePendingIce } from '../features/rooms/pendingIce';
import { registerHostAudioOutput, releaseHostAudioOutput, resumeHostAudioOutput, syncHostAudioOutput } from '../features/player/hostAudioOutput';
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
  profile?: { name: string; introduction: string };
  audioSourceHint?: string | null;
  onCreated?: (roomId: string) => void;
  creationSignal?: AbortSignal;
};

type WebRtcDiagnosticDetails = {
  errorCode?: number;
  peer?: RTCPeerConnection | null;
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
  navigateToView: (view: 'listen' | 'player' | 'rooms') => void;
  setAudioSource: (source: string | null) => void;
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
    setAudioSource
  } = deps;

  const productHostWebRtcUnavailable = isProductHostWebRtcUnavailable();

  const [roomId, setRoomId] = useState('');
  const [hostName, setHostName] = useState('');
  const [listeners, setListeners] = useState<ListenerRecord[]>([]);
  const [listenerCount, setListenerCount] = useState(0);
  const [sessionStatus, setSessionStatus] = useState('Ready');
  const [sessionAction, setSessionAction] = useState<SessionAction>('idle');
  const [mode, setMode] = useState<Mode>(() => (getInitialRoomCode() ? 'listener' : 'host'));
  const [remoteReady, setRemoteReady] = useState(false);
  const [remoteStreamVersion, setRemoteStreamVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [signalRooms, setSignalRooms] = useState<OpenRoom[]>([]);
  // Global Statement Store announcements cannot enforce a Nearby radius or
  // immediate opt-out. Discovery now belongs to the consented Nearby session.
  const openRooms = signalRooms;
  const [soloListeningByTrackHash, setSoloListeningByTrackHash] = useState<SoloListeningByTrackHash>({});
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('offline');
  const [joinCode, setJoinCode] = useState(() => getInitialRoomCode());
  const [displayName, setDisplayName] = useState('Listener');
  const [localStreamReady, setLocalStreamReady] = useState(false);
  const [liveGuest, setLiveGuest] = useState<HostedGuest | null>(null);
  const [guestObservation] = useState(() =>
    isProductionReadinessPanelEnabled({ VITE_DOTIFY_DEBUG_PANEL: import.meta.env.VITE_DOTIFY_DEBUG_PANEL }) ||
    import.meta.env.VITE_E2E_READINESS_PANEL === 'true'
      ? new HostedGuestObserver(setLiveGuest)
      : null
  );
  const pendingJoinRef = useRef<AbortController | null>(null);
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
  const listenerResumeTokenRef = useRef('');
  const [reactionFeed, setReactionFeed] = useState<RoomReactionEvent[]>([]);
  // Collaborative request queue: server-authoritative full-list broadcast,
  // so the client only ever mirrors what the room actually holds.
  const [requestQueue, setRequestQueue] = useState<RoomRequest[]>([]);
  const [roomLineup, setRoomLineup] = useState<RoomLineupItem[]>([]);

  const roomIdRef = useRef('');
  const hostIdRef = useRef('');
  const hostResumeTokenRef = useRef('');
  const modeRef = useRef<Mode>(mode);
  const listenersRef = useRef<ListenerRecord[]>([]);
  const socketRef = useRef<RoomRealtimePort | null>(null);
  const roomCreationRef = useRef(new RoomCreationController());
  const soloTrackHashRef = useRef<string | null>(null);
  const listenerPeerRef = useRef<RTCPeerConnection | null>(null);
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
  const roomPermissionRef = useRef<Promise<boolean> | null>(null);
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
  const captureReads = useRef(new WeakSet<HTMLAudioElement>());
  const captureStartedPausedRef = useRef(false);
  // Counts consecutive capture attempts that produced no live track for a
  // source, so a genuinely trackless asset (unsupported codec, silent file)
  // surfaces a failure instead of retrying forever on every play event.
  const captureAttemptRef = useRef<CaptureAttempt>({ source: null, count: 0 });
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastPlayerStateEmitRef = useRef(0);

  useEffect(() => {
    audioSourceRef.current = audioSource;
    trackInfoRef.current = trackInfo;
  }, [audioSource, trackInfo]);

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

  async function publishPeerRoomQuality(
    phase: RoomQualityPhase,
    role: RoomQualityRole,
    peer: RTCPeerConnection | null,
    details: Partial<Omit<RoomQualityMetric, 'phase' | 'role' | 'timestamp' | 'stats'>> = {}
  ) {
    let stats: RoomQualityMetric['stats'];
    try {
      stats = peer && peer.connectionState !== 'closed' ? summarizeRoomPeerStats(await peer.getStats(), role) : undefined;
    } catch {
      stats = undefined;
    }
    publishRoomQuality(phase, role, {
      connectionState: peer?.connectionState,
      iceConnectionState: peer?.iceConnectionState,
      stats,
      ...details
    });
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
      socket.request('room:turn-capability', {}, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS }, (error, response) => {
        resolve(!error && response?.ok ? response.capability : null);
      });
    });
  }

  async function resolveRoomIceServers(): Promise<RTCIceServer[]> {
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
    const turnServers = await getTurnIceServers({ roomCapability });
    const iceServers = [...directRoomIceServers(), ...turnServers];
    turnRelayAvailableRef.current = hasTurnIceServer(iceServers);
    publishRoomQuality('ice-servers-resolved', modeRef.current, {
      turnRelayAvailable: turnRelayAvailableRef.current,
      iceServerCount: iceServers.length
    });
    return iceServers;
  }

  function emitWebRtcDiagnostic(phase: string, error?: unknown, details: WebRtcDiagnosticDetails = {}) {
    const described = error === undefined ? { errorName: '', message: '' } : describeWebRtcError(error);
    const peer = details.peer;
    socketRef.current?.emit('webrtc:diagnostic', {
      phase,
      errorName: described.errorName,
      message: described.message,
      errorCode: details.errorCode,
      peerConnectionAvailable: typeof window.RTCPeerConnection === 'function',
      turnRelayAvailable: turnRelayAvailableRef.current,
      protocol: window.location.protocol,
      embedded: window.self !== window.top,
      connectionState: peer?.connectionState,
      iceConnectionState: peer?.iceConnectionState,
      iceGatheringState: peer?.iceGatheringState,
      signalingState: peer?.signalingState
    });
  }

  function createRoomPeerConnection(iceServers: RTCIceServer[]) {
    if (typeof window.RTCPeerConnection !== 'function') {
      throw new Error('This Polkadot Mobile build blocks Product WebRTC. Continue this room in the browser to hear live audio.');
    }
    return new window.RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
  }

  async function openRoomInBrowser() {
    if (!publicAppUrl) {
      setError('Dotify cannot open the browser because VITE_PUBLIC_APP_URL is not configured.');
      return;
    }

    const targetUrl = roomIdRef.current ? buildSessionLink(roomIdRef.current, publicAppUrl) : new URL(publicAppUrl).toString();
    try {
      const result = await openProductHostExternalUrl(targetUrl);
      if (!result.ok) {
        setError(result.reason);
      }
    } catch (navigationError) {
      setError(`The Polkadot host could not open the browser: ${describeWebRtcError(navigationError).message}`);
    }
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

  function clearHostConnectionTimers() {
    for (const timer of hostConnectionTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    hostConnectionTimersRef.current.clear();
  }

  function closeListenerPeer(options: { clearPendingCandidates?: boolean } = {}) {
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

  function closeHostPeers() {
    guestObservation?.reset();
    clearHostConnectionTimers();
    for (const peer of hostPeersRef.current.values()) {
      peer.close();
    }
    hostPeersRef.current.clear();
    hostPeerStartedAtRef.current.clear();
    pendingIceCandidatesRef.current.clear();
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
    closeHostPeers();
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
    hostPeerStartedAtRef.current.clear();
    listenerJoinStartedAtRef.current = null;
    listenerConnectionStartedAtRef.current = null;
    setLocalStreamReady(false);
  }

  function clearRoomState(status: string, errorMessage: string | null, options: { closePeers?: boolean } = {}) {
    pendingJoinRef.current?.abort();
    pendingJoinRef.current = null;
    if (roomCreationRef.current.cancel()) socketRef.current?.emit('room:leave');
    if (options.closePeers !== false) {
      closeAllPeers();
    }
    roomIdRef.current = '';
    hostIdRef.current = '';
    hostResumeTokenRef.current = '';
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
    listenerResumeTokenRef.current = '';
    setReactionFeed([]);
    setRequestQueue([]);
    setRoomLineup([]);
    setPlayerState(null);
    setRemoteReady(false);
    setRemoteStreamVersion(version => version + 1);
    setSessionAction('idle');
    setSessionStatus(status);
    setError(errorMessage);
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

      if (modeRef.current === 'host' && roomIdRef.current && hostResumeTokenRef.current) {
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
      setSessionAction('idle');
      setIsRefreshingRooms(false);
      setError('Room service unavailable.');
      console.error('Dotify signaling connection failed', {
        origin: window.location.origin,
        signalUrl,
        reason: describeSignalConnectError(connectError)
      });
      if (diagnosisStarted) return;
      diagnosisStarted = true;
      // Socket.IO cannot tell us why. Ask the server's public /health and
      // upgrade the message in place once it answers; the generic reason above
      // already stands if it does not.
      void diagnoseSignalFailure(signalUrl, window.location.origin).then(reason => {
        if (socketRef.current !== socket || socket.connected) return;
        setError(reason);
      });
    });
    socket.on('disconnect', () => {
      setRoomTyping([]);
      setSocketStatus('offline');
      setRoomArtist(null);
      if (modeRef.current === 'host' && roomIdRef.current) {
        setSessionStatus('Reconnecting room');
        setError('The room connection was interrupted. Reconnecting...');
        publishRoomQuality('host-reconnecting', 'host', { listenerCount: listenersRef.current.length, detail: 'signal-disconnect' });
        closeHostPeers();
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

    socket.on('listener:joined', (payload: { listenerId: string; displayName: string; listenerCount: number }) => {
      guestObservation?.pairing(payload.listenerId, payload.listenerCount);
      publishRoomQuality('listener-ready', 'host', {
        peerId: payload.listenerId,
        listenerCount: payload.listenerCount,
        detail: 'joined'
      });
      upsertListener({
        id: payload.listenerId,
        displayName: payload.displayName,
        status: localStreamRef.current ? 'connecting' : 'waiting'
      });
      setListenerCount(payload.listenerCount);
      setSessionStatus(localStreamRef.current ? 'Pairing listener' : 'Room open');
      void pairListenerOrPrepareStream(payload.listenerId);
    });
    socket.on('listener:ready', (payload: { listenerId: string; displayName: string; listenerCount: number }) => {
      guestObservation?.pairing(payload.listenerId, payload.listenerCount);
      publishRoomQuality('listener-ready', 'host', {
        peerId: payload.listenerId,
        listenerCount: payload.listenerCount
      });
      upsertListener({
        id: payload.listenerId,
        displayName: payload.displayName,
        status: localStreamRef.current ? 'connecting' : 'waiting'
      });
      setListenerCount(payload.listenerCount);
      setSessionStatus(localStreamRef.current ? 'Pairing listener' : 'Room open');
      void pairListenerOrPrepareStream(payload.listenerId);
    });
    socket.on('listener:left', (payload: { listenerId: string; listenerCount: number }) => {
      clearHostConnectionTimer(payload.listenerId);
      hostPeersRef.current.get(payload.listenerId)?.close();
      hostPeersRef.current.delete(payload.listenerId);
      pendingIceCandidatesRef.current.delete(payload.listenerId);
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
      if (modeRef.current === 'host') guestObservation?.roster(roster, payload.listenerCount, hostPeersRef.current);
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
    socket.on('room:track', (track: TrackInfo | null) => setTrackInfo(track));
    socket.on('room:lineup', (lineup: RoomLineupItem[]) => {
      setRoomLineup(Array.isArray(lineup) ? lineup.slice(0, ROOM_LINEUP_CLIENT_LIMIT) : []);
    });
    socket.on('player:state', (state: PlayerState | null) => setPlayerState(state));
    socket.on('room:playback-mode', (payload: { playbackMode?: 'full' | 'preview' }) => {
      const playbackMode = payload?.playbackMode === 'preview' ? 'preview' : 'full';
      setRoomPlaybackMode(playbackMode);
      if (modeRef.current === 'listener') {
        setSessionStatus(playbackMode === 'preview' ? 'Host preview mode' : 'Live');
      }
    });
    socket.on('room:closed', (payload: { reason?: string }) => {
      // The room is gone (host left, expired, or timed out): forget it so the
      // reconnect logic does not try to rejoin a dead room.
      publishRoomQuality('room-closed', modeRef.current, { detail: payload.reason ?? 'Room closed' });
      clearRoomState(payload.reason ?? 'Room closed', payload.reason ?? 'Room closed');
    });
    socket.on('room:host-connection', (payload: { status?: string }) => {
      if (modeRef.current !== 'listener' || !roomIdRef.current) return;
      if (payload?.status === 'reconnecting') {
        setRoomArtist(null);
        closeListenerPeer({ clearPendingCandidates: false });
        setSessionStatus('Host reconnecting');
        setError('The host connection was interrupted. The room is being restored.');
        publishRoomQuality('host-reconnecting', 'listener');
        return;
      }
      if (payload?.status === 'online') {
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

  function failRoomPermission(message: string) {
    // A denied media/remote capability does not make an already-connected
    // public signaling transport unhealthy. Keep transport status owned by
    // Socket.IO so discovery and retry can continue truthfully.
    setSessionAction('idle');
    setIsRefreshingRooms(false);
    setSessionStatus('Error');
    setError(message);
  }

  async function ensureRoomTransportReady() {
    if (!roomPermissionRef.current) {
      roomPermissionRef.current = ensureProductHostRoomPermissions(signalUrl, undefined, {
        remoteUrls: [dotifyApiUrl, import.meta.env.VITE_DOTIFY_MEDIA_EDGE_URL].filter((url): url is string => Boolean(url))
      })
        .then(result => {
          if (result.ok) return true;
          roomPermissionRef.current = null;
          failRoomPermission(result.reason);
          return false;
        })
        .catch(error => {
          roomPermissionRef.current = null;
          const detail = error instanceof Error ? error.message : String(error);
          failRoomPermission(`Room service unavailable. The Polkadot host could not prepare room permissions: ${detail}`);
          return false;
        });
    }

    return roomPermissionRef.current;
  }

  async function connectRoomSocket(signal?: AbortSignal) {
    if (signal?.aborted || !(await ensureRoomTransportReady()) || signal?.aborted) return null;
    return connectSocket();
  }

  async function emitAckWhenConnected<K extends keyof RoomRequests>(
    event: K,
    payload: RoomRequests[K]['input'],
    onAck: (response: RoomRequests[K]['output']) => void,
    onFailure: () => void,
    signal?: AbortSignal,
    onSend?: () => void
  ) {
    const socket = await connectRoomSocket(signal);
    if (!socket || signal?.aborted) return;
    const activeSocket = socket;
    let settled = false;
    let timeoutId = 0;

    function cleanup() {
      activeSocket.off('connect', send);
      activeSocket.off('connect_error', fail);
      if (timeoutId) window.clearTimeout(timeoutId);
      signal?.removeEventListener('abort', cancel);
    }

    function cancel() {
      settled = true;
      cleanup();
    }

    function fail() {
      if (settled) return;
      settled = true;
      cleanup();
      if (!signal?.aborted) onFailure();
    }

    function send() {
      if (settled || signal?.aborted) return;
      settled = true;
      cleanup();
      onSend?.();
      activeSocket.request(event, payload, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS }, (error, response) => {
        if (signal?.aborted) return;
        if (error || response === undefined) onFailure();
        else onAck(response);
      });
    }

    signal?.addEventListener('abort', cancel, { once: true });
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
    const destination = context.createMediaStreamDestination();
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
    if (!audio || !source) return false;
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
    const destination = context.createMediaStreamDestination();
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

  async function ensureCapturableAudioSource(audio: HTMLAudioElement, source: string) {
    if (!shouldMaterializeRemoteSource(source)) {
      return source;
    }

    // loadedmetadata, play and playing can all arrive before the first
    // download finishes. Only the first call may replace this element.
    // A replay of the same URL on a new element owns a separate attempt.
    if (captureReads.current.has(audio)) return null;
    captureReads.current.add(audio);
    const cachedSource = resolvedAudioSourcesRef.current?.get(source);
    if (cachedSource) {
      return cachedSource;
    }

    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`Unable to load audio source (${response.status})`);
    }

    const blob = await response.blob();
    if (!ownsCaptureSource(audio, source)) {
      captureReads.current.delete(audio);
      return null;
    }
    const objectUrl = URL.createObjectURL(blob);
    objectUrlsRef.current?.add(objectUrl);
    resolvedAudioSourcesRef.current?.set(source, objectUrl);
    return objectUrl;
  }

  const socketEmit: RoomTrackEmitter = (event, ...args) => {
    // Solo and host share local audio setup. Only an active hosted Room may
    // publish credits and playback changes to the signaling service.
    const socket = socketRef.current;
    if (modeRef.current === 'host' && roomIdRef.current && socket?.connected) socket.emit(event, ...args);
  };

  async function prepareLocalStream(currentAudioSource: string | null, currentTrackInfo: TrackInfo | null) {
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

    try {
      const capturableSource = await ensureCapturableAudioSource(audio, currentAudioSource);
      // A slow fetch must never publish a source superseded by another Next.
      if (!capturableSource) return;
      if (!ownsCaptureSource(audio, currentAudioSource)) {
        captureReads.current.delete(audio);
        return;
      }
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
      setSessionStatus(roomIdRef.current ? 'Live' : 'Audio ready');
      socketEmit('room:track', track);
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
      captureReads.current.delete(audio);
      if (!ownsCaptureSource(audio, currentAudioSource)) return;
      setError(streamError instanceof Error ? streamError.message : 'Audio capture unavailable in this browser');
      setSessionStatus('Capture unavailable');
    }
  }

  async function publishLocalStreamToListeners(stream: MediaStream) {
    const audioTrack = stream.getAudioTracks().find(track => track.readyState === 'live');
    if (!audioTrack) return;

    await Promise.all(
      listenersRef.current.map(async listener => {
        const peer = hostPeersRef.current.get(listener.id);
        const sender = peer?.getSenders().find(candidate => candidate.track?.kind === 'audio');
        if (peer && sender && peer.connectionState !== 'closed') {
          try {
            if (sender.track !== audioTrack) {
              await sender.replaceTrack(audioTrack);
              if (isRoomJoinE2e) recordRoomJoinE2eReplaceTrack();
            }
            upsertListenerStatus(listener.id, getPeerStatus(peer.connectionState));
            return;
          } catch (replaceError) {
            console.warn('replaceTrack failed; renegotiating listener stream', replaceError);
          }
        }

        await createOfferForListener(listener.id);
      })
    );

    if (roomIdRef.current && listenersRef.current.length > 0) {
      socketRef.current?.emit('room:stream-ready');
      if (isRoomJoinE2e) recordRoomJoinE2eStreamReadySignal();
      publishRoomQuality('stream-ready', 'host', {
        listenerCount: listenersRef.current.length
      });
    }
  }

  async function pairListenerOrPrepareStream(listenerId: string) {
    if (localStreamRef.current && hasReusableLocalCapture()) {
      setLocalStreamReady(true);
      await createOfferForListener(listenerId, { allowPlaceholder: Boolean(audioSourceRef.current) });
      return;
    }

    if (!audioSourceRef.current) return;
    setSessionStatus('Preparing audio');
    await prepareLocalStream(audioSourceRef.current, trackInfoRef.current);
    const existingPeer = hostPeersRef.current.get(listenerId);
    if (!existingPeer || existingPeer.connectionState === 'closed') {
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
    if (roomIdRef.current) publishPlayerState(socketRef.current, state, force);
  }

  function startHostConnectionTimeout(listenerId: string, peer: RTCPeerConnection) {
    clearHostConnectionTimer(listenerId);
    const timer = window.setTimeout(() => {
      hostConnectionTimersRef.current.delete(listenerId);
      if (hostPeersRef.current.get(listenerId) !== peer || peer.connectionState === 'connected' || peer.connectionState === 'closed') return;
      upsertListenerStatus(listenerId, 'disconnected');
      setSessionStatus('Listener audio blocked');
      setError(webRtcConnectionFailureMessage(turnRelayAvailableRef.current));
      publishRoomQuality('connection-timeout', 'host', {
        peerId: listenerId,
        elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
        listenerCount: listenersRef.current.length
      });
      emitWebRtcDiagnostic('host:connection-timeout', undefined, { peer });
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
      emitWebRtcDiagnostic(listenerOfferReceivedRef.current ? 'listener:connection-timeout' : 'listener:offer-timeout', undefined, { peer });
    }, WEBRTC_CONNECTION_TIMEOUT_MS);
  }

  function createHostPeer(listenerId: string, iceServers: RTCIceServer[], stream: MediaStream | null = localStreamRef.current) {
    clearHostConnectionTimer(listenerId);
    hostPeersRef.current.get(listenerId)?.close();
    pendingIceCandidatesRef.current.delete(listenerId);
    hostPeerStartedAtRef.current.set(listenerId, monotonicNow());
    const peer = createRoomPeerConnection(iceServers);

    if (stream) {
      for (const track of stream.getAudioTracks()) {
        peer.addTrack(track, stream);
      }
    }

    let emittedIceCandidate = false;
    peer.onicecandidate = event => {
      if (event.candidate) {
        emittedIceCandidate = true;
        socketRef.current?.emit('webrtc:ice-candidate', {
          targetId: listenerId,
          candidate: event.candidate.toJSON()
        });
        return;
      }
      if (!emittedIceCandidate && !hasIceCandidate(peer.localDescription) && peer.connectionState !== 'closed') {
        setSessionStatus('WebRTC permission blocked');
        setError('The Product host did not expose a WebRTC network route. Confirm that WebRTC permission is allowed for Dotify.');
      }
    };
    peer.onicecandidateerror = event => {
      emitWebRtcDiagnostic('host:ice-candidate-error', new Error(event.errorText || 'ICE candidate gathering failed'), {
        errorCode: event.errorCode,
        peer
      });
    };
    peer.onconnectionstatechange = () => {
      const status = getPeerStatus(peer.connectionState);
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
      } else if (peer.connectionState === 'failed') {
        void publishPeerRoomQuality('peer-failed', 'host', peer, {
          peerId: listenerId,
          elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
          listenerCount: listenersRef.current.length
        });
      } else if (peer.connectionState === 'disconnected') {
        void publishPeerRoomQuality('peer-disconnected', 'host', peer, {
          peerId: listenerId,
          elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
          listenerCount: listenersRef.current.length
        });
      }
    };

    hostPeersRef.current.set(listenerId, peer);
    guestObservation?.listen(listenerId, peer);
    return peer;
  }

  async function createOfferForListener(listenerId: string, options: { allowPlaceholder?: boolean } = {}) {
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

      const iceServers = await resolveRoomIceServers();
      const peer = createHostPeer(listenerId, iceServers, stream);
      upsertListenerStatus(listenerId, 'connecting');

      if (isRoomJoinE2e) recordRoomJoinE2eOffer();
      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      if (!hasAudioMediaSection(peer.localDescription)) {
        throw new Error('The host WebRTC offer contains no audio track. Retry playback before opening the room.');
      }
      const outboundOffer = roomJoinE2eOfferSnapshot(peer.localDescription?.toJSON() ?? offer);
      const offerDelayMs = roomJoinE2eOfferDelayMs();
      if (offerDelayMs > 0) {
        await new Promise(resolve => window.setTimeout(resolve, offerDelayMs));
      }
      socketRef.current?.emit('webrtc:offer', {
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
      upsertListenerStatus(listenerId, 'disconnected');
      setError(offerError instanceof Error ? offerError.message : 'Unable to create WebRTC offer');
      publishRoomQuality('peer-failed', 'host', {
        peerId: listenerId,
        elapsedMs: elapsedSince(hostPeerStartedAtRef.current.get(listenerId) ?? null),
        detail: 'create-offer-failed'
      });
      emitWebRtcDiagnostic('host:create-offer-failed', offerError);
    }
  }

  async function acceptOffer(from: string, offer: RTCSessionDescriptionInit) {
    if (!hasAudioMediaSection(offer)) {
      setSessionStatus('Host audio unavailable');
      setError('The host sent a room offer without an audio track. Ask the host to restart playback and retry the room.');
      return;
    }

    let phase = 'prepare-answer';
    let peer: RTCPeerConnection | null = null;
    try {
      // ICE candidates can arrive before the offer on Product Mobile's Fetch
      // polling transport. Keep that queue while replacing the previous peer;
      // acceptOffer flushes it immediately after setting the remote description.
      closeListenerPeer({ clearPendingCandidates: false });
      listenerOfferReceivedRef.current = true;
      setSessionStatus('Negotiating live audio');
      publishRoomQuality('offer-received', 'listener', {
        peerId: from,
        elapsedMs: elapsedSince(listenerJoinStartedAtRef.current)
      });

      phase = 'resolve-ice';
      const iceServers = await resolveRoomIceServers();
      phase = 'create-peer';
      peer = createRoomPeerConnection(iceServers);
      listenerPeerRef.current = peer;

      peer.ontrack = event => {
        if (!peer || listenerPeerRef.current !== peer) return;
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
        if (event.candidate) {
          socketRef.current?.emit('webrtc:ice-candidate', {
            targetId: from,
            candidate: event.candidate.toJSON()
          });
        }
      };
      peer.onicecandidateerror = event => {
        emitWebRtcDiagnostic('listener:ice-candidate-error', new Error(event.errorText || 'ICE candidate gathering failed'), {
          errorCode: event.errorCode,
          peer
        });
      };
      const onConnectionChange = () => {
        if (!peer || listenerPeerRef.current !== peer) return;
        const state = listenerPeerState(peer);
        if (state === 'connected') {
          cueRemotePlayback();
          setError(null);
          socketRef.current?.emit('peer:connected', { targetId: from });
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
          emitWebRtcDiagnostic('listener:connection-failed', undefined, { peer });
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
      phase = 'flush-remote-candidates';
      await flushRemoteCandidates(from, peer);
      phase = 'create-answer';
      const answer = await peer.createAnswer();
      phase = 'set-local-description';
      await peer.setLocalDescription(answer);
      phase = 'send-answer';
      socketRef.current?.emit('webrtc:answer', {
        targetId: from,
        answer: peer.localDescription
      });
      publishRoomQuality('answer-sent', 'listener', {
        peerId: from,
        elapsedMs: elapsedSince(listenerConnectionStartedAtRef.current)
      });
      startListenerConnectionTimeout();
    } catch (answerError) {
      clearListenerConnectionTimer();
      emitWebRtcDiagnostic(`listener:${phase}-failed`, answerError, { peer });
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
    if (!peer) return;

    try {
      await peer.setRemoteDescription(answer);
      await flushRemoteCandidates(from, peer);
    } catch (answerError) {
      upsertListenerStatus(from, 'disconnected');
      setError(answerError instanceof Error ? answerError.message : 'Invalid WebRTC answer');
    }
  }

  function queueRemoteCandidate(from: string, candidate: RTCIceCandidateInit) {
    queuePendingIce(pendingIceCandidatesRef.current, from, candidate);
  }

  async function flushRemoteCandidates(from: string, peer: RTCPeerConnection) {
    const pending = pendingIceCandidatesRef.current.get(from);
    if (!pending?.length) return;

    pendingIceCandidatesRef.current.delete(from);
    for (const candidate of pending) {
      try {
        await peer.addIceCandidate(candidate);
      } catch (candidateError) {
        console.warn('ICE candidate rejected', candidateError);
      }
    }
  }

  async function addRemoteCandidate(from: string, candidate: RTCIceCandidateInit) {
    if (!candidate) return;
    const peer = modeRef.current === 'host' ? hostPeersRef.current.get(from) : listenerPeerRef.current;
    if (!peer || !peer.remoteDescription) {
      queueRemoteCandidate(from, candidate);
      return;
    }

    try {
      await peer.addIceCandidate(candidate);
    } catch (candidateError) {
      console.warn('ICE candidate rejected', candidateError);
    }
  }

  function cancelRoomCreation() {
    if (roomCreationRef.current.cancel()) {
      // Sent create → leave → replacement create use the same ordered socket.
      // Never send a leave from a stale ACK: it could close the newer room.
      socketRef.current?.emit('room:leave');
      clearRoomState('Ready', null);
    } else {
      setSessionAction(previous => (previous === 'creating' ? 'idle' : previous));
    }
  }

  function beginRoomCreation() {
    pendingJoinRef.current?.abort();
    pendingJoinRef.current = null;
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
    const chosenDisplayName = sanitizeDisplayName(displayName);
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

    emitAckWhenConnected(
      'room:create',
      { displayName: chosenDisplayName, track: currentTrackInfo, playbackMode, ...(options.profile ? { profile: options.profile } : {}) },
      (response: CreateRoomResponse) => {
        if (!roomCreationRef.current.finish(creationSignal)) return;
        setSessionAction('idle');
        if (!response.ok) {
          setError(response.error);
          setSessionStatus('Error');
          return;
        }

        roomIdRef.current = response.roomId;
        hostResumeTokenRef.current = response.hostResumeToken;
        publishRoomQuality('room-created', 'host', {
          roomId: response.roomId,
          elapsedMs: elapsedSince(hostRoomStartedAtRef.current),
          listenerCount: 0
        });
        setRoomId(response.roomId);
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
        const retainedCaptureReady = hasReusableLocalCapture();
        setLocalStreamReady(retainedCaptureReady);
        setSessionStatus(retainedCaptureReady ? 'Live' : 'Room open');
        requestOpenRooms();
      },
      () => {
        if (!roomCreationRef.current.isCurrent(creationSignal)) return;
        clearRoomState('Error', 'Room service unavailable.', { closePeers: false });
      },
      creationSignal,
      () => roomCreationRef.current.markSent(creationSignal)
    );
  }

  function joinRoom(roomCode: string, options: { displayName?: string; announceArtist?: boolean; artistToken?: string } = {}) {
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
    pendingJoinRef.current?.abort();
    const joinController = new AbortController();
    pendingJoinRef.current = joinController;
    unsentArtistJoin.current = options.announceArtist ? joinController : null;
    const joinDisplayName = options.displayName ?? displayName;

    // Persist the chosen name on a real join (not on every keystroke). No-ops
    // for the untouched default, so link/QR guests joining as "Listener" are
    // not recorded. A silent reconnect goes through rejoinRoom, not here.
    storeDisplayName(identityAddress, joinDisplayName);
    changeMode('listener');
    setSessionAction('joining');
    navigateToView('player');
    setError(null);
    setSessionStatus('Joining room');
    closeHostPeers();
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
        setSessionAction('idle');
        if (!response.ok) {
          setError(response.error);
          setSessionStatus('Error');
          return;
        }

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
        listenerResumeTokenRef.current = response.listenerResumeToken ?? '';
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
      () => {
        clearRoomState('Error', 'Room service unavailable.', { closePeers: false });
      },
      joinController.signal,
      () => {
        unsentArtistJoin.current = null;
      }
    );
  }

  // Silent re-join after a socket reconnect: same room, fresh socket id.
  // The host receives listener:joined and re-offers WebRTC.
  function rejoinRoom(targetRoomId: string) {
    const socket = socketRef.current;
    if (!socket) return;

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
      { roomId: targetRoomId, displayName, listenerResumeToken: listenerResumeTokenRef.current },
      { timeoutMs: SIGNAL_ACK_TIMEOUT_MS },
      (error, response) => {
        if (error || !response) {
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
        listenerResumeTokenRef.current = response.listenerResumeToken ?? '';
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
    const socket = socketRef.current;
    const targetRoomId = roomIdRef.current;
    const hostResumeToken = hostResumeTokenRef.current;
    if (!socket?.connected || !targetRoomId || !hostResumeToken) return;

    socket.request('room:resume', { roomId: targetRoomId, hostResumeToken }, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS }, (error, response) => {
      if (error || !response) {
        setSessionStatus('Reconnecting room');
        setError('The room connection is still recovering.');
        return;
      }
      if (!response.ok) {
        clearRoomState('Room closed', response.error);
        return;
      }

      roomIdRef.current = response.roomId;
      setRoomId(response.roomId);
      emitPlayerState(true);
      setHostName(response.hostName);
      applyListenerRoster(response.listeners);
      setChatMessages(response.chatHistory ?? []);
      setRoomActivity(response.activity ?? []);
      setPinnedMessage(response.pinnedMessage ?? null);
      setRoomLineup(response.lineup ?? []);
      setSessionStatus(localStreamRef.current ? 'Live' : 'Room open');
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
    const clean = sanitizeDisplayName(nextDisplayName);
    setDisplayName(clean);
    if (!isChosenDisplayName(clean)) {
      setError('Enter your name or nickname first.');
      return;
    }

    storeDisplayName(identityAddress, clean);
    if (!roomIdRef.current) return;

    const socket = connectSocket();
    socket.request('room:rename', { displayName: clean }, { timeoutMs: SIGNAL_ACK_TIMEOUT_MS }, (error, response) => {
      if (error || !response?.ok) {
        setError(response?.error ?? 'Your nickname could not be updated. Try again.');
        return;
      }
      setDisplayName(response.displayName ?? clean);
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
    listenerAudioRetryCountRef.current = 0;
    requestListenerAudioOffer('Connecting audio');
  }

  function leaveSession() {
    roomCreationRef.current.cancel();
    socketRef.current?.emit('room:leave');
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
    isHosting: mode === 'host' && Boolean(hostResumeTokenRef.current),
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
    if (modeRef.current !== 'host' || !roomIdRef.current) return;
    const next = lineup.slice(0, ROOM_LINEUP_CLIENT_LIMIT);
    setRoomLineup(next);
    socketRef.current?.emit('room:lineup', next);
  }

  function destroySession() {
    pendingJoinRef.current?.abort();
    pendingJoinRef.current = null;
    roomCreationRef.current.cancel();
    socketRef.current?.emit('room:leave');
    socketRef.current?.disconnect();
    closeAllPeers();
  }

  return {
    // State
    roomId,
    hostName,
    listeners,
    listenerCount,
    liveGuest:
      mode === 'host' && roomId && socketStatus === 'online' && listenerCount === 1 && listeners.length === 1 && listeners[0].id === liveGuest?.peerId
        ? liveGuest
        : null,
    sessionStatus,
    setSessionStatus,
    sessionAction,
    mode,
    remoteReady,
    remoteStreamVersion,
    error,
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
      if (pending && pending === pendingJoinRef.current && !pending.signal.aborted) {
        pending.abort();
        pendingJoinRef.current = null;
        setSessionAction('idle');
        setSessionStatus('Error');
        setError('Your account changed. Review your name and join again.');
      }
      listenerResumeTokenRef.current = '';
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
