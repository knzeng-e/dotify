import { useConversationCopy } from '../i18n/conversation';
import { ArrowDown, ArrowUp, ListMusic, SkipForward, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useCatalogContext, usePlaybackContext, useSessionContext } from '../app/providers';
import { ROOM_LINEUP_LIMIT } from '../features/player/playbackQueue';
import { RoomTrackSearch } from './RoomTrackSearch';

// The host curates one ephemeral playback order and the signaling server mirrors
// its public metadata to everyone in the room. Access checks and source loading
// still happen only when the existing player opens a track.
export function HostLineup({ onPlayNext }: { onPlayNext?: () => void }) {
  const t = useConversationCopy();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { playback } = usePlaybackContext();
  const [query, setQuery] = useState('');
  const isHost = session.mode === 'host';
  const lineup = session.roomLineup;
  const queuedIds = new Set(lineup.map(item => item.trackId));
  const available = catalog.catalogTracks.filter(track => track.active !== false && track.id !== catalog.selectedTrackId && !queuedIds.has(track.id));

  return (
    <details className='host-lineup' data-host={isHost} open={isHost || lineup.length > 0}>
      <summary>
        <ListMusic size={16} /> {t('Up next')}
        <span>{lineup[0] ? lineup[0].title : t('Nothing queued')}</span>
      </summary>

      {lineup.length ? (
        <>
          <ol>
            {lineup.map((item, index) => (
              <li key={item.trackId}>
                <span>
                  <small>{index === 0 ? t('Next') : t('{index} in line', { index: index + 1 })}</small>
                  <strong>{item.title}</strong>
                  <em>{item.artist}</em>
                </span>
                {isHost && (
                  <>
                    <button
                      type='button'
                      disabled={index === 0}
                      aria-label={t('Move {title} earlier', { title: item.title })}
                      title={t('Move earlier in queue')}
                      onClick={() => playback.moveLineupTrack(item.trackId, -1)}
                    >
                      <ArrowUp size={16} />
                    </button>
                    <button
                      type='button'
                      disabled={index === lineup.length - 1}
                      aria-label={t('Move {title} later', { title: item.title })}
                      title={t('Move later in queue')}
                      onClick={() => playback.moveLineupTrack(item.trackId, 1)}
                    >
                      <ArrowDown size={16} />
                    </button>
                    <button
                      type='button'
                      aria-label={t('Remove {title} from queue', { title: item.title })}
                      title={t('Remove from queue')}
                      onClick={() => playback.removeFromLineup(item.trackId)}
                    >
                      <X size={16} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ol>
          {isHost && (
            <div className='host-lineup-actions'>
              <button
                type='button'
                className='secondary-action'
                onClick={() => {
                  onPlayNext?.();
                  playback.skip('next');
                }}
              >
                <SkipForward size={16} /> {t('Play next')}
              </button>
              <button type='button' className='quiet-action' onClick={playback.clearLineup}>
                <Trash2 size={16} /> {t('Clear queue')}
              </button>
            </div>
          )}
        </>
      ) : (
        <p>{isHost ? t('Choose what the room will hear after this track.') : t('The host has not chosen another track yet.')}</p>
      )}
      {isHost && (
        <RoomTrackSearch
          tracks={available}
          query={query}
          onQueryChange={setQuery}
          label={t('Find a track to add next')}
          action='Add to queue'
          disabled={session.socketStatus !== 'online' || lineup.length >= ROOM_LINEUP_LIMIT}
          onPick={track => {
            playback.addToLineup(track);
            setQuery('');
          }}
        />
      )}
    </details>
  );
}
