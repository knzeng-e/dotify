import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import type { ArtistTab, CatalogTrack } from '../../shared/types';
import { useEffect, useRef, useState } from 'react';
import { deployments } from '../../shared/config/deployments';
import { draftCoverSource, useDraftAssetUrl } from '../../features/artist-studio/releaseDraft';
import { useDraftImports } from '../../features/artist-studio/useDraftImports';
import {
  artistStudioLocked as deriveArtistStudioLocked,
  canReviewRelease as deriveCanReviewRelease,
  nextReleaseStep,
  previousReleaseStep
} from '../../features/artist-studio/releaseForm';
import { isTrackManagedByArtist } from '../../features/catalog/trackModel';
import { useLibraryPlayback } from '../../app/providers/LibraryPlayback';
import { useReleaseForm, useWalletContext, useCatalogContext, useSessionContext, useArtistStudio } from '../../app/providers';
import { OverviewTab } from './OverviewTab';
import { draftConservationEnabled, TrackConservation } from './TrackConservation';
import { PublishingPause } from './PublishingPause';
import { NewReleaseTab } from './NewReleaseTab';
import { ReleasesTab } from './ReleasesTab';
import { ArtistEarnings } from './ArtistEarnings';
import { AdvancedTab } from './AdvancedTab';
import { Plus } from 'lucide-react';
import { RightsWorkspace, type RightsTask } from './RightsWorkspace';
import { CoverImage } from '../../components/CoverImage';
import { earningsHistoryStatus, summarizeReleaseEarnings } from '../../features/artist-studio/earnings';
import { useContributionHistory } from '../../features/donations/useContributionHistory';
import { addReleaseTips, artistActivity } from '../../features/artist-studio/dashboard';
import type { EarningsSummaryProps } from './EarningsSummary';

function nextRoyaltySplitId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `split-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const artistTabs: Array<{ id: ArtistTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'releases', label: 'Tracks' },
  { id: 'royalties', label: 'Earnings' },
  { id: 'rights', label: 'Rights & support' }
];

// The console reads the release draft, wallet, catalog, artist studio, and
// playback from context and owns the upload handlers + studio derivations. Its
// subtabs stay presentational: the same local names are bound here and passed down.
export function ArtistConsole() {
  const t = useStudioCopy();
  const draft = useReleaseForm();
  const {
    title,
    setTitle,
    description,
    setDescription,
    releaseMetadata,
    setReleaseMetadata,
    artistName,
    setArtistName,
    releaseCredit,
    setReleaseCredit,
    priceDot,
    setPriceDot,
    royaltyBps,
    setRoyaltyBps,
    additionalRoyaltySplits,
    setAdditionalRoyaltySplits,
    accessMode,
    setAccessMode,
    personhoodLevel,
    setPersonhoodLevel,
    audio,
    coverFile,
    audioCID,
    coverCID,
    assetAction,
    artistTab,
    setArtistTab,
    releaseStep,
    setReleaseStep
  } = draft;
  const { activeEvmAddress, connectedWallet, expectedChainId } = useWalletContext();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { artistConsole, totalRoyaltyWei } = useArtistStudio();
  const { openTrack, requestRoomExit } = useLibraryPlayback();

  const factoryAddress = deployments.factory;
  const directoryAddress = deployments.directory;

  // Bind the names the render body + subtabs read.
  const [rightsTask, setRightsTask] = useState<RightsTask>('listening');
  function onSetArtistTab(tab: ArtistTab) {
    if (tab === 'rights' && artistTab !== tab) setRightsTask('listening');
    setArtistTab(tab);
  }
  const currentSection = artistTab === 'new' ? 'releases' : artistTab === 'advanced' ? 'rights' : artistTab;
  const artistRuntimeAddress = artistConsole.artistRuntimeAddress;
  const artistRegistrationStatus = artistConsole.artistRegistrationStatus;
  const isRefreshingArtistRuntime = artistConsole.isRefreshingArtistRuntime;
  const rightsStatus = artistConsole.rightsStatus === 'Track published' && !audio ? 'No audio file selected' : artistConsole.rightsStatus;
  const isRegistering = artistConsole.isRegistering;
  const royaltyPayments = artistConsole.royaltyPayments;
  const royaltyStatus = artistConsole.royaltyStatus;
  const isRefreshingRoyalties = artistConsole.isRefreshingRoyalties;
  const expandedRoyaltyPaymentId = artistConsole.expandedRoyaltyPaymentId;
  const editing = artistTab === 'new' && !session.roomId;
  const audioSource = useDraftAssetUrl(editing ? (audio?.file ?? null) : null);
  const fileHash = audio?.hash ?? '';
  const coverSource = draftCoverSource(useDraftAssetUrl(editing ? coverFile : null), coverCID);
  const nativePaymentSymbol = catalog.nativeRuntimePaymentAsset.symbol;

  const artistTracks = catalog.allCatalogTracks.filter(track => isTrackManagedByArtist(track, activeEvmAddress, artistName));
  const history = useContributionHistory(artistRuntimeAddress);
  const listeningReleaseEarnings = summarizeReleaseEarnings(artistTracks, artistConsole.allRoyaltyPayments, activeEvmAddress);
  const earningsSummary: EarningsSummaryProps = {
    generatedWei: listeningReleaseEarnings.reduce((total, row) => total + row.generatedWei, 0n),
    receivedWei: totalRoyaltyWei,
    claimableWei: artistConsole.claimableRoyaltyWei,
    claimableKnown: artistConsole.royaltyRuntimeSummaries.length > 0 && artistConsole.royaltyRuntimeSummaries.every(row => row.claimableWei !== null),
    historyState: artistConsole.royaltyHistoryState,
    updatedAt: artistConsole.royaltyUpdatedAt,
    refreshing: isRefreshingRoyalties,
    symbol: nativePaymentSymbol,
    onRefresh: () => {
      void artistConsole.refreshArtistRoyalties(true);
    }
  };
  const releaseEarnings = addReleaseTips(listeningReleaseEarnings, history.rows, activeEvmAddress);
  const activity = artistActivity(royaltyPayments, history.rows, catalog.allCatalogTracks, activeEvmAddress, artistRuntimeAddress);
  const artistRegistrationAvailable = artistConsole.artistRegistrationAvailable;
  const artistPublicationQuarantined = artistConsole.artistPublicationQuarantined;
  const hasArtistRuntime = Boolean(artistConsole.artistRuntimeAddress);
  const artistStudioLocked = artistPublicationQuarantined || deriveArtistStudioLocked(artistRegistrationAvailable, hasArtistRuntime);
  const canReviewRelease = deriveCanReviewRelease({ fileHash, title, artistName: releaseCredit, description, audioSource });

  const onOpenTrack = openTrack;
  const onSetReleaseStep = setReleaseStep;
  const onSetTitle = setTitle;
  const onSetDescription = setDescription;
  const onSetAccessMode = setAccessMode;
  const onSetPersonhoodLevel = setPersonhoodLevel;
  const onSetPriceDot = setPriceDot;
  const onSetRoyaltyBps = setRoyaltyBps;
  const onAddRoyaltySplit = () =>
    setAdditionalRoyaltySplits(current => [
      ...current,
      {
        id: nextRoyaltySplitId(),
        label: `Rights holder ${current.length + 1}`,
        recipient: '',
        bps: 0
      }
    ]);
  const onUpdateRoyaltySplit = (id: string, patch: Partial<(typeof additionalRoyaltySplits)[number]>) => {
    setAdditionalRoyaltySplits(current => current.map(split => (split.id === id ? { ...split, ...patch } : split)));
  };
  const onRemoveRoyaltySplit = (id: string) => {
    setAdditionalRoyaltySplits(current => current.filter(split => split.id !== id));
  };
  const onUpdateArtistName = (name: string) => artistConsole.updateArtistName(name, setArtistName);
  const onRefreshArtistRuntime = () => {
    void artistConsole.refreshArtistRuntime(true);
  };
  const onRegisterRights = artistConsole.registerRights;
  const onUpdateReleaseAccessMode = artistConsole.updateReleaseAccessMode;
  const onSetReleaseActive = artistConsole.setReleaseActive;
  const onSetExpandedRoyaltyPaymentId = artistConsole.setExpandedRoyaltyPaymentId;

  const { onHandleAudioFile, onHandleCoverFile } = useDraftImports(
    draft,
    artistConsole.setRightsStatus,
    Boolean(session.roomId) || !artistRuntimeAddress || isRegistering || Boolean(artistConsole.publicationVisibility)
  );
  const onGoToPreviousStep = () => setReleaseStep(previousReleaseStep(releaseStep));
  const onGoToNextStep = () => setReleaseStep(nextReleaseStep(releaseStep));

  const [selectedReleaseId, setSelectedReleaseId] = useState<string | null>(artistTracks[0]?.id ?? null);

  // Into orbit (Constellation phase C): when a new release id appears in the
  // artist's on-chain catalog while the console is open, its card plays a
  // one-shot arrival. Structural id diff, never status-string matching; the
  // first observation only seeds the known set so nothing animates on mount.
  const [arrivedReleaseId, setArrivedReleaseId] = useState<string | null>(null);
  const knownReleaseIdsRef = useRef<Set<string> | null>(null);
  const releaseIdsKey = artistTracks.map(track => track.id).join('|');
  useEffect(() => {
    const known = knownReleaseIdsRef.current;
    knownReleaseIdsRef.current = new Set(artistTracks.map(track => track.id));
    if (!known) return;
    const fresh = artistTracks.find(track => !known.has(track.id));
    if (!fresh) return;
    setArrivedReleaseId(fresh.id);
    const timer = window.setTimeout(() => setArrivedReleaseId(null), 1600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releaseIdsKey]);

  useEffect(() => {
    if (artistTracks.length === 0) {
      setSelectedReleaseId(null);
      return;
    }

    setSelectedReleaseId(current => (current && artistTracks.some(track => track.id === current) ? current : artistTracks[0].id));
  }, [artistTracks]);

  function openReleaseDetails(track: CatalogTrack) {
    setSelectedReleaseId(track.id);
    onSetArtistTab('releases');
  }

  return (
    <section className='artist-console'>
      <header className='studio-head'>
        <div className='studio-portrait' aria-hidden='true'>
          <CoverImage src={artistTracks[0]?.imageRef ?? ''} alt='' fallbackLabel={artistName || t('Artist')} />
        </div>
        <div className='studio-id'>
          <p className='studio-kicker'>{t('Artist studio')}</p>
          <h1>{artistName.trim() || t('Your music')}</h1>
          <div className='studio-id-sub'>
            <span>{trackCountLabel(t, artistTracks.length)}</span>
          </div>
        </div>
        {artistRuntimeAddress && (artistTracks.length > 0 || artistTab !== 'overview') && artistTab !== 'new' && (
          <button className='primary-action studio-publish' type='button' onClick={() => onSetArtistTab('new')} disabled={artistStudioLocked}>
            <Plus size={18} />
            {t('Publish a track')}
          </button>
        )}
      </header>

      {artistPublicationQuarantined && <PublishingPause reason={artistConsole.artistPublicationQuarantineReason} />}

      <div className='console-tabs-shell'>
        <div className='console-tabs' role='tablist' aria-label={t('Artist workspace')}>
          {artistTabs.map(tab => (
            <button
              key={tab.id}
              type='button'
              role='tab'
              id={`artist-tab-${tab.id}`}
              aria-controls='artist-task-panel'
              aria-selected={currentSection === tab.id}
              tabIndex={currentSection === tab.id ? 0 : -1}
              data-active={currentSection === tab.id}
              onClick={() => onSetArtistTab(tab.id)}
              onKeyDown={event => {
                const index = artistTabs.findIndex(item => item.id === tab.id);
                const next =
                  event.key === 'ArrowRight'
                    ? (index + 1) % artistTabs.length
                    : event.key === 'ArrowLeft'
                      ? (index + artistTabs.length - 1) % artistTabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? artistTabs.length - 1
                          : -1;
                if (next < 0) return;
                event.preventDefault();
                onSetArtistTab(artistTabs[next].id);
                document.getElementById(`artist-tab-${artistTabs[next].id}`)?.focus();
              }}
            >
              <strong>{t.known(tab.label)}</strong>
            </button>
          ))}
        </div>
      </div>
      <div id='artist-task-panel' role='tabpanel' aria-labelledby={`artist-tab-${currentSection}`}>
        {artistTab === 'overview' && (
          <OverviewTab
            key={activeEvmAddress}
            artistName={artistName}
            artistRuntimeAddress={artistRuntimeAddress}
            artistRegistrationStatus={artistRegistrationStatus}
            isRegisteringArtist={artistConsole.isRegisteringArtist}
            isRefreshingArtistRuntime={isRefreshingArtistRuntime}
            artistRegistrationAvailable={artistRegistrationAvailable}
            history={history}
            activity={activity}
            earnings={earningsSummary}
            releases={releaseEarnings}
            onUpdateArtistName={onUpdateArtistName}
            onRegisterArtist={artistConsole.registerArtist}
            onRefreshArtistRuntime={onRefreshArtistRuntime}
            onSetArtistTab={onSetArtistTab}
            onOpenRelease={openReleaseDetails}
          />
        )}

        {artistTab === 'overview' &&
          artistRuntimeAddress &&
          !session.roomId &&
          !artistStudioLocked &&
          connectedWallet?.method === 'product-host' &&
          expectedChainId === 420420417 &&
          draftConservationEnabled &&
          import.meta.env.VITE_DOTIFY_ARTIST_STORAGE_TRIAL === 'true' && <TrackConservation runtime={artistRuntimeAddress} />}

        {artistTab === 'new' && session.roomId && (
          <section className='doc-panel' role='status'>
            <h2>{t('Your room is still live')}</h2>
            <p>{t('Leave your room before preparing a new track. Your draft will stay here.')}</p>
            <button className='secondary-action' type='button' onClick={() => requestRoomExit()}>
              {t('Leave room')}
            </button>
          </section>
        )}
        {artistTab === 'new' && !session.roomId && (
          <NewReleaseTab
            personhoodRehearsal={artistConsole.personhoodRehearsal}
            key={draft.scope}
            onPreviewPlay={() => catalog.localAudioRef.current?.pause()}
            releaseStep={releaseStep}
            artistStudioLocked={artistStudioLocked}
            publicationQuarantined={artistPublicationQuarantined}
            assetAction={assetAction}
            audioSource={audioSource}
            audioFileName={audio?.file.name}
            fileHash={fileHash}
            coverSource={coverSource}
            coverFileName={coverFile?.name}
            coverCID={coverCID}
            title={title}
            description={description}
            releaseMetadata={releaseMetadata}
            accessMode={accessMode}
            personhoodLevel={personhoodLevel}
            priceDot={priceDot}
            nativePaymentSymbol={nativePaymentSymbol}
            royaltyBps={royaltyBps}
            additionalRoyaltySplits={additionalRoyaltySplits}
            rightsStatus={rightsStatus}
            isRegistering={isRegistering}
            publicationVisibility={artistConsole.publicationVisibility}
            canReviewRelease={canReviewRelease}
            artistName={releaseCredit}
            onUpdateArtistName={setReleaseCredit}
            activeEvmAddress={activeEvmAddress}
            artistRuntimeAddress={artistRuntimeAddress}
            onSetReleaseStep={onSetReleaseStep}
            onGoToPreviousStep={onGoToPreviousStep}
            onGoToNextStep={onGoToNextStep}
            onHandleAudioFile={onHandleAudioFile}
            onHandleCoverFile={onHandleCoverFile}
            onSetTitle={onSetTitle}
            onSetDescription={onSetDescription}
            onSetReleaseMetadata={setReleaseMetadata}
            onSetAccessMode={onSetAccessMode}
            onSetPersonhoodLevel={onSetPersonhoodLevel}
            onSetPriceDot={onSetPriceDot}
            onSetRoyaltyBps={onSetRoyaltyBps}
            onAddRoyaltySplit={onAddRoyaltySplit}
            onUpdateRoyaltySplit={onUpdateRoyaltySplit}
            onRemoveRoyaltySplit={onRemoveRoyaltySplit}
            onRegisterRights={onRegisterRights}
          />
        )}

        {(artistTab === 'releases' || artistTab === 'rights') && (
          <RightsWorkspace
            task={artistTab === 'rights' ? rightsTask : null}
            onChange={setRightsTask}
            runtime={artistRuntimeAddress}
            tracks={artistTracks}
            history={history}
          >
            <ReleasesTab
              personhoodRehearsal={artistConsole.personhoodRehearsal}
              mode={artistTab === 'rights' ? 'rights' : 'releases'}
              onManageRights={() => onSetArtistTab('rights')}
              artistTracks={artistTracks}
              selectedReleaseId={selectedReleaseId}
              onSelectRelease={setSelectedReleaseId}
              onOpenTrack={onOpenTrack}
              onUpdateReleaseAccessMode={onUpdateReleaseAccessMode}
              onSetReleaseActive={onSetReleaseActive}
              releaseActionId={artistConsole.releaseActionId}
              checkReleaseUpdate={artistConsole.checkReleaseUpdate}
              arrivedReleaseId={arrivedReleaseId}
              nativePaymentSymbol={nativePaymentSymbol}
              earnings={releaseEarnings}
              historyStatus={earningsHistoryStatus(earningsSummary, history)}
              refreshing={earningsSummary.refreshing || history.busy}
              onRefreshEarnings={() => {
                earningsSummary.onRefresh();
                void history.refresh();
              }}
            />
          </RightsWorkspace>
        )}

        {artistTab === 'royalties' && (
          <ArtistEarnings
            history={history}
            royaltyPayments={royaltyPayments}
            royaltyStatus={royaltyStatus}
            claimableRoyaltyWei={artistConsole.claimableRoyaltyWei}
            royaltyRuntimeSummaries={artistConsole.royaltyRuntimeSummaries}
            isClaimingRoyalties={artistConsole.isClaimingRoyalties}
            artistRuntimeAddress={artistRuntimeAddress}
            expandedRoyaltyPaymentId={expandedRoyaltyPaymentId}
            earnings={earningsSummary}
            releases={listeningReleaseEarnings}
            onOpenRelease={openReleaseDetails}
            nativePaymentSymbol={nativePaymentSymbol}
            onSetExpandedRoyaltyPaymentId={onSetExpandedRoyaltyPaymentId}
            onClaimRoyalties={artistConsole.claimRoyalties}
          />
        )}

        {(artistTab === 'advanced' || artistTab === 'rights') && (
          <details className='studio-technical' open={artistTab === 'advanced' || undefined}>
            <summary>{t('Technical records')}</summary>
            <AdvancedTab
              factoryAddress={factoryAddress}
              directoryAddress={directoryAddress}
              activeEvmAddress={activeEvmAddress}
              artistRuntimeAddress={artistRuntimeAddress}
              fileHash={fileHash}
              audioCID={audioCID}
              coverCID={coverCID}
              trackInfo={null}
            />
          </details>
        )}
      </div>
    </section>
  );
}
