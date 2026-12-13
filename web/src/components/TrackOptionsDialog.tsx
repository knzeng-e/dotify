import { useState } from 'react';
import { ReleaseDetailsDialog } from './ReleaseDetailsDialog';
import { Headphones, Info, Radio, X } from 'lucide-react';
import type { CatalogTrack } from '../shared/types';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { FavoriteButton, useFavorites } from '../features/catalog/Favorites';
import { catalogAccessShortLabel, normalizeDisplayText } from '../shared/utils/format';
import { Dialog } from './Dialog';
import { CoverImage } from './CoverImage';
import { ArtistDonationButton } from './ArtistDonationButton';

type Props = {
  track: CatalogTrack;
  catalog: CatalogTrack[];
  rooms: LiveRoom[];
  inRoom: boolean;
  guest: boolean;
  access: boolean;
  symbol: string;
  onClose: () => void;
  onListen: () => void;
  onRoom: () => void;
  onJoin: (id: string) => void;
};

export function TrackOptionsDialog({ track, catalog, rooms, access, symbol, inRoom, guest, onClose, onListen, onRoom, onJoin }: Props) {
  const favorites = useFavorites();
  const [details, setDetails] = useState(false);
  if (details) return <ReleaseDetailsDialog track={track} nativePaymentSymbol={symbol} onClose={onClose} />;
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
          <button type='button' className='library-close' aria-label='Close options' onClick={onClose}>
            <X size={20} />
          </button>
          <CoverImage className='options-art' src={track.imageRef} alt='' fallbackLabel={title} sizes='160px' />
          <h2 id='track-options-title'>{title}</h2>
          <p>{artist}</p>
          <button type='button' className='options-about' onClick={onAbout}>
            <Info size={15} />
            {catalogAccessShortLabel(track, access, symbol)} · About this release
          </button>
          <button type='button' className='primary-action' onClick={inRoom && !guest && !access ? onAbout : onListen}>
            <Headphones size={18} />
            {guest || !access ? 'View listening options' : inRoom ? 'Play in your room' : 'Listen solo'}
          </button>
          <div className='options-actions'>
            <FavoriteButton track={track} />
            {support}
            <button type='button' onClick={onRoom}>
              <Radio size={18} />
              {inRoom ? 'My room' : 'Open a room'}
            </button>
          </div>
          {favorites?.temporary && <small role='status'>Favorites only last until you reload this page.</small>}
          {live.length > 0 && (
            <section>
              <h3>Rooms playing this title</h3>
              {live.map(room => (
                <button type='button' className='library-result' key={room.roomId} onClick={() => onJoin(room.roomId)}>
                  <Headphones size={17} />
                  <span>
                    {room.name}
                    <small>
                      {room.host} · {room.presenceLabel}
                    </small>
                  </span>
                  {inRoom ? 'Switch' : 'Join'}
                </button>
              ))}
            </section>
          )}
        </Dialog>
      )}
    />
  );
}
