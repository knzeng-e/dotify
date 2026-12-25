import { localizedListeningTerms, useCatalogCopy } from '../i18n/catalog';
import { useConversationCopy } from '../i18n/conversation';
import { X } from 'lucide-react';
import { CoverImage } from './CoverImage';
import { ListeningSheet } from './ListeningSheet';
import { FavoriteButton } from '../features/catalog/Favorites';
import type { ListeningTerms } from '../features/catalog/listeningTerms';
import { ListeningNowPlaying } from './ListeningNowPlaying';
import type { CatalogTrack } from '../shared/types';

export function RoomReleaseDialog({
  track,
  hostName,
  terms,
  onClose,
  onLeaveAndOpen
}: {
  track: CatalogTrack;
  hostName: string | null;
  terms: ListeningTerms;
  onClose: () => void;
  onLeaveAndOpen: () => void;
}) {
  const t = useConversationCopy();
  const catalogCopy = useCatalogCopy();
  const localizedTerms = localizedListeningTerms(catalogCopy, terms);
  return (
    <ListeningSheet
      listeningAnchor={<ListeningNowPlaying />}
      className='room-release-sheet'
      labelledBy='room-release-title'
      describedBy='room-release-context'
      onClose={onClose}
      handleLabel={t('Collapse release details')}
    >
      {close => (
        <>
          <div className='modal-header'>
            <span className='modal-eyebrow'>{t('Release details')}</span>
            <button className='modal-close' type='button' onClick={close} aria-label={t('Close release details')}>
              <X size={18} />
            </button>
          </div>
          <div className='room-release-preview'>
            <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} />
            <div>
              <h2 id='room-release-title'>{track.title}</h2>
              <p>{track.artist}</p>
              <p className='room-release-terms'>{localizedTerms.status === 'known' ? localizedTerms.short : localizedTerms.description}</p>
            </div>
          </div>
          <FavoriteButton track={track} />
          {track.description && <p className='room-release-description'>{track.description}</p>}
          <p id='room-release-context' className='room-release-description'>
            {hostName ? t('You’re in {host}’s room.', { host: hostName }) : t('You’re in the room.')}{' '}
            {t('Leave the room to open this release on your own. Saving keeps a bookmark only.')}
          </p>
          <div className='modal-actions'>
            <button className='secondary-action' type='button' onClick={close}>
              {t('Stay in room')}
            </button>
            <button className='primary-action' type='button' onClick={onLeaveAndOpen}>
              {t('Leave and open release')}
            </button>
          </div>
        </>
      )}
    </ListeningSheet>
  );
}
