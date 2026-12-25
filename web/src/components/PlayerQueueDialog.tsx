import { useCatalogCopy, localizedListeningTerms } from '../i18n/catalog';
import { ArrowRight, Play, X } from 'lucide-react';
import { useCatalogContext, usePlaybackContext } from '../app/providers';
import { listeningTerms } from '../features/catalog/listeningTerms';
import { DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET } from '../features/payments/paymentModel';
import { CoverImage } from './CoverImage';
import { ListeningNowPlaying } from './ListeningNowPlaying';
import { ListeningSheet } from './ListeningSheet';

// This is the controller's next selection, not a separate queue or autoplay
// policy. Opening any release still uses the normal access-checked path.
export function PlayerQueueDialog({ onClose }: { onClose: () => void }) {
  const t = useCatalogCopy();
  const catalog = useCatalogContext();
  const { playback, openTrack } = usePlaybackContext();
  const { nativeRuntimePaymentAsset, freshTerms, catalogAccessByTrackId, catalogPaidAccessByTrackId, artistReleaseIds } = catalog;
  const symbol = nativeRuntimePaymentAsset === DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET ? '' : nativeRuntimePaymentAsset.symbol;
  const next = playback.repeatEnabled ? undefined : catalog.catalogTracks.find(track => track.id === playback.nextTrackId);
  const current = catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId);
  const tracks = catalog.catalogTracks.filter(track => track.id !== current?.id && track.id !== next?.id);
  const choices = next ? [next, ...tracks] : tracks;
  return (
    <ListeningSheet
      listeningAnchor={<ListeningNowPlaying />}
      labelledBy='player-queue-title'
      className='player-queue-dialog'
      onClose={onClose}
      handleLabel={t('Collapse queue')}
    >
      {(close, closing) => (
        <>
          <div className='modal-header'>
            <h2 id='player-queue-title'>{t('Queue')}</h2>
            <button className='modal-close' type='button' onClick={close} aria-label={t('Close queue')}>
              <X size={18} />
            </button>
          </div>
          <ul className='player-queue-list'>
            {choices.map((track, index) => {
              const action = localizedListeningTerms(
                t,
                listeningTerms(
                  track,
                  catalogAccessByTrackId,
                  symbol,
                  freshTerms === true || freshTerms.has(track.id),
                  false,
                  catalogPaidAccessByTrackId[track.id],
                  artistReleaseIds.has(track.id)
                )
              );
              const order = track.id === next?.id ? (playback.shuffleEnabled ? t('Next shuffled track') : t('Up next')) : null;
              const label = [order, action.ownRelease && action.short].filter(Boolean).join(' · ');
              return (
                <li key={track.id}>
                  {index === (next ? 1 : 0) && <h3>{t('More music')}</h3>}
                  <button
                    type='button'
                    onClick={() => {
                      if (closing) return;
                      onClose();
                      openTrack(track);
                    }}
                    onPointerEnter={() => catalog.prefetchTrackAudio(track)}
                    onPointerDown={() => catalog.prefetchTrackAudio(track)}
                    onFocus={() => catalog.prefetchTrackAudio(track)}
                    aria-label={t('Open {title}, {access}', { title: track.title, access: action.description })}
                  >
                    <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} sizes='48px' />
                    <span>
                      {label && <small>{label}</small>}
                      <strong>{track.title}</strong>
                      <span>{track.artist}</span>
                    </span>
                    {action.canPlay ? <Play size={18} aria-hidden='true' /> : <ArrowRight size={18} aria-hidden='true' />}
                  </button>
                </li>
              );
            })}
          </ul>
          {!choices.length && <p>{t('No other tracks available.')}</p>}
        </>
      )}
    </ListeningSheet>
  );
}
