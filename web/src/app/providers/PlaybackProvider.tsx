import { useSystemMediaSession } from '../../features/player/useSystemMediaSession';
import { listeningRelease, withRoomCredit } from '../../features/player/playbackPresentation';
// Playback provider - wraps the usePlayback hook (media elements + transport
// state that survives tab changes) and owns the three cross-domain handlers it
// and PersistentAudio need: open a track (catalog select/open + route to the
// player) and prepare the local host stream. Those
// coordinate catalog + session + navigation, so they live here below all three.
// Fail closed: the accessor throws outside the provider.
//
// Progress displays subscribe to the full transport. Discovery uses only
// LibraryPlaybackProvider so the audio clock stays off the catalog grid.

import { LibraryPlaybackProvider } from './LibraryPlayback';
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePlayback } from '../../hooks/usePlayback';
import { PersistentAudio } from '../../components/PersistentAudio';
import { RoomCloseDialog } from '../../components/RoomCloseDialog';
import { catalogTrackToTrackInfo } from '../../features/catalog/trackModel';
import { useUiFeedback } from './UiFeedbackProvider';
import { useNavigation } from './NavigationProvider';
import { useCatalogContext } from './CatalogProvider';
import { useSessionContext } from './SessionProvider';
import type { CatalogTrack } from '../../shared/types';

export type PlaybackValue = {
  playback: ReturnType<typeof usePlayback>;
  openTrack: (track: CatalogTrack) => void;
  prepareLocalStream: () => void;
  playerDismissed: boolean;
  closePlayer: () => void;
  exitConfirmedRoomForSwitch: () => void;
  requestRoomExit: (options?: { onConfirm: () => void }) => void;
  pausedTrackProgress: { trackId: string; percent: number } | null;
};

const PlaybackContext = createContext<PlaybackValue | null>(null);

export function PlaybackProvider({ children }: { children: ReactNode }) {
  const { activeView, isArtistPortal, publicArtistName, navigateToView, clearRoomLink } = useNavigation();
  const { pushNotice } = useUiFeedback();
  const [playerDismissed, setPlayerDismissed] = useState(false);
  const [pendingExit, setPendingExit] = useState<{ roomId: string; onConfirm?: () => void } | null>(null);
  const previousRoom = useRef('');
  const previousRoomWasGuest = useRef(false);
  const previousView = useRef(activeView);
  const catalog = useCatalogContext();
  const session = useSessionContext();
  // Retire the previous cross-visit offer. A listening session now lives only
  // as long as its player; denied storage access cannot affect playback.
  useEffect(() => {
    try {
      localStorage.removeItem('dotify:listening-checkpoint:v1');
    } catch {
      /* Optional local storage. */
    }
  }, []);

  function handlePrepareLocalStream() {
    void session.prepareLocalStream(catalog.audioSource, catalog.trackInfo);
  }

  function handleOpenTrack(track: CatalogTrack, source: 'transport' | 'catalog' = 'transport') {
    const showAccessGateOnDenied = session.mode === 'host' && Boolean(session.roomId);
    setPlayerDismissed(false);
    // A skip or automatic advance keeps the current surface (including a draft in Studio).
    // Both paths still run the very same access and source checks in selectTrack.
    const choose = source === 'catalog' ? catalog.openTrack : catalog.selectTrack;
    void choose(track, session.socketEmit, session.setLocalStreamReady, session.closeHostPeers, showAccessGateOnDenied, {
      forRoomCapture: showAccessGateOnDenied,
      currentAudience: () => session.modeRef.current === 'host' && session.roomIdRef.current === session.roomId
    });
  }

  const playback = usePlayback({
    mode: session.mode,
    roomId: session.roomId,
    localAudioRef: catalog.localAudioRef,
    remoteAudioRef: session.remoteAudioRef,
    audioSource: catalog.audioSource,
    audioSourceGeneration: catalog.audioSourceGeneration,
    audioContinuation: catalog.audioContinuation,
    audioRecovery: catalog.audioRecovery,
    audioStartupAttemptId: catalog.audioStartupAttemptId,
    trackSelectionPending: catalog.trackSelectionPending,
    audioSourcePending: catalog.audioSourcePending,
    onHostMediaSettled: catalog.settleTrackSelectionMedia,
    remoteReady: session.remoteReady,
    remoteStreamVersion: session.remoteStreamVersion,
    localStreamReady: session.localStreamReady,
    playerState: catalog.playerState,
    catalogTracks: catalog.catalogTracks,
    selectedTrackId: catalog.selectedTrackId,
    lineup: session.roomLineup,
    onLineupChange: session.updateRoomLineup,
    onOpenTrack: handleOpenTrack,
    onPrepareKeys: (tracks, signal) => catalog.prepareQueuedContentKeys(tracks, signal, session.roomId ? 'room_host' : 'individual'),
    onPrepareNext: catalog.prepareNextPlayback,
    onEmitPlayerState: session.emitPlayerState
  });

  const mediaTrack = useMemo(() => {
    const selected = catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId);
    const { currentTrack } = listeningRelease(session.mode, session.roomId, catalog.trackInfo, selected, catalog.allCatalogTracks);
    return withRoomCredit(currentTrack, session.roomArtist);
  }, [session.mode, session.roomId, session.roomArtist, catalog.trackInfo, catalog.selectedTrackId, catalog.catalogTracks, catalog.allCatalogTracks]);
  useSystemMediaSession(
    playback,
    mediaTrack,
    (playback.canUseTransport || catalog.trackSelectionPending || catalog.audioSourcePending) &&
      (session.mode === 'listener' || !catalog.playbackFailure) &&
      (!playerDismissed || Boolean(session.roomId))
  );

  function stopPlayback() {
    catalog.cancelNextPlayback();
    playback.stop();
    catalog.cancelPlaybackPreparation();
  }

  function restoreSoloMetadata() {
    const selected = catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId);
    catalog.setTrackInfo(selected ? catalogTrackToTrackInfo(selected) : null);
  }

  function exitRoom(dismissPlayer = false) {
    const continueSolo = session.mode === 'host' && !dismissPlayer;
    // Mark an explicit exit before clearing room state so the passive closure
    // observer does not announce it again or override a leave-and-open action.
    previousRoom.current = '';
    setPendingExit(null);
    if (!continueSolo) {
      stopPlayback();
      catalog.clearPlayback();
    }
    setPlayerDismissed(!continueSolo);
    if (session.mode === 'listener') restoreSoloMetadata();
    session.leaveSession();
    navigateToView('listen', { replace: true, clearRoomLink: true });
  }

  const activeListenerCount = session.listeners.filter(listener => listener.status !== 'disconnected').length;
  function requestExit(dismissPlayer = false, onConfirm?: () => void) {
    if (session.roomId) {
      setPendingExit({ roomId: session.roomId, onConfirm });
      return;
    }
    exitRoom(dismissPlayer);
    onConfirm?.();
  }

  function closePlayer() {
    if (session.roomId || session.sessionAction !== 'idle') {
      requestExit(true);
      return;
    }
    stopPlayback();
    catalog.clearPlayback();
    setPlayerDismissed(true);
  }

  useLayoutEffect(() => {
    const endedRoom = previousRoom.current;
    const wasGuest = previousRoomWasGuest.current;
    previousRoom.current = session.roomId;
    previousRoomWasGuest.current = session.mode === 'listener';
    if (!endedRoom || session.roomId) return;
    // A host closing a room or an expired session is a real exit too. Browsing
    // stays where it is; only an orphaned full-room player returns home.
    stopPlayback();
    catalog.clearPlayback();
    setPlayerDismissed(true);
    setPendingExit(null);
    if (wasGuest) restoreSoloMetadata();
    pushNotice({ tone: 'info', title: 'Room ended', message: session.error || 'The room is closed. You can find another listening moment.' });
    if (activeView === 'player' && !publicArtistName && !isArtistPortal) navigateToView('listen', { replace: true, clearRoomLink: true });
    else clearRoomLink();
    // The room identity transition owns this effect, not the changing facade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.roomId]);

  useLayoutEffect(() => {
    const leftPlayer = previousView.current === 'player' && activeView !== 'player';
    previousView.current = activeView;
    if (!leftPlayer || session.roomId || session.sessionAction === 'idle') return;
    // Leaving an uncompleted join/create must cancel the operation, not open
    // a room in the background when its acknowledgement arrives later.
    // Until admission the listener still owns the original solo source.
    if (session.sessionAction !== 'joining') stopPlayback();
    session.leaveSession();
    clearRoomLink();
    // Navigation owns cancellation; facade changes alone must not leave rooms.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView]);

  const value = useMemo<PlaybackValue>(
    () => ({
      playback,
      playerDismissed,
      closePlayer,
      pausedTrackProgress:
        !playerDismissed &&
        !session.roomId &&
        catalog.audioSource &&
        !catalog.accessGate &&
        !catalog.playbackFailure &&
        !catalog.trackSelectionPending &&
        !catalog.audioSourcePending &&
        playback.status === 'ready' &&
        !playback.transport.playing &&
        playback.transport.currentTime > 0 &&
        playback.transport.currentTime < playback.transport.duration
          ? { trackId: catalog.selectedTrackId, percent: (100 * playback.transport.currentTime) / playback.transport.duration }
          : null,
      exitConfirmedRoomForSwitch: () => exitRoom(true),
      requestRoomExit: options => requestExit(false, options?.onConfirm),
      openTrack: track => {
        const audio = catalog.localAudioRef.current;
        // Resume only a live, visible session. A dismissed/ended/failed source
        // is a new selection, with ordinary access checks and a fresh element.
        if (
          !playerDismissed &&
          session.mode === 'host' &&
          track.id === catalog.selectedTrackId &&
          catalog.audioSource &&
          audio?.getAttribute('src') === catalog.audioSource &&
          !audio.ended &&
          !audio.error &&
          !catalog.accessGate &&
          !catalog.playbackFailure &&
          !catalog.trackSelectionPending &&
          !catalog.audioSourcePending
        ) {
          navigateToView('player');
          playback.setPlaying(true);
          return;
        }
        playback.requestAutoplay();
        handleOpenTrack(track, 'catalog');
      },
      prepareLocalStream: handlePrepareLocalStream
    }),
    // handleOpenTrack/handlePrepareLocalStream are
    // recreated each render (as they were in App); they read live catalog/session
    // state, so memoizing on `playback` alone keeps the value fresh without churn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playback, playerDismissed]
  );

  return (
    <PlaybackContext.Provider value={value}>
      <PersistentAudio
        adoptPreparedAudio={catalog.adoptPreparedAudio}
        audioSource={catalog.audioSource}
        audioSourceGeneration={catalog.audioSourceGeneration}
        localAudioRef={catalog.localAudioRef}
        remoteAudioRef={session.remoteAudioRef}
        playback={playback}
        onPrepareLocalStream={handlePrepareLocalStream}
        onEmitPlayerState={session.emitPlayerState}
      />
      <LibraryPlaybackProvider value={value}>{children}</LibraryPlaybackProvider>
      {pendingExit && pendingExit.roomId === session.roomId && (
        <RoomCloseDialog
          isHost={session.mode === 'host'}
          listenerCount={activeListenerCount}
          onCancel={() => setPendingExit(null)}
          onConfirm={() => {
            exitRoom(session.mode === 'listener');
            pendingExit.onConfirm?.();
          }}
          onStop={session.mode === 'host' ? () => exitRoom(true) : undefined}
        />
      )}
    </PlaybackContext.Provider>
  );
}

export function usePlaybackContext(): PlaybackValue {
  const value = useContext(PlaybackContext);
  if (!value) throw new Error('usePlaybackContext must be used within a PlaybackProvider.');
  return value;
}
