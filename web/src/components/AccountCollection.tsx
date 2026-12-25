import { useCatalogCopy } from '../i18n/catalog';
import { ArrowRight, ChevronRight, ExternalLink, Music2, Users } from 'lucide-react';
import { useCatalogContext, useNavigation } from '../app/providers';
import type { CatalogTrack } from '../shared/types';
import { getBlockscoutAddressUrl } from '../shared/utils/explorer';
import { shortenAddress } from '../shared/utils/format';
import { CoverImage } from './CoverImage';

export function AccountCollection({ onInspect }: { onInspect: (track: CatalogTrack) => void }) {
  const t = useCatalogCopy();
  const {
    collection: { paidTracks, supportedArtists },
    catalogAccessByTrackId
  } = useCatalogContext();
  const { navigateToView, openArtistProfile } = useNavigation();
  const accounts = supportedArtists.filter(artist => artist.artistAddress);

  return (
    <section className='you-panel account-dashboard' aria-labelledby='account-dashboard-title'>
      <div className='account-dashboard-head'>
        <span className='you-panel-icon'>
          <Music2 size={18} aria-hidden='true' />
        </span>
        <div>
          <h3 id='account-dashboard-title' tabIndex={-1}>
            {t('Your collection')}
          </h3>
          {paidTracks.length ? (
            <div className='account-summary' aria-label={t('Music summary')}>
              <span>
                <strong className='tnum'>{paidTracks.length}</strong> {t(paidTracks.length === 1 ? 'paid track' : 'paid tracks')}
              </span>
              <span>
                <strong className='tnum'>{supportedArtists.length}</strong> {t(supportedArtists.length === 1 ? 'artist' : 'artists')}
              </span>
            </div>
          ) : (
            <p>{t('Tracks you pay for will appear here.')}</p>
          )}
        </div>
      </div>

      {!paidTracks.length ? (
        <button type='button' className='text-action' onClick={() => navigateToView('listen')}>
          {t('Explore music')} <ArrowRight size={16} />
        </button>
      ) : (
        <div className='account-detail-grid'>
          <section className='account-detail-section' id='account-unlocked-tracks' aria-labelledby='account-unlocked-title'>
            <div className='account-detail-title'>
              <Music2 size={16} aria-hidden='true' />
              <h4 id='account-unlocked-title'>{t('Tracks you paid for')}</h4>
            </div>
            <div className='account-detail-list'>
              {paidTracks.map(track => (
                <button key={track.id} type='button' className='account-detail-row' aria-haspopup='dialog' onClick={() => onInspect(track)}>
                  <CoverImage className='collection-cover' src={track.imageRef} alt='' fallbackLabel={track.title} sizes='48px' />
                  <span>
                    <strong dir='auto'>{track.title}</strong>
                    <small dir='auto'>{track.artist}</small>
                    <span className='support-record-label' data-verified={catalogAccessByTrackId[track.id] === true || undefined}>
                      {catalogAccessByTrackId[track.id] === true ? t('Access verified') : t('Access not verified')}
                    </span>
                  </span>
                  <ChevronRight size={18} aria-hidden='true' />
                </button>
              ))}
            </div>
          </section>
          <section className='account-detail-section' id='account-artists-backed' aria-labelledby='account-artists-title'>
            <div className='account-detail-title'>
              <Users size={16} aria-hidden='true' />
              <h4 id='account-artists-title'>{t('Artists in your collection')}</h4>
            </div>
            <div className='account-detail-list'>
              {supportedArtists.map(({ trackId, artist, trackCount }) => (
                <button
                  key={trackId}
                  className='account-detail-row'
                  type='button'
                  data-artist-track={trackId}
                  onClick={() => openArtistProfile(artist, trackId)}
                >
                  <span>
                    <strong dir='auto'>{artist}</strong>
                    <small>
                      {trackCount} {t(trackCount === 1 ? 'paid track' : 'paid tracks')}
                    </small>
                  </span>
                  <ChevronRight size={18} aria-hidden='true' />
                </button>
              ))}
            </div>
            {accounts.length > 0 && (
              <details className='collection-accounts'>
                <summary>{t('Artist addresses')}</summary>
                {accounts.map(
                  ({ trackId, artist, artistAddress }) =>
                    artistAddress && (
                      <a
                        key={trackId}
                        href={getBlockscoutAddressUrl(artistAddress)}
                        target='_blank'
                        rel='noreferrer'
                        aria-label={t('Open {artist} on Blockscout · {address}', { artist, address: shortenAddress(artistAddress) })}
                      >
                        <bdi>{artist}</bdi>
                        <code>{shortenAddress(artistAddress)}</code>
                        <ExternalLink size={15} aria-hidden='true' />
                      </a>
                    )
                )}
              </details>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
