import { localizedPresence, useDiscoveryCopy } from '../i18n/discovery';
import { localizedListeningTerms, useCatalogCopy } from '../i18n/catalog';
import { useAppCopy } from '../i18n/app';
import { useEffect, useState } from 'react';
import { Headphones, Music2, UserRound, X } from 'lucide-react';
import { normalizeCatalogText, searchCatalog } from '../features/catalog/searchCatalog';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import type { CatalogTrack } from '../shared/types';
import { MusicSearchField } from '../shared/ui/MusicSearchField';
import { Dialog } from './Dialog';

export function useDiscoverySearch(enabled: boolean) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    function shortcut(event: KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest('input,textarea,select'))) return;
      event.preventDefault();
      setOpen(true);
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [enabled]);
  return { open: enabled && open, setOpen };
}

export function DiscoverySearch({
  terms,
  rooms,
  tracks,
  onJoin,
  onTrack,
  onArtist,
  onClose
}: {
  terms: import('../features/catalog/listeningTerms').CatalogTerms;
  rooms: LiveRoom[];
  tracks: CatalogTrack[];
  onJoin: (id: string) => void;
  onTrack: (track: CatalogTrack) => void;
  onArtist: (name: string, trackId?: string) => void;
  onClose: () => void;
}) {
  const t = useAppCopy();
  const catalogCopy = useCatalogCopy();
  const discovery = useDiscoveryCopy();
  const [query, setQuery] = useState('');
  const term = normalizeCatalogText(query);
  const hits = searchCatalog(tracks, query);
  const artists = Array.from(new Map(hits.map(item => [item.artistAddress?.toLowerCase() ?? item.artist, item])).values()).filter(item =>
    normalizeCatalogText(item.artist).includes(term)
  );
  const live = rooms.filter(room => normalizeCatalogText([room.name, room.host, room.title, room.artist].join(' ')).includes(term));
  return (
    <Dialog historyDismiss labelledBy='discovery-search-title' onClose={onClose} className='discovery-search'>
      <h2 id='discovery-search-title'>{t('Search')}</h2>
      <MusicSearchField label={t('Find a room, track or artist')} placeholder='' clearLabel={t('Clear search')} value={query} onChange={setQuery} />
      <button className='library-close' type='button' onClick={onClose} aria-label={t('Close search')}>
        <X size={20} />
      </button>
      {!term ? (
        <p>{t('Search live rooms, music and artists.')}</p>
      ) : (
        <>
          {live.length > 0 && (
            <section>
              <h3>{t('Live rooms')}</h3>
              {live.map(room => (
                <button
                  className='library-result'
                  key={room.roomId}
                  type='button'
                  disabled={!!room.unavailable}
                  onClick={() => {
                    onClose();
                    onJoin(room.roomId);
                  }}
                >
                  <Headphones size={18} />
                  <span>
                    {room.name}
                    <small>
                      {room.host} · {room.unavailable ? discovery.known(room.unavailable) : localizedPresence(discovery, room.presenceLabel)}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          )}
          {artists.length > 0 && (
            <section>
              <h3>{t('Artists')}</h3>
              {artists.map(({ artist, id, artistAddress }) => (
                <button
                  className='library-result'
                  type='button'
                  key={id}
                  onClick={() => {
                    onClose();
                    onArtist(artist, id);
                  }}
                >
                  <UserRound size={18} />
                  {artist}
                  {artistAddress && artists.some(other => other.artist === artist && other.id !== id) && (
                    <small>
                      {artistAddress.slice(0, 8)}…{artistAddress.slice(-4)}
                    </small>
                  )}
                </button>
              ))}
            </section>
          )}
          {hits.length > 0 && (
            <section>
              <h3>{t('Tracks')}</h3>
              {hits.map(track => (
                <button
                  className='library-result'
                  key={track.id}
                  type='button'
                  aria-label={t('Options for {title} by {name}, {terms}', {
                    title: track.title,
                    name: track.artist,
                    terms: localizedListeningTerms(catalogCopy, terms[track.id]).description
                  })}
                  aria-haspopup='dialog'
                  onClick={() => {
                    onClose();
                    onTrack(track);
                  }}
                >
                  <Music2 size={18} />
                  <span>
                    {track.title}
                    <small>
                      {track.artist} · {localizedListeningTerms(catalogCopy, terms[track.id]).short}
                    </small>
                  </span>
                </button>
              ))}
            </section>
          )}
          {!hits.length && !live.length && <p role='status'>{t('No matches. Try a room name, a track or an artist.')}</p>}
        </>
      )}
    </Dialog>
  );
}
