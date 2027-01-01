import { animatePlayerNavigation } from '../features/player/playerMotion';
import { useCatalogContext } from '../app/providers/CatalogProvider';
import { useNavigation } from '../app/providers/NavigationProvider';
import { usePlaybackContext } from '../app/providers/PlaybackProvider';
import { useSessionContext } from '../app/providers/SessionProvider';
import { PlayerDock } from './PlayerDock';

/** Same transport and dismissal in the listener shell and the artist studio. */
export function PlayerDockSurface({ onStartRoom }: { onStartRoom?: () => void }) {
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { playback, openTrack, playerDismissed, closePlayer } = usePlaybackContext();
  const { activeView, isArtistPortal, publicArtistName, navigateToView } = useNavigation();
  if (!isArtistPortal && activeView === 'player' && !publicArtistName) return null;
  if (!catalog.trackInfo && !session.roomId) return null;
  if (playerDismissed && !playback.transport.playing && !session.roomId) return null;
  const track = catalog.catalogTracks.find(item => item.id === catalog.selectedTrackId);
  const ownSelection = session.mode !== 'listener' && track && catalog.artistReleaseIds.has(track.id);
  const onStart =
    ownSelection && !catalog.audioSource && !catalog.trackSelectionPending && !catalog.audioSourcePending && catalog.playbackFailure?.trackId !== track.id
      ? () => openTrack(track)
      : undefined;
  const locked = !ownSelection && session.mode !== 'listener' && track && track.accessMode === 'classic' && catalog.catalogAccessByTrackId[track.id] !== true;
  return (
    <PlayerDock
      track={track}
      artistReleaseIds={catalog.artistReleaseIds}
      onStart={onStart}
      catalogTracks={catalog.allCatalogTracks}
      roomArtist={session.roomArtist}
      trackInfo={catalog.trackInfo}
      playback={playback}
      mode={session.mode}
      roomId={session.roomId}
      hostName={session.hostName}
      listenerCount={session.listenerCount}
      listeners={session.listeners}
      socketStatus={session.sessionStatus === 'Host reconnecting' ? 'connecting' : session.socketStatus}
      accessAction={locked ? (catalog.catalogPaidAccessByTrackId[track.id] ? 'Check access' : 'Unlock') : null}
      audioStartupStatus={catalog.audioStartupStatus}
      onOpenPlayer={() => animatePlayerNavigation('open', () => navigateToView('player'))}
      onStartRoom={onStartRoom}
      onClose={closePlayer}
    />
  );
}
