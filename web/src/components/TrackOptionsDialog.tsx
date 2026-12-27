import { useCatalogCopy, localizedListeningTerms } from '../i18n/catalog';
import { useDiscoveryCopy, localizedPresence } from '../i18n/discovery';
import { useState } from 'react';
import { ReleaseDetailsDialog } from './ReleaseDetailsDialog';
import { Headphones, Info, Radio, X } from 'lucide-react';
import type { CatalogTrack } from '../shared/types';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { FavoriteButton, useFavorites } from '../features/catalog/Favorites';
import type { ListeningTerms } from '../features/catalog/listeningTerms';
import { ListeningNowPlaying } from './ListeningNowPlaying';
import { normalizeDisplayText } from '../shared/utils/format';
import { Dialog } from './Dialog';
import { CoverImage } from './CoverImage';
import { ArtistDonationButton } from './ArtistDonationButton';

type Props = {
  track: CatalogTrack;
  catalog: CatalogTrack[];
  rooms: LiveRoom[];
  inRoom: boolean;
  guest: boolean;
  terms: ListeningTerms;
  listening: boolean;
  onRefresh: () => Promise<unknown>;
  symbol: string;
  onClose: () => void;
  onListen: () => void;
  onRoom: () => void;
  onJoin: (id: string) => void;
};

export function TrackOptionsDialog({
  track,
  catalog,
  rooms,
  terms: sourceTerms,
  symbol,
  inRoom,
  guest,
  listening,
  onRefresh,
  onClose,
  onListen,
  onRoom,
  onJoin
}: Props) {
  const t = useCatalogCopy();
  const terms = localizedListeningTerms(t, sourceTerms);
  const discovery = useDiscoveryCopy();
  const favorites = useFavorites();
  const [details, setDetails] = useState(false);
  const [refresh, setRefresh] = useState<'idle' | 'checking' | 'checked'>('idle');
  const checkTerms = async () => {
    setRefresh('checking');
    try {
      await onRefresh();
    } finally {
      setRefresh('checked');
    }
  };
  if (details)
    return (
      <ReleaseDetailsDialog track={track} termsKnown={terms.status === 'known'} ownRelease={terms.ownRelease} nativePaymentSymbol={symbol} onClose={onClose} />
    );
  const retryMessage = !guest && terms.status === 'unconfirmed' ? t('Terms are still unavailable. No payment was sent.') : undefined;
  const termsText = terms.status === 'known' && !terms.paymentRecorded && !terms.ownRelease ? t('Solo listening') + ' · ' + terms.short : terms.description;
  const onAbout = () => setDetails(true);
  const title = normalizeDisplayText(track.title);
  const artist = normalizeDisplayText(track.artist);
  // Public beacons have no release ID. Never attribute an ambiguous title to a release.
  const matches = (item: { title: string; artist: string }) => normalizeDisplayText(item.title) === title && normalizeDisplayText(item.artist) === artist;
  const live = catalog.filter(matches).length === 1 ? rooms.filter(room => !room.unavailable && matches(room)) : [];
  return (
    <ArtistDonationButton
      track={track}
      renderTrigger={support => (
        <Dialog historyDismiss labelledBy='track-options-title' className='track-options' onClose={onClose}>
          <button type='button' className='library-close' aria-label={t('Close options')} onClick={onClose}>
            <X size={20} />
          </button>
          <div className='options-content'>
            <div className='options-identity'>
              <CoverImage className='options-art' src={track.imageRef} alt='' fallbackLabel={title} sizes='160px' />
              <div>
                <h2 id='track-options-title'>{title}</h2>
                <p>{artist}</p>
              </div>
            </div>
            <div className='options-terms'>
              <div role='status' data-retry={retryMessage}>
                <strong>{retryMessage && refresh === 'checked' ? retryMessage : termsText}</strong>
              </div>
              <button type='button' className='options-about' onClick={onAbout}>
                <Info size={16} aria-hidden='true' />
                {t('Track info')}
              </button>
            </div>
            {guest ? (
              <button type='button' className='primary-action' onClick={onListen}>
                {t('View solo options')}
              </button>
            ) : terms.status === 'unconfirmed' ? (
              <button type='button' className='primary-action' disabled={refresh === 'checking'} onClick={() => void checkTerms()}>
                {refresh === 'checking' ? t('Checking the artist’s terms…') : t('Check current terms')}
              </button>
            ) : inRoom && !terms.canPlay ? (
              <p>{t('You need your own access to play this in your room.')}</p>
            ) : (
              terms.status !== 'unavailable' && (
                <>
                  {listening && !terms.canPlay && <p>{t('Opening this track stops the music playing now. No payment is sent.')}</p>}
                  <button type='button' className='primary-action' onClick={onListen}>
                    <Headphones size={18} aria-hidden='true' />
                    {terms.canPlay
                      ? inRoom
                        ? t('Play in your room')
                        : t('Listen solo')
                      : terms.status === 'retry'
                        ? t('Retry in player')
                        : t('Open in player')}
                  </button>
                </>
              )
            )}
            <div className='options-actions'>
              <FavoriteButton track={track} />
              {support}
              <button type='button' onClick={onRoom}>
                <Radio size={18} />
                {inRoom ? t('My room') : t('Open a room')}
              </button>
            </div>
            {favorites?.temporary && <small role='status'>{t('Favorites only last until you reload this page.')}</small>}
            {live.length > 0 && (
              <section>
                <h3>{t('Rooms playing this title')}</h3>
                {live.map(room => (
                  <button type='button' className='library-result' key={room.roomId} onClick={() => onJoin(room.roomId)}>
                    <Headphones size={17} />
                    <span>
                      {room.name}
                      <small>
                        {room.host} · {localizedPresence(discovery, room.presenceLabel)}
                      </small>
                    </span>
                    {inRoom ? t('Switch') : t('Join')}
                  </button>
                ))}
              </section>
            )}
          </div>
          <ListeningNowPlaying />
        </Dialog>
      )}
    />
  );
}
