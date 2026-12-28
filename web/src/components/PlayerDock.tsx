import { usePlayerCopy, localizedPlayback } from '../i18n/player';
// ── Player dock (persistent bottom bar) ─────────────────────────────────────
// Real transport controls over the shared persistent audio: play/pause, a
// draggable seek bar, and mute all act in place and never navigate. Only the
// artwork/title and the explicit "Player" affordance open the full player view.

import { useTrackSwipe } from '../features/player/useTrackSwipe';
import { FavoriteButton } from '../features/catalog/Favorites';
import { PlayerQueueDialog } from './PlayerQueueDialog';
import { lagonEnabled } from '../app/lagon';
import { useMemo, useState } from 'react';
import { ListMusic, LockKeyhole, Maximize2, Pause, Play, Radio, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import type { CSSProperties } from 'react';
import { CoverImage } from './CoverImage';
import { TrackRestartCue } from './TrackRestartCue';
import { AvatarStack } from './Presence';
import { playbackStatusLabel } from '../features/player/playbackStatus';
import { type PlaybackControls } from '../hooks/usePlayback';
import { announcedOnTrack, listeningRelease, playbackTrack, roomPlaybackPresentation } from '../features/player/playbackPresentation';
import { roomHostDisplayName, roomPresenceCount, roomPresencePreview } from '../features/rooms/roomState';
import type { CatalogTrack, ListenerRecord, Mode, RoomArtist, SocketStatus, TrackInfo } from '../shared/types';

type PlayerDockProps = {
  track: CatalogTrack | undefined;
  catalogTracks: CatalogTrack[];
  artistReleaseIds: ReadonlySet<string>;
  onStart?: () => void;
  roomArtist?: RoomArtist | null;
  trackInfo: TrackInfo | null;
  playback: PlaybackControls;
  mode: Mode;
  roomId: string;
  hostName: string;
  accessAction: 'Check access' | 'Unlock' | null;
  listenerCount: number;
  listeners: ListenerRecord[];
  socketStatus: SocketStatus;
  audioStartupStatus?: string | null;
  onOpenPlayer: () => void;
  onStartRoom?: () => void;
  onClose: () => void;
};

function formatClock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function PlayerDock({
  track,
  catalogTracks,
  artistReleaseIds,
  onStart,
  roomArtist,
  trackInfo,
  playback,
  mode,
  roomId,
  hostName,
  accessAction,
  listenerCount,
  listeners,
  socketStatus,
  audioStartupStatus,
  onOpenPlayer,
  onStartRoom,
  onClose
}: PlayerDockProps) {
  const t = usePlayerCopy();
  const [queue, setQueue] = useState(false);
  const currentTrack = playbackTrack(mode, trackInfo, track);
  const { favoriteTrack } = useMemo(() => listeningRelease(mode, roomId, trackInfo, track, catalogTracks), [mode, roomId, trackInfo, track, catalogTracks]);
  const visit = roomId ? announcedOnTrack(currentTrack, roomArtist) : null;
  const title = visit?.title || currentTrack?.title || (roomId ? t('Waiting for the host’s track') : '');
  const credit = mode === 'listener' ? favoriteTrack : track;
  const ownRelease = Boolean(credit && artistReleaseIds.has(credit.id));
  const artist = visit?.name || currentTrack?.artist;
  const swipe = useTrackSwipe(playback, roomId, currentTrack, onOpenPlayer);
  if (!title) return null;

  const { transport, status } = playback;
  const cover = currentTrack?.imageRef;
  const duration = transport.duration || currentTrack?.duration || 0;
  const currentTime = transport.currentTime;
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const startupDetail = mode === 'host' && (status === 'idle' || status === 'preparing') ? (audioStartupStatus ?? undefined) : undefined;
  const isBusy = status === 'preparing' || status === 'joining' || status === 'buffering' || status === 'recovering' || Boolean(startupDetail);

  const roomContext = roomPlaybackPresentation(mode, status, socketStatus);
  const roomLabel = localizedPlayback(t, roomContext.label);
  const presenceCount = roomPresenceCount(listenerCount, Boolean(roomId));
  const visibleHostName = roomHostDisplayName(hostName);
  const presence = roomPresencePreview(hostName, listeners, listenerCount);

  return (
    <div
      className='player-dock'
      data-source={roomId ? mode : 'solo'}
      data-access-required={Boolean(accessAction && !playback.canUseTransport && !isBusy) || undefined}
    >
      <div className='player-dock-inner'>
        <div className='player-dock-track' {...swipe.bind}>
          <button
            className='player-dock-art'
            type='button'
            onClick={onOpenPlayer}
            aria-label={roomId && lagonEnabled ? t('Return to your room') : t('Open {title} in the player', { title })}
            title={roomId && lagonEnabled ? t('Return to your room') : undefined}
          >
            <CoverImage draggable={false} src={cover} alt='' fallbackLabel={title} loading='eager' sizes='64px' />
            {swipe.restarted && <TrackRestartCue />}
          </button>
          <button
            className='player-dock-meta'
            type='button'
            onClick={onOpenPlayer}
            aria-label={
              roomId
                ? socketStatus === 'online'
                  ? presenceCount === 1
                    ? t('Return to room · {role} · 1 person including you', { role: roomLabel })
                    : t('Return to room · {role} · {count} people including you', { role: roomLabel, count: presenceCount })
                  : t('Return to room · {role}', { role: roomLabel })
                : t('Open {title} in the player', { title })
            }
            title={roomId ? t('Return to room') : t('Open {title}', { title })}
          >
            {roomId && (
              <span className='player-dock-room'>
                <span className='live-dot' data-online={roomContext.live} aria-hidden='true' />
                <span className='player-dock-room-label'>{roomLabel}</span>
                {socketStatus === 'online' && (
                  <span className='player-dock-presence'>
                    <AvatarStack {...presence} max={2} size={20} />
                    <span className='player-dock-count'>
                      {presenceCount} {t('here')}
                    </span>
                  </span>
                )}
              </span>
            )}
            <span className='player-dock-title'>{title}</span>
            {(artist || roomId || ownRelease) && (
              <span className='player-dock-artist'>
                {ownRelease && (
                  <span className='dock-own-release'>
                    {t('Your track')}
                    {artist && ' · '}
                  </span>
                )}
                {roomId && mode === 'listener' && !ownRelease && visibleHostName
                  ? t('With {name}', { name: visibleHostName })
                  : artist || (!ownRelease && t('Listening together'))}
              </span>
            )}
          </button>
          {swipe.scene?.phase === 'pull' && (
            <span className='dock-swipe-hint' aria-hidden='true'>
              <CoverImage src={swipe.scene.to.imageRef} fallbackLabel={swipe.scene.to.title} loading='eager' sizes='44px' fetchPriority='low' />
              {swipe.scene.direction === 'next' ? <SkipForward size={17} /> : <SkipBack size={17} />}
            </span>
          )}
          {lagonEnabled && favoriteTrack && <FavoriteButton track={favoriteTrack} compact />}
        </div>

        <div className='player-dock-center'>
          <div className='player-dock-controls'>
            {mode === 'host' && (
              <button
                className='player-dock-iconbtn player-dock-skipbtn'
                type='button'
                onClick={() => playback.skip('previous')}
                onPointerEnter={() => playback.prefetchSkip('previous')}
                onPointerDown={() => playback.prefetchSkip('previous')}
                onFocus={() => playback.prefetchSkip('previous')}
                disabled={!playback.canSkip}
                aria-label={t('Previous track')}
                title={playback.canSkip ? t('Previous track') : t('Add more tracks to skip')}
              >
                <SkipBack size={16} />
              </button>
            )}
            <button
              className='player-dock-play'
              type='button'
              onClick={onStart ?? (() => void playback.togglePlay())}
              disabled={!onStart && !playback.canUseTransport}
              data-busy={isBusy}
              aria-label={
                mode === 'listener' && roomId ? (transport.playing ? t('Pause for me') : t('Resume room audio')) : transport.playing ? t('Pause') : t('Play')
              }
            >
              {isBusy ? (
                <span className='player-dock-dots' aria-hidden='true'>
                  <i />
                  <i />
                  <i />
                </span>
              ) : transport.playing ? (
                <Pause size={18} fill='currentColor' />
              ) : (
                <Play size={18} fill='currentColor' />
              )}
            </button>
            {mode === 'host' && (
              <button
                className='player-dock-iconbtn player-dock-skipbtn'
                type='button'
                onClick={() => playback.skip('next')}
                onPointerEnter={() => playback.prefetchSkip('next')}
                onPointerDown={() => playback.prefetchSkip('next')}
                onFocus={() => playback.prefetchSkip('next')}
                disabled={!playback.canSkip}
                aria-label={t('Next track')}
                title={playback.canSkip ? (playback.shuffleEnabled ? t('Shuffle next track') : t('Next track')) : t('Add more tracks to skip')}
              >
                <SkipForward size={16} />
              </button>
            )}
            <button
              className='player-dock-iconbtn player-dock-mutebtn'
              type='button'
              onClick={playback.toggleMute}
              aria-pressed={playback.muted}
              aria-label={playback.muted ? t('Unmute') : t('Mute')}
              title={playback.muted ? t('Unmute') : t('Mute')}
            >
              {playback.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
            {mode === 'host' && (
              <button
                className='player-dock-iconbtn player-dock-modebtn'
                type='button'
                onClick={playback.toggleShuffle}
                disabled={!playback.canShuffle}
                aria-pressed={playback.shuffleEnabled}
                aria-label={t('Shuffle')}
                title={playback.canShuffle ? t('Shuffle') : t('Add more tracks to shuffle')}
              >
                <Shuffle size={15} />
              </button>
            )}
            {mode === 'host' && (
              <button
                className='player-dock-iconbtn player-dock-modebtn'
                type='button'
                onClick={playback.toggleRepeat}
                disabled={!playback.canRepeat || !playback.canUseTransport}
                aria-pressed={playback.repeatEnabled}
                aria-label={t('Repeat this track')}
                title={t('Repeat this track')}
              >
                <Repeat1 size={15} />
              </button>
            )}
          </div>
          <div className='player-dock-scrub'>
            <small>{formatClock(currentTime)}</small>
            <input
              className='player-dock-range'
              type='range'
              min={0}
              max={100}
              step={0.1}
              value={progress}
              style={{ '--dock-progress': `${progress}%` } as CSSProperties}
              onChange={event => playback.seekToProgress(Number(event.target.value))}
              disabled={!playback.canSeek}
              aria-label={mode === 'host' ? t('Seek') : t('Room progress')}
              title={mode === 'host' ? t('Seek') : t('The host controls seeking')}
            />
            <small>{formatClock(duration)}</small>
          </div>
        </div>

        <div className='player-dock-right'>
          {accessAction ? (
            <button className='player-dock-cta' type='button' onClick={onOpenPlayer} aria-label={t(accessAction)} title={t(accessAction)}>
              <LockKeyhole size={17} aria-hidden='true' />
              <span>{t(accessAction)}</span>
            </button>
          ) : mode === 'listener' ? (
            <button className='player-dock-cta' type='button' onClick={onOpenPlayer}>
              <Maximize2 size={15} />
              {t('Open room')}
            </button>
          ) : roomId ? (
            // Already hosting a live room: open it rather than offering to
            // start a second one.
            <button className='player-dock-cta' type='button' onClick={onOpenPlayer}>
              <Radio size={15} />
              {t('Room live')}
            </button>
          ) : (
            <>
              {lagonEnabled && onStartRoom && (
                <>
                  <button className='player-dock-iconbtn dock-queue' type='button' onClick={() => setQueue(true)} aria-label={t('Open queue')}>
                    <ListMusic size={19} />
                  </button>
                  {queue && <PlayerQueueDialog onClose={() => setQueue(false)} />}
                </>
              )}
              <button className='player-dock-chip' type='button' onClick={onOpenPlayer} aria-label={t('Open player')}>
                <Maximize2 size={15} />
                {t('Player')}
              </button>
              {onStartRoom && (
                <button className='player-dock-cta' type='button' onClick={onStartRoom}>
                  <Radio size={15} />
                  {t('Listen together')}
                </button>
              )}
            </>
          )}
        </div>
        <button className='player-dock-close' type='button' onClick={onClose} aria-label={t('Close mini-player')} title={t('Close mini-player')}>
          <X size={18} aria-hidden='true' />
        </button>
      </div>
      {isBusy && <span className='player-dock-status'>{localizedPlayback(t, playbackStatusLabel(status, mode, startupDetail))}</span>}
    </div>
  );
}
