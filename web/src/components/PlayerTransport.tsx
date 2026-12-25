import { usePlayerCopy } from '../i18n/player';
import { lagonEnabled } from '../app/lagon';
import { Info, ListMusic, Pause, Play, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { PlaybackControls } from '../hooks/usePlayback';
import { transportProgressPercent } from '../features/player/playbackStatus';
import { formatTime } from '../shared/utils/format';

// Presentation only: the shared playback controller still owns transport and
// host authority. Room guests see the host clock without a local seek action.
export function PlayerTransport({
  playback,
  onStart,
  duration,
  listener,
  onOpenQueue,
  onOpenDetails
}: {
  playback: PlaybackControls;
  onStart?: () => void;
  duration: number;
  listener: boolean;
  onOpenQueue?: () => void;
  onOpenDetails?: () => void;
}) {
  const t = usePlayerCopy();
  const { transport } = playback;
  const immersive = Boolean(onOpenQueue);
  const inlineModes = lagonEnabled && immersive && !listener;
  const shuffle = (
    <button
      className='transport-secondary'
      type='button'
      onClick={playback.toggleShuffle}
      disabled={!playback.canShuffle}
      aria-label={t('Shuffle')}
      aria-pressed={playback.canShuffle && playback.shuffleEnabled}
      data-active={playback.canShuffle && playback.shuffleEnabled}
      title={playback.canShuffle ? t('Shuffle') : t('Add more tracks to shuffle')}
    >
      <Shuffle size={18} />
    </button>
  );
  const repeat = (
    <button
      className='transport-secondary'
      type='button'
      onClick={playback.toggleRepeat}
      disabled={!playback.canRepeat || !playback.canUseTransport}
      aria-label={t('Repeat this track')}
      aria-pressed={playback.canRepeat && playback.repeatEnabled}
      data-active={playback.canRepeat && playback.repeatEnabled}
      title={t('Repeat this track')}
    >
      <Repeat1 size={18} />
    </button>
  );
  const progress = transportProgressPercent(transport.currentTime, duration);
  return (
    <div className='player-transport' data-playing={transport.playing} data-immersive={immersive || undefined} role='group' aria-label={t('Playback controls')}>
      <div className='transport-progress'>
        <span>{formatTime(transport.currentTime)}</span>
        <input
          type='range'
          min={0}
          max={100}
          step={0.1}
          value={progress}
          style={{ '--progress': `${progress}%` } as CSSProperties}
          onChange={event => playback.seekToProgress(Number(event.target.value))}
          disabled={!playback.canSeek}
          aria-label={listener ? t('Room progress') : t('Seek')}
          aria-valuetext={t('{position} of {duration}', { position: formatTime(transport.currentTime), duration: formatTime(duration) })}
          title={listener ? t('The host controls seeking') : t('Seek')}
        />
        <span>{formatTime(duration)}</span>
      </div>
      <div className='transport-cluster' role='group' aria-label={listener ? t('Your listening') : t('Track navigation')} data-listener={listener || undefined}>
        {inlineModes && shuffle}
        {!listener && (
          <>
            <button
              className='transport-skip'
              type='button'
              onClick={() => playback.skip('previous')}
              onPointerEnter={() => playback.prefetchSkip('previous')}
              onPointerDown={() => playback.prefetchSkip('previous')}
              onFocus={() => playback.prefetchSkip('previous')}
              disabled={!playback.canSkip}
              aria-label={t('Previous track')}
              title={t('Previous track')}
            >
              <SkipBack size={20} />
            </button>
          </>
        )}
        <button
          className='transport-play'
          type='button'
          onClick={onStart ?? (() => void playback.togglePlay())}
          disabled={!onStart && !playback.canUseTransport}
          aria-label={listener ? (transport.playing ? t('Pause for me') : t('Resume room audio')) : transport.playing ? t('Pause') : t('Play')}
          title={listener ? (transport.playing ? t('Pause for me') : t('Resume room audio')) : transport.playing ? t('Pause') : t('Play')}
        >
          {transport.playing ? <Pause size={24} /> : <Play size={24} fill='currentColor' />}
        </button>
        {!listener && (
          <>
            <button
              className='transport-skip'
              type='button'
              onClick={() => playback.skip('next')}
              onPointerEnter={() => playback.prefetchSkip('next')}
              onPointerDown={() => playback.prefetchSkip('next')}
              onFocus={() => playback.prefetchSkip('next')}
              disabled={!playback.canSkip}
              aria-label={t('Next track')}
              title={playback.shuffleEnabled ? t('Shuffle next track') : t('Next track')}
            >
              <SkipForward size={20} />
            </button>
          </>
        )}
        {inlineModes && repeat}
      </div>
      <div className='transport-actions' role='group' aria-label={t('Secondary playback controls')}>
        {onOpenDetails && (
          <button type='button' onClick={onOpenDetails} aria-label={t('About this release')} title={t('About this release')}>
            <Info size={18} />
          </button>
        )}
        {!listener && !inlineModes && shuffle}
        {!listener && !inlineModes && repeat}
        {onOpenQueue && (
          <button
            type='button'
            onClick={event => {
              // Safari pointer activation need not focus buttons. Give the
              // sheet's existing focus restoration an explicit return target.
              event.currentTarget.focus({ preventScroll: true });
              onOpenQueue();
            }}
            aria-label={t('Queue')}
            title={t('Queue')}
          >
            <ListMusic size={18} />
          </button>
        )}
        <button
          type='button'
          onClick={playback.toggleMute}
          aria-label={playback.muted ? t('Unmute') : t('Mute')}
          title={playback.muted ? t('Unmute') : t('Mute')}
          aria-pressed={playback.muted}
          data-active={playback.muted}
        >
          {playback.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
        </button>
      </div>
    </div>
  );
}
