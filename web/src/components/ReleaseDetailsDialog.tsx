import { useCatalogCopy, splitLabel } from '../i18n/catalog';
import { pilotEnabled } from '../features/artist-month/mode';
import { ArrowUpRight, Coins, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ListeningNowPlaying } from './ListeningNowPlaying';
import { ListeningSheet } from './ListeningSheet';
import { CoverImage } from './CoverImage';
import { buildClassicAccessReceipt } from '../features/access/accessPromise';
import { releaseCreditRoleLabel, releaseDateLabel, releaseKindLabel } from '../features/catalog/releaseMetadata';
import { nativeRuntimeAmountLabel } from '../features/payments/paymentModel';
import { fetchTrackManifest, type DotifyTrackManifest } from '../services/pinata';
import type { CatalogTrack, TrackInfo } from '../shared/types';

function durationLabel(seconds: number | undefined): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const rounded = Math.round(seconds);
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')}`;
}

export function ReleaseDetailsDialog({
  track,
  nativePaymentSymbol,
  onClose,
  termsKnown,
  ownRelease = false,
  roomContext = false,
  onOpenArtist
}: {
  track: CatalogTrack | TrackInfo;
  nativePaymentSymbol: string;
  onClose: () => void;
  termsKnown: boolean;
  ownRelease?: boolean;
  roomContext?: boolean;
  onOpenArtist?: () => void;
}) {
  const t = useCatalogCopy();
  const release = 'id' in track ? track : null;
  const [metadata, setMetadata] = useState<{
    ref: string | undefined;
    manifest: DotifyTrackManifest | null;
    state: 'loading' | 'ready' | 'unavailable';
  }>({ ref: track.metadataRef, manifest: null, state: track.metadataRef ? 'loading' : 'unavailable' });
  const manifest = metadata.ref === track.metadataRef ? metadata.manifest : null;
  const metadataState = metadata.ref === track.metadataRef ? metadata.state : track.metadataRef ? 'loading' : 'unavailable';
  const editorial = manifest?.editorial ?? null;
  const story = track.description || manifest?.track.description;
  const duration = durationLabel(manifest?.track.durationSeconds ?? track.duration);
  const access = !termsKnown
    ? t('Listening terms not confirmed')
    : release?.active === false
      ? t('Release unavailable')
      : track.accessMode === 'classic'
        ? pilotEnabled
          ? t('Single purchase · see the artist’s offer')
          : track.priceDot
            ? nativeRuntimeAmountLabel(track.priceDot, { symbol: nativePaymentSymbol })
            : t('Listening price unavailable')
        : track.accessMode === 'free'
          ? t('Free for everyone')
          : track.accessMode === 'subscription'
            ? t('Artist subscription')
            : track.accessMode !== 'human-free'
              ? t('Listening terms unavailable')
              : track.personhoodLevel === 'DIM2'
                ? t('Free with extended human verification')
                : t('Free with basic human verification');

  useEffect(() => {
    if (!track.metadataRef) {
      setMetadata({ ref: track.metadataRef, manifest: null, state: 'unavailable' });
      return;
    }
    const controller = new AbortController();
    const ref = track.metadataRef;
    setMetadata({ ref, manifest: null, state: 'loading' });
    void fetchTrackManifest(track.metadataRef, { signal: controller.signal })
      .then(next => {
        if (controller.signal.aborted) return;
        setMetadata({ ref, manifest: next, state: 'ready' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setMetadata({ ref, manifest: null, state: 'unavailable' });
      });
    return () => controller.abort();
  }, [track.metadataRef]);

  const releaseFacts = editorial
    ? ([
        editorial.projectTitle ? { label: editorial.releaseKind === 'ep-track' ? 'EP' : t('Album / project'), value: editorial.projectTitle } : null,
        editorial.genres.length ? { label: t('Genres'), value: editorial.genres.join(' · ') } : null,
        editorial.languages.length ? { label: t('Languages'), value: editorial.languages.join(' · ') } : null,
        editorial.version ? { label: 'Version', value: editorial.version } : null,
        editorial.label ? { label: t('Label'), value: editorial.label } : null,
        editorial.productionLocation ? { label: t('Recorded / produced in'), value: editorial.productionLocation } : null,
        duration ? { label: t('Duration'), value: duration } : null
      ].filter(Boolean) as Array<{ label: string; value: string }>)
    : duration
      ? [{ label: t('Duration'), value: duration }]
      : [];

  return (
    <ListeningSheet
      listeningAnchor={<ListeningNowPlaying />}
      className='release-details-dialog'
      labelledBy='release-details-title'
      onClose={onClose}
      handleLabel={t('Collapse release details')}
    >
      {(close, _closing, dismissThen) => (
        <>
          <div className='modal-header release-details-header'>
            <div>
              <span className='sr-only' id='release-details-title'>
                {t('About this release')}
              </span>
              <span className='release-details-kicker'>{roomContext ? t('Discovered together') : t('Behind the music')}</span>
              <h2>{track.title}</h2>
            </div>
            <button className='modal-close' type='button' onClick={close} aria-label={t('Close release details')}>
              <X size={18} />
            </button>
          </div>

          <div className='release-details-hero'>
            <CoverImage src={track.imageRef} alt={t('Cover of {title}', { title: track.title })} fallbackLabel={track.title} />
            <div className='release-details-identity'>
              <p className='release-details-artist'>{track.artist}</p>
              {onOpenArtist && track.artist && (
                <button type='button' className='release-artist-discovery' onClick={() => dismissThen(onOpenArtist)}>
                  <span>{t('Explore this artist')}</span>
                  <ArrowUpRight size={18} aria-hidden='true' />
                </button>
              )}
              <div className='release-details-chips'>
                {editorial && <span>{t.known(releaseKindLabel(editorial.releaseKind))}</span>}
                {editorial?.releaseDate && <span>{releaseDateLabel(editorial.releaseDate, t.locale)}</span>}
                {editorial?.explicitContent && <span>{t('Explicit')}</span>}
              </div>
            </div>
          </div>

          {roomContext && (
            <p className='release-metadata-status'>
              {t('You’re still listening in the room.')}{' '}
              {release && termsKnown
                ? t('Explore without interrupting the music.')
                : t('The host shared these details. The artist’s solo listening terms could not be confirmed.')}
            </p>
          )}

          {story && (
            <section className='release-details-section release-story-section'>
              <h3>{t('About this track')}</h3>
              <p className='release-story'>{story}</p>
            </section>
          )}

          {releaseFacts.length > 0 && (
            <section className='release-details-section'>
              <h3>{t('Release details')}</h3>
              <dl className='release-editorial-facts'>
                {releaseFacts.map(fact => (
                  <div key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}

          {editorial?.credits.length ? (
            <section className='release-details-section'>
              <div className='release-section-heading'>
                <h3>{t('Credits')}</h3>
                <span>{t('Provided by the artist')}</span>
              </div>
              <ul className='release-credits-list'>
                {editorial.credits.map((credit, index) => (
                  <li key={`${credit.name}-${credit.role}-${index}`}>
                    <span>{credit.name}</span>
                    <small>{t.known(releaseCreditRoleLabel(credit.role))}</small>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {editorial && (editorial.copyrightNotice || editorial.masterNotice || editorial.isrc) && (
            <section className='release-details-section release-notices'>
              <h3>{t('Release notices')}</h3>
              {editorial.copyrightNotice && <p>{editorial.copyrightNotice}</p>}
              {editorial.masterNotice && <p>{editorial.masterNotice}</p>}
              {editorial.isrc && (
                <p>
                  <strong>ISRC</strong> {editorial.isrc}
                </p>
              )}
            </section>
          )}

          {metadataState === 'loading' && (
            <p className='release-metadata-status' role='status'>
              {t('Loading the artist’s release details…')}
            </p>
          )}
          {metadataState === 'unavailable' && track.metadataRef && <p className='release-metadata-status'>{t('Additional release details could not load.')}</p>}

          <details className='release-listening-section'>
            <summary>{t('Listening & support')}</summary>
            <div className='release-listening-content'>
              <p className='release-access-summary'>
                {termsKnown && track.accessMode === 'classic' && release?.active !== false ? (
                  <Coins size={18} aria-hidden='true' />
                ) : (
                  <ShieldCheck size={18} aria-hidden='true' />
                )}
                {ownRelease ? (
                  <span>{termsKnown && track.accessMode === 'classic' ? t('Public price') : t('Public listening terms')} · </span>
                ) : (
                  <span className='sr-only'>
                    {t(termsKnown && track.accessMode === 'classic' ? 'Listening price' : 'Listening access')}
                    {': '}
                  </span>
                )}
                <span>{access}</span>
              </p>
              <dl className='transaction-facts'>
                <div>
                  <dt>{t('Solo listening')}</dt>
                  <dd>{ownRelease && release?.active ? t('Your release · No payment required') : access}</dd>
                </div>
                <div>
                  <dt>{t('In a room')}</dt>
                  <dd>{t('The host unlocks the track. Guests listen without an account.')}</dd>
                </div>
              </dl>
              <p>{t('Listening access does not transfer copyright or permission to redistribute the recording.')}</p>
              {termsKnown && track.accessMode === 'classic' && (
                <div>
                  <h4>{t('Where an access payment goes')}</h4>
                  {release && release.royaltySplits.length ? (
                    <ul className='release-payment-splits'>
                      {buildClassicAccessReceipt(release, { symbol: nativePaymentSymbol }).recipients.map((recipient, index) => (
                        <li key={`${recipient.label}-${index}`}>
                          <span>{splitLabel(t, recipient.label, track.artist)}</span>
                          <strong>{recipient.value}</strong>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>{t('Payment recipients are shown in the confirmed quote before payment.')}</p>
                  )}
                  <p>{t('Tips are voluntary and do not unlock listening.')}</p>
                </div>
              )}
            </div>
          </details>

          <details className='release-provenance'>
            <summary>{t('Release records')}</summary>
            <p>{t('Technical catalog references. Artist-entered credits are declarations, not independent proof of copyright ownership.')}</p>
            <dl className='transaction-facts'>
              <div>
                <dt>{t('Content hash')}</dt>
                <dd>
                  <code>{track.hash}</code>
                </dd>
              </div>
              {track.metadataRef && (
                <div>
                  <dt>{t('Metadata')}</dt>
                  <dd>
                    <code>{track.metadataRef}</code>
                  </dd>
                </div>
              )}
              {release?.artistAddress && (
                <div>
                  <dt>{t('Artist account')}</dt>
                  <dd>
                    <code>{release.artistAddress}</code>
                  </dd>
                </div>
              )}
              {release?.registeredAtBlock !== undefined && (
                <div>
                  <dt>{t('Registered block')}</dt>
                  <dd>{release.registeredAtBlock}</dd>
                </div>
              )}
              {release?.txHash && (
                <div>
                  <dt>Transaction</dt>
                  <dd>
                    <code>{release.txHash}</code>
                  </dd>
                </div>
              )}
              {release?.royaltySplits.map((split, index) => (
                <div key={`${split.recipient}-${index}`}>
                  <dt>{splitLabel(t, split.label, track.artist) || t('Recipient')}</dt>
                  <dd>
                    <code>{split.recipient}</code>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      )}
    </ListeningSheet>
  );
}
