import { usePlayerCopy } from '../i18n/player';
import { Pause, Play } from 'lucide-react';
import { useMemo } from 'react';
import { useCatalogContext } from '../app/providers/CatalogProvider';
import { usePlaybackContext } from '../app/providers/PlaybackProvider';
import { useSessionContext } from '../app/providers/SessionProvider';
import { listeningRelease, withRoomCredit } from '../features/player/playbackPresentation';
import { transportProgressPercent } from '../features/player/playbackStatus';
import { formatTime } from '../shared/utils/format';
import { CoverImage } from './CoverImage';

/** One stable listening anchor inside discovery sheets; never owns an audio source. */
export function ListeningNowPlaying() {
  const t = usePlayerCopy();
  const catalog = useCatalogContext();
  const { playback, playerDismissed } = usePlaybackContext();
  const session = useSessionContext();
  const { currentTrack } = useMemo(() => {
    const selected = catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId);
    return listeningRelease(session.mode, session.roomId, catalog.trackInfo, selected, catalog.allCatalogTracks);
  }, [session.mode, session.roomId, catalog.trackInfo, catalog.selectedTrackId, catalog.catalogTracks, catalog.allCatalogTracks]);
  const track = withRoomCredit(currentTrack, session.roomArtist);
  if (!track || playerDismissed || (!session.roomId && !catalog.audioSource)) return null;
  const duration = playback.transport.duration || track.duration || 0;
  const guest = session.mode === 'listener' && Boolean(session.roomId);
  return (
    <aside className='listening-now-playing' aria-label={t('Current listening')}>
      <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} sizes='44px' />
      <div className='listening-now-copy'>
        <small>{session.roomId ? t('Listening together') : playback.repeatEnabled ? t('Repeating') : t('Now playing')}</small>
        <strong>{track.title}</strong>
        <span>{track.artist}</span>
      </div>
      <button
        className='icon-action'
        type='button'
        disabled={!playback.canUseTransport}
        onClick={() => void playback.togglePlay()}
        aria-label={
          guest
            ? playback.transport.playing
              ? t('Pause for me')
              : t('Resume room audio')
            : playback.transport.playing
              ? t('Pause current track')
              : t('Play current track')
        }
      >
        {playback.transport.playing ? <Pause size={22} /> : <Play size={22} />}
      </button>
      <progress
        max={100}
        value={transportProgressPercent(playback.transport.currentTime, duration)}
        aria-label={t('Listening progress')}
        aria-valuetext={t('{position} of {duration}', { position: formatTime(playback.transport.currentTime), duration: formatTime(duration) })}
      />
    </aside>
  );
}
