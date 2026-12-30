import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import { ReleaseAccessEditor } from './ReleaseAccessEditor';
import { conservationEnabled, TrackConservation } from './TrackConservation';
import { MusicSearchField } from '../../shared/ui/MusicSearchField';
import { searchCatalog } from '../../features/catalog/searchCatalog';
import { Fragment, useEffect, useState, useRef } from 'react';
import { Library, Play, Power, PowerOff, ShieldCheck, Pencil } from 'lucide-react';
import { RightsWorksheet } from './RightsWorksheet';
import { ReleaseMetadataEditor } from '../../components/ReleaseMetadataEditor';
import { CoverImage } from '../../components/CoverImage';
import { EndpointRow } from '../../shared/ui/EndpointRow';
import { PanelTitle } from '../../shared/ui/PanelTitle';
import { getBlockscoutAddressUrl } from '../../shared/utils/explorer';
import { formatWeiAsDot, shorten } from '../../shared/utils/format';
import type { EarningsHistoryState, ReleaseEarnings } from '../../features/artist-studio/earnings';
import { runtimeAddressFromTrackId } from '../../features/catalog/trackModel';
import { formatRoyaltyPercent } from '../../features/artist-studio/releaseForm';
import type { AccessMode, CatalogTrack, PersonhoodLevel } from '../../shared/types';

type ReleasesTabProps = {
  personhoodRehearsal?: boolean;
  mode?: 'releases' | 'rights';
  onManageRights?: () => void;
  artistTracks: CatalogTrack[];
  selectedReleaseId: string | null;
  onSelectRelease: (releaseId: string) => void;
  onOpenTrack: (track: CatalogTrack) => void;
  onUpdateReleaseAccessMode: (track: CatalogTrack, accessMode: AccessMode, priceDot: string, personhoodLevel: PersonhoodLevel) => void;
  onSetReleaseActive: (track: CatalogTrack, active: boolean) => void;
  releaseActionId: string | null;
  checkReleaseUpdate?: (trackId: string) => (() => void) | null;
  nativePaymentSymbol: string;
  earnings: ReleaseEarnings[];
  historyStatus: EarningsHistoryState;
  refreshing: boolean;
  onRefreshEarnings: () => void;
  /** Into orbit (Constellation phase C): id of a release that just landed on
   * chain while the console was open; its card plays a one-shot arrival. */
  arrivedReleaseId?: string | null;
};

function releaseDomId(trackId: string) {
  return trackId.replace(/[^a-zA-Z0-9_-]/g, '-');
}

export function ReleasesTab({
  personhoodRehearsal = false,
  mode = 'releases',
  onManageRights,
  artistTracks,
  selectedReleaseId,
  onSelectRelease,
  onOpenTrack,
  onUpdateReleaseAccessMode,
  onSetReleaseActive,
  releaseActionId,
  checkReleaseUpdate,
  nativePaymentSymbol,
  earnings,
  historyStatus,
  refreshing,
  onRefreshEarnings,
  arrivedReleaseId = null
}: ReleasesTabProps) {
  const t = useStudioCopy();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CatalogTrack | null>(null);
  const visibleTracks = searchCatalog(artistTracks, search);
  const selectedRelease = visibleTracks.find(track => track.id === selectedReleaseId) ?? visibleTracks[0] ?? null;
  const selectedEarnings = earnings.find(row => row.track.id === selectedRelease?.id);
  const runtimeAddress = selectedRelease ? runtimeAddressFromTrackId(selectedRelease) : null;
  const selectedDomId = selectedRelease ? releaseDomId(selectedRelease.id) : 'empty';
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 700px)').matches);
  const selectedTab = useRef<HTMLButtonElement>(null);
  const detail = useRef<HTMLElement>(null);
  const focusRights = useRef(false);
  useEffect(() => {
    if (mode !== 'rights' || !focusRights.current) return;
    focusRights.current = false;
    const panel = detail.current;
    if (!panel) return;
    const field = panel.querySelector<HTMLSelectElement>('.release-access-editor select:enabled');
    (field ?? panel).focus({ preventScroll: true });
    (field ?? panel).scrollIntoView({ block: 'nearest' });
  }, [mode]);
  useEffect(() => {
    const media = matchMedia('(max-width: 700px)');
    const resize = () => setCompact(media.matches);
    media.addEventListener('change', resize);
    return () => media.removeEventListener('change', resize);
  }, []);
  useEffect(() => {
    if (!compact || !selectedTab.current) return;
    const button = selectedTab.current;
    const rail = button.parentElement;
    if (!rail) return;
    // Scroll only the release strip. Switching a task must not move the page.
    const card = button.getBoundingClientRect();
    const bounds = rail.getBoundingClientRect();
    if (card.left < bounds.left || card.right > bounds.right) rail.scrollLeft += card.left - bounds.left;
  }, [compact, selectedRelease?.id, search]);

  const selectedReleaseActive = selectedRelease?.active !== false;
  const accessActionId = selectedRelease ? `${selectedRelease.id}:access` : '';
  const activeActionId = selectedRelease ? `${selectedRelease.id}:active` : '';
  const isAccessBusy = releaseActionId === accessActionId;
  const isActiveBusy = releaseActionId === activeActionId;
  const retryUpdate = selectedRelease && checkReleaseUpdate?.(selectedRelease.id);
  const isBusy = Boolean(releaseActionId || retryUpdate);

  return (
    <section className='content-grid releases-grid release-console-grid' data-task={mode}>
      <aside className='doc-panel releases-panel release-list-panel'>
        {editing && <ReleaseMetadataEditor key={editing.id} track={editing} onClose={() => setEditing(null)} />}
        <PanelTitle icon={Library} title={t('My tracks')} meta={search.trim() ? trackCountLabel(t, visibleTracks.length) : undefined} />
        {(artistTracks.length > 1 || search) && (
          <MusicSearchField label={t('Search tracks')} clearLabel={t('Clear track search')} value={search} onChange={setSearch} />
        )}
        <div
          className='release-tabs'
          role={visibleTracks.length ? 'tablist' : undefined}
          aria-label={visibleTracks.length ? t('Published tracks') : undefined}
          aria-orientation={visibleTracks.length ? (compact ? 'horizontal' : 'vertical') : undefined}
        >
          {visibleTracks.length > 0 ? (
            visibleTracks.map(track => {
              const selected = selectedRelease?.id === track.id;
              const tabId = `release-tab-${releaseDomId(track.id)}`;

              return (
                <button
                  className='release-tab'
                  ref={selected ? selectedTab : undefined}
                  type='button'
                  role='tab'
                  tabIndex={selected ? 0 : -1}
                  id={tabId}
                  aria-selected={selected}
                  aria-controls='release-detail-panel'
                  data-active={selected}
                  data-arrived={track.id === arrivedReleaseId}
                  key={track.id}
                  onClick={() => onSelectRelease(track.id)}
                  onKeyDown={event => {
                    const forward = compact ? 'ArrowRight' : 'ArrowDown';
                    if (![compact ? 'ArrowLeft' : 'ArrowUp', forward, 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const index = visibleTracks.findIndex(item => item.id === track.id);
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? visibleTracks.length - 1
                          : (index + (event.key === forward ? 1 : -1) + visibleTracks.length) % visibleTracks.length;
                    const destination = visibleTracks[next];
                    onSelectRelease(destination.id);
                    document.getElementById(`release-tab-${releaseDomId(destination.id)}`)?.focus();
                  }}
                >
                  <CoverImage src={track.imageRef} alt='' fallbackLabel={track.title} />
                  <span className='release-tab-copy'>
                    <strong>{track.title}</strong>
                  </span>
                  <span className='release-tab-access'>
                    {track.active === false
                      ? t('Inactive')
                      : track.accessMode === 'subscription'
                        ? t('Artist subscription')
                        : track.accessMode === 'classic'
                          ? `${t.decimal(track.priceDot)} ${nativePaymentSymbol}`
                          : track.accessMode === 'free'
                            ? t('Free')
                            : t('Polkadot verification')}
                  </span>
                </button>
              );
            })
          ) : (
            <div className='studio-empty' role='status'>
              {search ? t('No tracks match this search.') : t('Your first track will appear here.')}
            </div>
          )}
        </div>
      </aside>

      {selectedRelease && (
        <article
          ref={detail}
          tabIndex={-1}
          className='doc-panel release-focus-panel'
          id='release-detail-panel'
          role='tabpanel'
          aria-labelledby={`release-tab-${selectedDomId}`}
        >
          <div className='release-focus-hero'>
            <div className='release-focus-cover'>
              <CoverImage src={selectedRelease.imageRef} alt='' fallbackLabel={selectedRelease.title} />
            </div>
            <div className='release-focus-copy'>
              <span className='release-kicker'>{selectedReleaseActive ? t('Published track') : t('Inactive track')}</span>
              <h2>{selectedRelease.title}</h2>
              <p className='release-artist-line'>{selectedRelease.artist}</p>
              <div className='access-badges'>
                <span className='access-chip'>
                  {selectedRelease.accessMode === 'subscription'
                    ? t('Artist subscription')
                    : selectedRelease.accessMode === 'classic'
                      ? `${t.decimal(selectedRelease.priceDot)} ${nativePaymentSymbol}`
                      : selectedRelease.accessMode === 'free'
                        ? t('Free')
                        : t('Polkadot verification')}
                </span>
                <span className='access-chip' data-tone={selectedReleaseActive ? 'ready' : 'locked'}>
                  {selectedReleaseActive ? t('Active') : t('Inactive')}
                </span>
              </div>
            </div>
            {mode === 'releases' && selectedRelease.description && <p className='release-description'>{selectedRelease.description}</p>}
            {mode === 'releases' && (
              <div className='release-actions release-primary-actions'>
                <button className='secondary-action compact-action' type='button' onClick={() => setEditing(selectedRelease)} disabled={isBusy}>
                  <Pencil size={15} /> {t('Edit details')}
                </button>
                <button
                  className='secondary-action compact-action'
                  type='button'
                  onClick={() => onOpenTrack(selectedRelease)}
                  disabled={!selectedReleaseActive || isBusy}
                >
                  <Play size={15} fill='currentColor' />
                  {t('Open track')}
                </button>
                {onManageRights && (
                  <button
                    className='secondary-action compact-action'
                    type='button'
                    onClick={() => {
                      focusRights.current = true;
                      onManageRights();
                    }}
                  >
                    <ShieldCheck size={15} /> {t('Manage rights')}
                  </button>
                )}
              </div>
            )}
          </div>

          {retryUpdate && (
            <div className='release-split-note' role='status'>
              <p>{t('Update not yet confirmed. Check again to see the latest settings. No new signature is needed.')}</p>
              <button type='button' className='secondary-action compact-action' disabled={Boolean(releaseActionId)} onClick={retryUpdate}>
                {t('Check update')}
              </button>
            </div>
          )}

          {mode === 'releases' && (
            <div>
              {conservationEnabled && runtimeAddress && <TrackConservation runtime={runtimeAddress} hash={selectedRelease.hash} />}
              {historyStatus === 'stale' && (
                <p className='earnings-freshness' role='status'>
                  {t('Update delayed. Showing the last complete reading.')}
                </p>
              )}
              {selectedEarnings && (historyStatus === 'ready' || historyStatus === 'stale') ? (
                <dl className='release-earnings-totals'>
                  <div>
                    <dt>{t('Generated')}</dt>
                    <dd>{`${t.decimal(formatWeiAsDot(selectedEarnings.generatedWei))} ${nativePaymentSymbol}`}</dd>
                  </div>
                  <div>
                    <dt>{t('Received by you')}</dt>
                    <dd>{`${t.decimal(formatWeiAsDot(selectedEarnings.receivedWei))} ${nativePaymentSymbol}`}</dd>
                  </div>
                  <div>
                    <dt>{t('Payments')}</dt>
                    <dd>{selectedEarnings.payments}</dd>
                  </div>
                </dl>
              ) : (
                <div className='release-earnings-status'>
                  {historyStatus === 'loading' ? (
                    <span role='status'>{t('Checking earnings…')}</span>
                  ) : (
                    <>
                      <span role='status'>{t('Earnings for this track are unavailable.')}</span>
                      <button type='button' className='text-action' onClick={onRefreshEarnings} disabled={refreshing}>
                        {refreshing ? t('Checking…') : t('Refresh earnings')}
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {mode === 'rights' && (
            <Fragment key={selectedRelease.id}>
              {selectedReleaseActive && (
                <ReleaseAccessEditor
                  key={JSON.stringify([
                    selectedRelease.id,
                    selectedRelease.accessMode,
                    selectedRelease.priceDot,
                    selectedRelease.pricePlanck?.toString(),
                    selectedRelease.personhoodLevel
                  ])}
                  track={selectedRelease}
                  personhoodRehearsal={personhoodRehearsal}
                  symbol={nativePaymentSymbol}
                  busy={isBusy}
                  saving={isAccessBusy}
                  onSave={onUpdateReleaseAccessMode}
                />
              )}
              <details className='release-availability' open={!selectedReleaseActive || undefined}>
                <summary>{selectedReleaseActive ? t('Deactivate this track') : t('Reactivate this track')}</summary>
                <p>{t('Deactivating stops new listening access. Previous buyers regain access when you reactivate the track.')}</p>
                <button
                  className='secondary-action compact-action'
                  type='button'
                  disabled={isBusy}
                  onClick={() => onSetReleaseActive(selectedRelease, !selectedReleaseActive)}
                >
                  {selectedReleaseActive ? <PowerOff size={15} /> : <Power size={15} />}
                  {isActiveBusy ? t('Updating…') : selectedReleaseActive ? t('Deactivate') : t('Reactivate')}
                </button>
              </details>
              <RightsWorksheet track={selectedRelease} />
            </Fragment>
          )}

          <details className='studio-technical'>
            <summary>{t('Track references')}</summary>
            <div className='release-detail-grid'>
              <EndpointRow
                label={t('Access')}
                value={
                  selectedRelease.accessMode === 'subscription'
                    ? t('Artist subscription')
                    : selectedRelease.accessMode === 'classic'
                      ? `${t.decimal(selectedRelease.priceDot)} ${nativePaymentSymbol}`
                      : selectedRelease.accessMode === 'free'
                        ? t('Free for everyone')
                        : selectedRelease.personhoodLevel === 'DIM2'
                          ? t('Free with Polkadot Full')
                          : t('Free with Polkadot Lite or Full')
                }
              />
              <EndpointRow
                label={t('Payment split')}
                value={selectedRelease.accessMode === 'free' ? t('Not used for free access') : formatRoyaltyPercent(selectedRelease.royaltyBps)}
              />
              <EndpointRow
                label={t('Registered block')}
                value={selectedRelease.registeredAtBlock ? selectedRelease.registeredAtBlock.toString() : t('unknown')}
              />
              <EndpointRow label={t('Encrypted audio')} value={selectedRelease.encrypted ? t('yes') : t('no')} />
              <EndpointRow label={t('Status')} value={selectedReleaseActive ? t('active') : t('inactive')} />
              <EndpointRow label={t('Content hash')} value={<code className='release-ref-code'>{selectedRelease.hash}</code>} />
              <EndpointRow
                label={t('Directory runtime')}
                value={
                  runtimeAddress ? (
                    <a className='verify-link' href={getBlockscoutAddressUrl(runtimeAddress)} target='_blank' rel='noreferrer'>
                      {shorten(runtimeAddress, 12)}
                    </a>
                  ) : (
                    t('not indexed')
                  )
                }
              />
              <EndpointRow
                label={t('Original artist')}
                value={
                  selectedRelease.artistAddress ? (
                    <a className='verify-link' href={getBlockscoutAddressUrl(selectedRelease.artistAddress)} target='_blank' rel='noreferrer'>
                      {shorten(selectedRelease.artistAddress, 12)}
                    </a>
                  ) : (
                    t('not indexed')
                  )
                }
              />
              <EndpointRow label={t('Catalog entry')} value={<code className='release-ref-code'>{selectedRelease.metadataRef || t('not published')}</code>} />
              <EndpointRow label={t('Audio ref')} value={<code className='release-ref-code'>{selectedRelease.audioRef || t('not published')}</code>} />
            </div>
          </details>

          {mode === 'rights' && (
            <details className='studio-technical release-splits'>
              <summary>{t('Listening payment split')}</summary>
              <p className='release-split-note'>{t('The shares you set at publication are fixed. Changing listening access keeps those shares in place.')}</p>
              {selectedRelease.royaltySplits.length > 0 ? (
                selectedRelease.royaltySplits.map(split => (
                  <div className='release-split-row' key={`${selectedRelease.id}-${split.recipient}-${split.bps}`}>
                    <span>
                      {split.label} · {formatRoyaltyPercent(split.bps)}
                    </span>
                    <a className='verify-link' href={getBlockscoutAddressUrl(split.recipient)} target='_blank' rel='noreferrer'>
                      {shorten(split.recipient, 12)}
                    </a>
                  </div>
                ))
              ) : (
                <span>{t('The shares for this track are currently unavailable.')}</span>
              )}
            </details>
          )}
        </article>
      )}
    </section>
  );
}
