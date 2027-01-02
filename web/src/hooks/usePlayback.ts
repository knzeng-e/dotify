import { useNextTrackPreparation } from '../features/player/useNextTrackPreparation';
import { playbackContinuity } from '../features/player/playbackContinuity';
// ── Persistent playback layer ───────────────────────────────────────────────
// Single owner of the media elements and transport state for the whole app.
//
// The two <audio> elements (host local source + room-listener remote stream)
// live in <PersistentAudio> at the App root, so sound keeps playing while the
// listener moves between tabs. The host node is renewed only when a resolved
// source generation changes, isolating obsolete native media events. PlayerView
// and PlayerDock both drive the same state through this hook; neither owns media.
//
// Host audio also feeds the WebRTC capture (useSession.prepareLocalStream reads
// localAudioRef.current), and the room listener's stream lands on
// remoteAudioRef.current.srcObject - both refs are stable here.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { rememberRecentPlay } from '../features/catalog/discoveryShelves';
import { isRoomJoinE2eContext, roomJoinE2eAutoplayEnabled } from '../e2e/roomJoinMock';
import { publishHostAudioStartupMetric, type HostAudioTerminalReason } from '../features/catalog/audioStartupTelemetry';
import type { CatalogTrack, Mode, PlayerState, RoomLineupItem } from '../shared/types';
import { useRoomClock } from '../features/player/useRoomClock';
import { pauseHostAudio, resumeHostAudioOutput } from '../features/player/hostAudioOutput';
import { listenerPlaybackStatusForHostState, type AudioStatus } from '../features/player/playbackStatus';
import { restoreAudioContinuation, type AudioContinuation } from '../features/player/audioContinuation';
import { planTrackNeighbors } from '../features/player/trackNavigation';
import { playbackPrefetchAllowed, usePlaybackPrefetch } from '../features/player/usePlaybackPrefetch';
import { prefetchStreamingAudio } from '../features/catalog/streamingPrefetch';
import { lineupItemFromTrack, playableLineupTracks, previousTrackDecision, recordPlaybackHistory, ROOM_LINEUP_LIMIT } from '../features/player/playbackQueue';

export type PlaybackControls = ReturnType<typeof usePlayback>;

type UsePlaybackDeps = {
  mode: Mode;
  roomId: string;
  localAudioRef: RefObject<HTMLAudioElement | null>;
  remoteAudioRef: RefObject<HTMLAudioElement | null>;
  audioSource: string | null;
  audioSourceGeneration: number;
  audioContinuation?: AudioContinuation | null;
  audioRecovery?: 'recovering' | 'failed' | null;
  audioStartupAttemptId: string | null;
  trackSelectionPending: boolean;
  audioSourcePending: boolean;
  onHostMediaSettled: (source: string | null, terminal?: boolean, attemptId?: string | null) => void;
  remoteReady: boolean;
  remoteStreamVersion: number;
  localStreamReady: boolean;
  playerState: PlayerState | null;
  catalogTracks: CatalogTrack[];
  selectedTrackId: string;
  lineup: RoomLineupItem[];
  onLineupChange: (lineup: RoomLineupItem[]) => void;
  onPrepareNext?: (track: CatalogTrack, signal: AbortSignal) => Promise<void>;
  onPrepareKeys?: (tracks: CatalogTrack[], signal: AbortSignal) => Promise<void>;
  onOpenTrack: (track: CatalogTrack) => void;
  onEmitPlayerState: (force: boolean) => void;
};

type HostAudioStartup = {
  attemptId: string;
  source: string;
  startedAt: number;
  metadataReported: boolean;
  mediaPlayingReported: boolean;
  errorReported: boolean;
  gestureStarted?: boolean;
};

function startupOwnsAudio(startup: HostAudioStartup, audio: HTMLAudioElement): boolean {
  const currentSource = audio.currentSrc || audio.src;
  if (!currentSource) return false;
  try {
    return new URL(startup.source, document.baseURI).href === currentSource;
  } catch {
    return startup.source === currentSource;
  }
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function usePlayback(deps: UsePlaybackDeps) {
  const {
    mode,
    roomId,
    localAudioRef,
    remoteAudioRef,
    audioSource,
    audioSourceGeneration,
    audioContinuation,
    audioRecovery,
    audioStartupAttemptId,
    trackSelectionPending,
    audioSourcePending,
    onHostMediaSettled,
    remoteReady,
    remoteStreamVersion,
    localStreamReady,
    playerState,
    catalogTracks,
    selectedTrackId,
    lineup: roomLineup,
    onLineupChange,
    onOpenTrack,
    onEmitPlayerState
  } = deps;

  const [localTransport, setTransport] = useState<PlayerState>(() => ({ playing: false, duration: 0, currentTime: 0, updatedAt: Date.now() }));
  const [status, setStatus] = useState<AudioStatus>('idle');
  const [muted, setMutedState] = useState(false);
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [shuffleEnabled, setShuffleEnabled] = useState(false);
  const [recentTrackIds, setRecentTrackIds] = useState<string[]>([]);
  const clearRecentPlays = useCallback(() => setRecentTrackIds([]), []);
  const [remotePausedByUser, setRemotePausedByUser] = useState(false);
  const [soloLineup, setSoloLineup] = useState<RoomLineupItem[]>([]);
  const [lastStep, setLastStep] = useState<{ from: string; to: string; direction: 'previous' | 'next'; restart?: boolean }>();
  const lineup = roomId ? roomLineup : soloLineup;

  const roomClock = useRoomClock(playerState, mode === 'listener' && remoteReady);
  const transport =
    mode === 'listener'
      ? { ...roomClock.state, playing: roomClock.state.playing && remoteReady && !remotePausedByUser }
      : trackSelectionPending
        ? { playing: !audioSourcePending && localTransport.playing, currentTime: 0, duration: 0, updatedAt: localTransport.updatedAt }
        : localTransport;
  const remoteMuted = muted || mode !== 'listener' || !remoteReady || !playerState?.playing || remotePausedByUser || roomClock.stale;
  const visibleStatus =
    mode !== 'listener'
      ? audioRecovery === 'failed'
        ? 'no-audio'
        : audioRecovery === 'recovering'
          ? 'recovering'
          : trackSelectionPending
            ? 'preparing'
            : status
      : roomClock.stale && remoteReady
        ? 'syncing'
        : listenerPlaybackStatusForHostState(status, remoteReady, playerState?.playing ?? false, remotePausedByUser);

  // An explicit Play arms autoplay; a paused Next/Previous keeps that intent
  // paused even if the source is replaced by capture or streaming recovery later.
  const autoplayIntentRef = useRef(false);
  const userPausedRef = useRef(false);
  const hostStartupRef = useRef<HostAudioStartup | null>(null);
  const audioStartupAttemptIdRef = useRef(audioStartupAttemptId);
  useLayoutEffect(() => {
    audioStartupAttemptIdRef.current = audioStartupAttemptId;
  }, [audioStartupAttemptId]);

  // Latest-ref for onOpenTrack: the parent passes a fresh closure every render,
  // so reading it through a ref keeps skip/handleEnded callbacks stable.
  const onOpenTrackRef = useRef(onOpenTrack);
  const onLineupChangeRef = useRef(onLineupChange);
  useEffect(() => {
    onOpenTrackRef.current = onOpenTrack;
  }, [onOpenTrack]);
  useEffect(() => {
    onLineupChangeRef.current = onLineupChange;
  }, [onLineupChange]);

  const playbackHistoryRef = useRef<string[]>([]);
  const selectedTrackIdRef = useRef(selectedTrackId);
  useLayoutEffect(() => {
    selectedTrackIdRef.current = selectedTrackId;
  }, [selectedTrackId]);
  const commitPlaybackHistory = useCallback((next: string[]) => {
    playbackHistoryRef.current = next;
  }, []);

  const getControllingAudio = useCallback(() => (mode === 'host' ? localAudioRef.current : remoteAudioRef.current), [mode, localAudioRef, remoteAudioRef]);

  const canUseTransport = !audioSourcePending && (transport.playing || (mode === 'host' ? Boolean(audioSource) : remoteReady));
  const canSeek = mode === 'host' && canUseTransport && !trackSelectionPending && localTransport.duration > 0;
  const canRepeat = mode === 'host';
  // A newer selection aborts the older one in useCatalog. Loading must not trap
  // someone on a slow track or prevent changing direction.
  const queuedTracks = useMemo(() => playableLineupTracks(lineup, catalogTracks), [lineup, catalogTracks]);
  const lineupRef = useRef(lineup);
  const queuedTracksRef = useRef(queuedTracks);
  useEffect(() => {
    lineupRef.current = lineup;
    queuedTracksRef.current = queuedTracks;
  }, [lineup, queuedTracks]);
  const canSkip = mode === 'host' && (catalogTracks.length > 1 || queuedTracks.length > 0);
  const canShuffle = mode === 'host' && catalogTracks.length > 1;

  const neighbors = useMemo(
    () =>
      planTrackNeighbors(
        catalogTracks.map(track => track.id),
        selectedTrackId,
        shuffleEnabled
      ),
    [catalogTracks, selectedTrackId, shuffleEnabled]
  );
  const neighborsRef = useRef(neighbors);
  useLayoutEffect(() => {
    neighborsRef.current = neighbors;
  }, [neighbors]);
  usePlaybackPrefetch(
    localAudioRef,
    mode === 'host' && !trackSelectionPending && Boolean(audioSource),
    audioSourceGeneration,
    queuedTracks[0]?.audioRef ?? catalogTracks.find(track => track.id === neighbors.nextId)?.audioRef,
    catalogTracks.find(track => track.id === neighbors.previousId)?.audioRef,
    async signal => {
      const next = catalogTracks.find(track => track.id === neighbors.nextId);
      const previous = catalogTracks.find(track => track.id === neighbors.previousId);
      await deps.onPrepareKeys?.([...queuedTracks, ...(next ? [next] : []), ...(previous ? [previous] : [])].slice(0, 5), signal);
    },
    roomId
  );

  useNextTrackPreparation(
    localAudioRef,
    mode === 'host' && !roomId && !repeatEnabled && !trackSelectionPending && Boolean(audioSource),
    audioSourceGeneration,
    queuedTracks[0] ?? catalogTracks.find(track => track.id === neighbors.nextId),
    deps.onPrepareNext
  );

  const syncFromAudio = useCallback(
    (audio: HTMLAudioElement | null = getControllingAudio()) => {
      // A MediaStream's currentTime is time since reception, not song position.
      // Neither its events nor a leftover solo element may own the room clock.
      if (!audio || audio !== localAudioRef.current) return;
      // A late native play/foreground completion cannot replace Pause or room audio.
      // Real Play commands re-arm this intent before requesting native playback.
      if ((mode !== 'host' || userPausedRef.current) && !audio.paused) pauseHostAudio(audio);
      if (mode !== 'host') return;
      if (audio.paused) playbackContinuity.nativePause();
      setTransport(previous => ({
        // Keep play intent while buffering so the transport still offers Pause.
        playing: !audio.paused,
        currentTime: audio.currentTime,
        duration: Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : previous.duration,
        updatedAt: Date.now()
      }));
      setStatus(previous => {
        if (!audio.paused) return audio.readyState < HTMLMediaElement.HAVE_FUTURE_DATA ? 'buffering' : 'playing';
        if (previous === 'output-interrupted' || previous === 'autoplay-blocked' || previous === 'no-audio') return previous;
        return mode === 'host' ? 'ready' : remoteReady ? 'ready' : previous;
      });
    },
    [getControllingAudio, localAudioRef, mode, remoteReady]
  );

  // Mark intent to start playback as soon as the active source is ready.
  const requestAutoplay = useCallback(() => {
    playbackContinuity.clearIntent();
    userPausedRef.current = false;
    autoplayIntentRef.current = true;
  }, []);

  // Explicit dismissal must win over metadata, recovery and late play promises.
  // Pause both elements so leaving a room cannot revive an old solo selection.
  const stop = useCallback(() => {
    userPausedRef.current = true;
    autoplayIntentRef.current = false;
    setRemotePausedByUser(true);
    playbackContinuity.event('paused');
    if (localAudioRef.current) pauseHostAudio(localAudioRef.current);
    remoteAudioRef.current?.pause();
    setTransport(previous => ({ ...previous, playing: false }));
    setStatus('ready');
  }, [localAudioRef, remoteAudioRef]);

  // Install the source owner before native metadata events can arrive. Source
  // readiness must respect the last explicit transport command.
  useLayoutEffect(() => {
    if (mode !== 'host') {
      // Admission ends solo play intent even when preload has never played.
      // A refused invitation stays in host mode and keeps its controls.
      userPausedRef.current = true;
      autoplayIntentRef.current = false;
      const audio = localAudioRef.current;
      if (audio && !audio.paused) pauseHostAudio(audio);
      return;
    }
    // A new element must not inherit the preceding track's playing intent.
    // Its own native play/pause events may update that intent before canplay.
    if (audioContinuation?.source !== audioSource) {
      setTransport({ playing: false, currentTime: 0, duration: 0, updatedAt: Date.now() });
    }
    if (!audioSource) {
      hostStartupRef.current = null;
      setStatus(previous => (previous === 'no-audio' ? previous : 'idle'));
      return;
    }
    const startedAt = nowMs();
    hostStartupRef.current = {
      attemptId: audioStartupAttemptIdRef.current ?? `source:${Date.now()}`,
      source: audioSource,
      startedAt,
      metadataReported: false,
      mediaPlayingReported: false,
      errorReported: false
    };
    publishHostAudioStartupMetric({
      phase: 'source-selected',
      attemptId: hostStartupRef.current.attemptId,
      source: audioSource,
      elapsedMs: 0,
      timestamp: Date.now()
    });
    autoplayIntentRef.current = !userPausedRef.current;
    if (audioContinuation?.source === audioSource) {
      setTransport({
        playing: !userPausedRef.current,
        currentTime: audioContinuation.currentTime,
        duration: audioContinuation.duration,
        updatedAt: Date.now()
      });
    }
    setStatus(audioContinuation?.source === audioSource ? 'recovering' : 'preparing');
  }, [audioSource, audioSourceGeneration, audioContinuation, mode, localAudioRef]);

  useEffect(() => {
    setRemotePausedByUser(false);
    if (mode === 'listener') {
      playbackContinuity.event('paused');
      setStatus('joining');
    }
  }, [roomId, mode]);

  // Consume the live stream continuously, but disable/mute output during host
  // pause or local listening pause. No seeks, stops or peer rebuilds are needed.
  useEffect(() => {
    const audio = remoteAudioRef.current;
    if (!audio) return;
    audio.muted = remoteMuted;
    const stream = audio.srcObject as MediaStream | null;
    stream?.getAudioTracks().forEach(track => {
      track.enabled = !remoteMuted;
    });
  }, [remoteMuted, remoteAudioRef, remoteStreamVersion]);

  useEffect(() => {
    if (mode !== 'listener' || !remoteReady || remotePausedByUser) return;
    const audio = remoteAudioRef.current;
    if (!audio?.srcObject) return;
    let obsolete = false;
    void audio
      .play()
      .then(() => {
        if (!obsolete) setStatus('ready');
      })
      .catch(() => {
        if (!obsolete) setStatus('autoplay-blocked');
      });
    return () => {
      obsolete = true;
    };
  }, [mode, remoteReady, remoteStreamVersion, remoteAudioRef, remotePausedByUser]);

  // Host capture lifecycle feeds the "Hosting" ready state.
  useEffect(() => {
    if (mode !== 'host' || !localStreamReady) return;
    syncFromAudio(localAudioRef.current);
  }, [mode, localStreamReady, localAudioRef, syncFromAudio]);

  const applyMuted = useCallback(
    (next: boolean) => {
      setMutedState(next);
      if (localAudioRef.current) localAudioRef.current.muted = next;
    },
    [localAudioRef]
  );

  const toggleMute = useCallback(() => applyMuted(!muted), [applyMuted, muted]);

  const beginLoadedSourcePlaybackAttempt = useCallback((): HostAudioStartup | null => {
    if (!audioSource) return null;
    const current = hostStartupRef.current;
    // The first explicit gesture can precede metadata on mobile. Keep that
    // selection's ownership/timing until it plays or fails, rather than orphan
    // the catalog startup attempt by inventing a separate replay attempt.
    if (current?.source === audioSource && !current.metadataReported && !current.gestureStarted && !current.errorReported) {
      current.gestureStarted = true;
      return current;
    }
    playbackContinuity.clearIntent();
    const startedAt = nowMs();
    const attemptId = `loaded:${Date.now()}:${Math.random().toString(36).slice(2)}`;
    const startup: HostAudioStartup = {
      attemptId,
      source: audioSource,
      startedAt,
      metadataReported: (localAudioRef.current?.readyState ?? 0) >= HTMLMediaElement.HAVE_METADATA,
      mediaPlayingReported: false,
      errorReported: false,
      gestureStarted: true
    };
    hostStartupRef.current = startup;
    publishHostAudioStartupMetric({
      phase: 'playback-intent',
      attemptId,
      source: selectedTrackId || audioSource,
      elapsedMs: 0,
      timestamp: Date.now()
    });
    return startup;
  }, [audioSource, localAudioRef, selectedTrackId]);

  const reportHostPlaybackError = useCallback((startup: HostAudioStartup | null, terminalReason: HostAudioTerminalReason): boolean => {
    if (!startup || hostStartupRef.current !== startup || startup.errorReported) return false;
    startup.errorReported = true;
    publishHostAudioStartupMetric({
      phase: 'error',
      attemptId: startup.attemptId,
      source: startup.source,
      elapsedMs: Number((nowMs() - startup.startedAt).toFixed(1)),
      timestamp: Date.now(),
      terminalReason
    });
    return true;
  }, []);

  // Retire the solo owner and its catalog deadline before any queued native
  // metadata, canplay or error event can settle the old attempt as a guest.
  useLayoutEffect(() => {
    const startup = hostStartupRef.current;
    if (mode !== 'listener' || !startup) return;
    if (!startup.mediaPlayingReported && reportHostPlaybackError(startup, 'selection-interrupted')) {
      onHostMediaSettled(startup.source, true, startup.attemptId);
    }
    hostStartupRef.current = null;
  }, [mode, onHostMediaSettled, reportHostPlaybackError]);

  const startupForAudio = useCallback(
    (audio: HTMLAudioElement): HostAudioStartup | null => {
      const startup = hostStartupRef.current;
      return audio === localAudioRef.current && startup && startupOwnsAudio(startup, audio) ? startup : null;
    },
    [localAudioRef]
  );

  // A pending play() may finish after Pause, source replacement or admission.
  // Only the same active solo/host attempt can publish its result.
  const playHostAudio = useCallback(
    async (audio: HTMLAudioElement, onSettled?: (result: 'playing' | 'autoplay-blocked') => void) => {
      const startup = hostStartupRef.current;
      let result: 'playing' | 'autoplay-blocked' = 'playing';
      try {
        await Promise.all([resumeHostAudioOutput(audio), audio.play()]);
      } catch {
        result = 'autoplay-blocked';
      }
      if (audio !== localAudioRef.current) return;
      if (userPausedRef.current && !audio.paused) pauseHostAudio(audio);
      if (!startup || hostStartupRef.current !== startup || userPausedRef.current) return;
      if (onSettled) onSettled(result);
      else if (result === 'autoplay-blocked') setStatus(result);
    },
    [localAudioRef]
  );

  const togglePlay = useCallback(async () => {
    const audio = getControllingAudio();
    if (!audio || !canUseTransport) return;
    if (mode === 'listener') {
      if (!remotePausedByUser && !audio.paused && playerState?.playing && status !== 'autoplay-blocked') {
        setRemotePausedByUser(true);
      } else {
        setRemotePausedByUser(false);
        try {
          await audio.play();
          setStatus('ready');
        } catch {
          setStatus('autoplay-blocked');
        }
      }
      return;
    }
    // A mobile engine may need this gesture before metadata/canplay. Pending
    // preload is not a playing element and must never turn Play into Pause.
    if (audio.paused) {
      userPausedRef.current = false;
      // A loaded source can resume without going back through selectTrack.
      // Treat that user gesture as a fresh startup attempt so warm/replay
      // evidence measures from the click and the next `playing` event is not
      // suppressed by the completed attempt for the original source load.
      const startup = beginLoadedSourcePlaybackAttempt();
      return playHostAudio(audio, result => {
        if (result === 'playing' || reportHostPlaybackError(startup, result)) setStatus(result);
        syncFromAudio(audio);
        onEmitPlayerState(true);
      });
    }
    userPausedRef.current = true;
    autoplayIntentRef.current = false;
    pauseHostAudio(audio);
    playbackContinuity.event('paused');
    setStatus('ready');
    syncFromAudio(audio);
    onEmitPlayerState(true);
  }, [
    getControllingAudio,
    canUseTransport,
    mode,
    remotePausedByUser,
    playerState?.playing,
    status,
    beginLoadedSourcePlaybackAttempt,
    reportHostPlaybackError,
    playHostAudio,
    syncFromAudio,
    onEmitPlayerState
  ]);

  const setPlaying = useCallback(
    (playing: boolean) => {
      const audio = getControllingAudio();
      if (!playing) {
        if (mode === 'listener') setRemotePausedByUser(true);
        else {
          userPausedRef.current = true;
          autoplayIntentRef.current = false;
          if (audio) pauseHostAudio(audio);
          playbackContinuity.event('paused');
          syncFromAudio(audio);
        }
        return;
      }
      if (!audio || !canUseTransport) return;
      if (mode === 'listener') {
        setRemotePausedByUser(false);
        void audio.play().catch(() => setStatus('autoplay-blocked'));
        return;
      }
      userPausedRef.current = false;
      autoplayIntentRef.current = true;
      if (!audio.paused) return;
      beginLoadedSourcePlaybackAttempt();
      void playHostAudio(audio);
    },
    [getControllingAudio, canUseTransport, mode, beginLoadedSourcePlaybackAttempt, playHostAudio, syncFromAudio]
  );

  const seekToProgress = useCallback(
    (progressPercent: number) => {
      const audio = getControllingAudio();
      const duration = transport.duration;
      if (!canSeek || !audio || duration <= 0 || !Number.isFinite(progressPercent)) return;
      audio.currentTime = Math.min(duration, Math.max(0, (progressPercent / 100) * duration));
      syncFromAudio(audio);
      if (mode === 'host') onEmitPlayerState(true);
    },
    [getControllingAudio, transport.duration, syncFromAudio, mode, onEmitPlayerState, canSeek]
  );

  const getCatalogSkipTrack = useCallback(
    (direction: 'previous' | 'next') => {
      const id = direction === 'next' ? neighborsRef.current.nextId : neighborsRef.current.previousId;
      return catalogTracks.find(track => track.id === id) ?? null;
    },
    [catalogTracks]
  );

  const getNextTrack = useCallback(() => queuedTracksRef.current[0] ?? getCatalogSkipTrack('next'), [getCatalogSkipTrack]);

  const commitLineup = useCallback(
    (next: RoomLineupItem[]) => {
      const bounded = next.slice(0, ROOM_LINEUP_LIMIT);
      lineupRef.current = bounded;
      // Keep the resolved queue synchronous with the public snapshot. Two Next
      // commands can arrive before React commits the server echo; the second
      // command must already see the remaining entry.
      queuedTracksRef.current = playableLineupTracks(bounded, catalogTracks);
      if (roomId) onLineupChangeRef.current(bounded);
      else setSoloLineup(bounded);
    },
    [catalogTracks, roomId]
  );

  const consumeLineupTrack = useCallback(
    (trackId: string) => {
      const index = lineupRef.current.findIndex(item => item.trackId === trackId);
      if (index < 0) return;
      commitLineup(lineupRef.current.slice(index + 1));
    },
    [commitLineup]
  );

  const openPlaybackTrack = useCallback(
    (track: CatalogTrack, options: { consumeLineup?: boolean; direction?: 'previous' | 'next' } = {}) => {
      if (options.consumeLineup) consumeLineupTrack(track.id);
      neighborsRef.current = planTrackNeighbors(
        catalogTracks.map(item => item.id),
        track.id,
        shuffleEnabled
      );
      playbackContinuity.transition();
      // Two songs can have the same neighbour in both directions. Carry the
      // intent, but let the visible selection decide when to move the art.
      setLastStep({ from: selectedTrackIdRef.current, to: track.id, direction: options.direction ?? 'next' });
      onOpenTrackRef.current(track);
    },
    [catalogTracks, consumeLineupTrack, shuffleEnabled]
  );

  const previousDestination = useCallback(
    (currentTime: number) => {
      const decision = previousTrackDecision(playbackHistoryRef.current, selectedTrackId, currentTime);
      if (decision.action === 'restart') return decision;
      if (decision.action === 'open') {
        const track = catalogTracks.find(item => item.id === decision.trackId && item.active !== false);
        if (track) return { action: 'open' as const, track, history: decision.history };
      }
      // We are walking past the oldest playable entry. Its id is now ahead
      // of us. Keeping it would bounce Previous back to the song we just left.
      return { action: 'open' as const, track: getCatalogSkipTrack('previous'), history: [] };
    },
    [catalogTracks, getCatalogSkipTrack, selectedTrackId]
  );

  // Looking under a cover must not consume the queue or change playback.
  const peekSkip = useCallback(
    (direction: 'previous' | 'next') => {
      if (!canSkip) return null;
      if (direction === 'next') return getNextTrack();
      const previous = previousDestination(0);
      return previous.action === 'open' ? previous.track : null;
    },
    [canSkip, getNextTrack, previousDestination]
  );

  const prefetchSkip = useCallback(
    (direction: 'previous' | 'next') => {
      if (!playbackPrefetchAllowed()) return;
      const track = peekSkip(direction);
      if (track) void prefetchStreamingAudio(track.audioRef).catch(() => undefined);
    },
    [peekSkip]
  );

  const skip = useCallback(
    (direction: 'previous' | 'next', input: 'button' | 'swipe' = 'button') => {
      if (!canSkip) return;
      if (direction === 'previous') {
        const audio = getControllingAudio();
        // A swipe changes the track. The previous button still restarts a track already underway.
        const restartTime = input === 'swipe' || trackSelectionPending ? 0 : (audio?.currentTime ?? 0);
        const decision = previousDestination(restartTime);
        if (decision.action === 'restart') {
          if (!audio) return;
          audio.currentTime = 0;
          const id = selectedTrackIdRef.current;
          setLastStep({ from: id, to: id, direction, restart: true });
          syncFromAudio(audio);
          onEmitPlayerState(true);
          return;
        }
        if (decision.track) {
          commitPlaybackHistory(decision.history);
          openPlaybackTrack(decision.track, { direction: 'previous' });
        }
        return;
      }

      const next = getNextTrack();
      if (next) openPlaybackTrack(next, { consumeLineup: lineupRef.current.some(item => item.trackId === next.id) });
    },
    [
      canSkip,
      commitPlaybackHistory,
      getControllingAudio,
      getNextTrack,
      onEmitPlayerState,
      openPlaybackTrack,
      previousDestination,
      syncFromAudio,
      trackSelectionPending
    ]
  );

  const handleEnded = useCallback(
    (audio: HTMLAudioElement) => {
      if (mode !== 'host' || audio !== localAudioRef.current || userPausedRef.current) return;
      syncFromAudio(audio);
      // Native `loop` normally suppresses `ended`, but keep repeat deterministic
      // on engines that still dispatch it at the media boundary.
      if (repeatEnabled) {
        audio.currentTime = 0;
        void playHostAudio(audio);
        return;
      }
      const next = getNextTrack();
      if (next) openPlaybackTrack(next, { consumeLineup: lineupRef.current.some(item => item.trackId === next.id) });
    },
    [getNextTrack, localAudioRef, mode, openPlaybackTrack, playHostAudio, repeatEnabled, syncFromAudio]
  );

  const addToLineup = useCallback(
    (track: CatalogTrack) => {
      if (mode !== 'host' || !roomId || lineupRef.current.length >= ROOM_LINEUP_LIMIT || lineupRef.current.some(item => item.trackId === track.id)) return;
      commitLineup([...lineupRef.current, lineupItemFromTrack(track)]);
    },
    [commitLineup, mode, roomId]
  );

  const removeFromLineup = useCallback((trackId: string) => commitLineup(lineupRef.current.filter(item => item.trackId !== trackId)), [commitLineup]);

  const moveLineupTrack = useCallback(
    (trackId: string, direction: -1 | 1) => {
      const next = [...lineupRef.current];
      const from = next.findIndex(item => item.trackId === trackId);
      const to = from + direction;
      if (from < 0 || to < 0 || to >= next.length) return;
      [next[from], next[to]] = [next[to], next[from]];
      commitLineup(next);
    },
    [commitLineup]
  );

  const clearLineup = useCallback(() => commitLineup([]), [commitLineup]);

  // Called by <PersistentAudio> once the host source has loaded its metadata.
  const handleHostLoadedMetadata = useCallback(
    (audio: HTMLAudioElement) => {
      const startup = startupForAudio(audio);
      if (!startup) return;
      if (audioContinuation?.source === startup.source) {
        try {
          restoreAudioContinuation(audio, audioContinuation);
        } catch {
          reportHostPlaybackError(startup, 'media-error');
          onHostMediaSettled(startup.source, true, startup.attemptId);
          setStatus('no-audio');
          return;
        }
      }
      syncFromAudio(audio);
      if (!startup.metadataReported) {
        startup.metadataReported = true;
        publishHostAudioStartupMetric({
          phase: 'metadata-ready',
          attemptId: startup.attemptId,
          source: startup.source,
          elapsedMs: Number((nowMs() - startup.startedAt).toFixed(1)),
          durationSeconds: Number.isFinite(audio.duration) ? audio.duration : undefined,
          timestamp: Date.now()
        });
      }
      // E2E room-join keeps the host paused on load so the deterministic preview
      // -> auto-advance transition is driven explicitly by the test rather than
      // racing a sub-second autoplay window. Scope to room-join contexts only so
      // the classic-unlock and artist-publish suites keep their normal autoplay.
      // Manual togglePlay still works.
      if (!autoplayIntentRef.current || (isRoomJoinE2eContext() && !roomJoinE2eAutoplayEnabled())) {
        setStatus('ready');
        return;
      }
      autoplayIntentRef.current = false;
      void playHostAudio(audio, result => {
        if (result === 'autoplay-blocked') {
          // Autoplay rejection is terminal for the selection attempt. A later
          // explicit Play starts a new attempt; it must not inherit the wait
          // between the blocked autoplay and the person's next gesture.
          if (!reportHostPlaybackError(startup, result)) return;
          onHostMediaSettled(startup.source, true, startup.attemptId);
        }
        setStatus(result);
      });
    },
    [audioContinuation, onHostMediaSettled, playHostAudio, reportHostPlaybackError, startupForAudio, syncFromAudio]
  );

  // Native lock-screen controls can pause the element without invoking the
  // Media Session callback. Record that intent only for the active loaded source;
  // retirement removes src, and natural end still owns automatic queue advance.
  const handleHostPause = useCallback(
    (audio: HTMLAudioElement) => {
      if (!startupForAudio(audio) || !audio.getAttribute('src') || !audio.paused) return;
      if (!audio.ended) {
        userPausedRef.current = true;
        autoplayIntentRef.current = false;
        playbackContinuity.event('paused');
      }
      syncFromAudio(audio);
    },
    [startupForAudio, syncFromAudio]
  );

  const handleHostWaiting = useCallback(
    (audio: HTMLAudioElement) => {
      const startup = startupForAudio(audio);
      if (!startup || audio.paused) return;
      if (startup.mediaPlayingReported) playbackContinuity.event('waiting');
      syncFromAudio(audio);
      setStatus('buffering');
    },
    [startupForAudio, syncFromAudio]
  );

  const handleHostCanPlay = useCallback(
    (audio: HTMLAudioElement) => {
      const startup = startupForAudio(audio);
      if (startup) {
        onHostMediaSettled(startup.source, false, startup.attemptId);
        // Selection changes happen before access/decryption. Record only after
        // a real media source reaches readiness so defaults and denied tracks
        // never become fictional listening history.
        commitPlaybackHistory(recordPlaybackHistory(playbackHistoryRef.current, selectedTrackIdRef.current));
      }
      syncFromAudio(audio);
    },
    [commitPlaybackHistory, onHostMediaSettled, startupForAudio, syncFromAudio]
  );

  const handleHostPlaying = useCallback(
    (audio: HTMLAudioElement) => {
      const startup = startupForAudio(audio);
      syncFromAudio(audio);
      if (!startup || audio.paused) return;
      playbackContinuity.event('playing');
      // Discovery history means actual media playback, not selection/readiness.
      // It stays in memory and never changes previous/next transport history.
      if (startup && !startup.errorReported && !audio.paused) setRecentTrackIds(history => rememberRecentPlay(history, selectedTrackIdRef.current));
      onHostMediaSettled(startup.source, true, startup.attemptId);
      if (startup.mediaPlayingReported || startup.errorReported) return;
      // `playing` means the media clock is advancing, not that a person can
      // hear it. A muted or zero-volume run must never satisfy physical-device
      // first-sound budgets; close the attempt as a controlled terminal error.
      if (audio.muted || audio.volume === 0) {
        reportHostPlaybackError(startup, 'muted-output');
        return;
      }
      startup.mediaPlayingReported = true;
      publishHostAudioStartupMetric({
        phase: 'media-playing',
        attemptId: startup.attemptId,
        source: startup.source,
        elapsedMs: Number((nowMs() - startup.startedAt).toFixed(1)),
        durationSeconds: Number.isFinite(audio.duration) ? audio.duration : undefined,
        timestamp: Date.now()
      });
    },
    [onHostMediaSettled, reportHostPlaybackError, startupForAudio, syncFromAudio]
  );

  const handleHostOutputInterrupted = useCallback(
    (audio: HTMLAudioElement) => {
      if (audio !== localAudioRef.current || mode !== 'host') return;
      userPausedRef.current = true;
      autoplayIntentRef.current = false;
      syncFromAudio(audio);
      onEmitPlayerState(true);
      setStatus('output-interrupted');
    },
    [localAudioRef, mode, syncFromAudio, onEmitPlayerState]
  );

  const handleHostError = useCallback(
    (audio: HTMLAudioElement): boolean => {
      const startup = startupForAudio(audio);
      if (!startup || !reportHostPlaybackError(startup, 'media-error')) return false;
      playbackContinuity.event('paused');
      onHostMediaSettled(startup.source, true, startup.attemptId);
      return true;
    },
    [onHostMediaSettled, reportHostPlaybackError, startupForAudio]
  );

  const markNoAudio = useCallback(() => setStatus('no-audio'), []);
  const toggleRepeat = useCallback(() => {
    if (mode === 'host') setRepeatEnabled(value => !value);
  }, [mode]);
  const toggleShuffle = useCallback(() => setShuffleEnabled(value => !value), []);

  return {
    // state
    transport,
    status: visibleStatus,
    remoteMuted,
    muted,
    repeatEnabled,
    shuffleEnabled,
    recentTrackIds,
    clearRecentPlays,
    lineup,
    nextTrackId: queuedTracks[0]?.id ?? neighbors.nextId,
    lastStep,
    // capability flags
    canUseTransport,
    canSeek,
    canRepeat,
    canSkip,
    canShuffle,
    // controls
    togglePlay,
    setPlaying,
    seekToProgress,
    toggleMute,
    skip,
    peekSkip,
    prefetchSkip,
    toggleRepeat,
    toggleShuffle,
    addToLineup,
    removeFromLineup,
    moveLineupTrack,
    clearLineup,
    // wiring used by <PersistentAudio>
    getActiveAudio: getControllingAudio,
    syncFromAudio,
    handleEnded,
    handleHostLoadedMetadata,
    handleHostPause,
    handleHostCanPlay,
    handleHostPlaying,
    handleHostWaiting,
    handleHostError,
    handleHostOutputInterrupted,
    requestAutoplay,
    stop,
    markNoAudio
  };
}
