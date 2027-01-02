import { useStudioCopy } from '../../i18n/studioViews';
import { BadgeCheck, Disc3, FileAudio, Library, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { isBackendConfigured } from '../../services/pinata';
import { CoverImage } from '../../components/CoverImage';
import { TransactionFactValue } from '../../components/TransactionFactValue';
import { ListeningAccessFields } from './ListeningAccessFields';
import { conservationEnabled, draftConservationEnabled, TrackConservation } from './TrackConservation';
import { PanelTitle } from '../../shared/ui/PanelTitle';
import { accessModeLabelFromState } from '../../shared/utils/format';
import { listeningOfferIssue } from '../../features/artist-studio/listeningOffer';
import { StudioFunding } from '../../features/artist-studio/funding/gate';
import {
  buildReleasePublicationFacts,
  buildReleaseTechnicalFacts,
  buildReleaseValueFlowRows,
  coverUploadIssue,
  formatRoyaltyPercent,
  listeningPriceDraft,
  RELEASE_STEPS,
  releaseRoyaltySplitPreflightError,
  royaltyBpsToPercent,
  royaltyPercentToBps,
  royaltySplitRemaining,
  royaltySplitTotal
} from '../../features/artist-studio/releaseForm';
import { paymentRecipientError } from '../../features/artist-studio/paymentRecipient';
import { releaseDetailsErrors, type ReleaseDetails } from '../../features/artist-studio/releaseDetails';
import { PublicationClock } from '../../features/artist-studio/PublicationClock';
import { RELEASE_CREDIT_ROLE_OPTIONS, RELEASE_KIND_OPTIONS, releaseKindLabel } from '../../features/catalog/releaseMetadata';
import type {
  AccessMode,
  AssetAction,
  PersonhoodLevel,
  ReleaseEditorialMetadata,
  ReleaseRoyaltySplitDraft,
  ReleaseStep,
  TransactionFeedback
} from '../../shared/types';
import { Suspense, useLayoutEffect, useRef, useState, type ChangeEvent } from 'react';

function DraftPreview({ source, onPlay }: { source: string; onPlay: () => void }) {
  const t = useStudioCopy();
  const preview = useRef<HTMLAudioElement>(null);
  const [unavailable, setUnavailable] = useState(false);
  useLayoutEffect(() => {
    const audio = preview.current;
    if (!audio) return;
    const pauseForPlayback = (event: Event) => {
      if (event.target !== audio && event.target instanceof HTMLMediaElement) audio.pause();
    };
    const pauseIfHidden = () => {
      if (document.hidden) audio.pause();
    };
    document.addEventListener('play', pauseForPlayback, true);
    document.addEventListener('visibilitychange', pauseIfHidden);
    return () => {
      document.removeEventListener('play', pauseForPlayback, true);
      document.removeEventListener('visibilitychange', pauseIfHidden);
      audio.pause();
    };
  }, [unavailable]);

  if (unavailable) return <p role='status'>{t('This device can’t preview the file. It’s still in your draft.')}</p>;
  return (
    <div className='stack-list'>
      <span>{t('Listen to your draft')}</span>
      <audio
        ref={preview}
        aria-label={t('Listen to your draft')}
        controls
        preload='metadata'
        src={source}
        onPlay={onPlay}
        onError={() => setUnavailable(true)}
        style={{ width: '100%' }}
      />
    </div>
  );
}

type NewReleaseTabProps = {
  releaseStep: ReleaseStep;
  artistStudioLocked: boolean;
  publicationQuarantined: boolean;
  assetAction: AssetAction;
  audioSource: string | null;
  audioFileName?: string;
  coverFileName?: string;
  onPreviewPlay: () => void;
  fileHash: `0x${string}` | '';
  coverSource: string;
  coverCID: string;
  title: string;
  description: string;
  releaseMetadata: ReleaseEditorialMetadata;
  accessMode: AccessMode | null;
  personhoodRehearsal?: boolean;
  personhoodLevel: PersonhoodLevel;
  priceDot: string;
  nativePaymentSymbol: string;
  royaltyBps: number;
  additionalRoyaltySplits: ReleaseRoyaltySplitDraft[];
  rightsStatus: string;
  isRegistering: boolean;
  publicationVisibility?: { checking: boolean; unconfirmed?: boolean; check: () => void; schedule: TransactionFeedback['publicationCheck'] | null } | null;
  canReviewRelease: boolean;
  artistName: string;
  onUpdateArtistName: (name: string) => void;
  activeEvmAddress: string | null;
  artistRuntimeAddress: string | null;
  onSetReleaseStep: (step: ReleaseStep) => void;
  onGoToPreviousStep: () => void;
  onGoToNextStep: () => void;
  onHandleAudioFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onHandleCoverFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onSetTitle: (title: string) => void;
  onSetDescription: (desc: string) => void;
  onSetReleaseMetadata: (metadata: ReleaseEditorialMetadata) => void;
  onSetAccessMode: (mode: AccessMode) => void;
  onSetPersonhoodLevel: (level: PersonhoodLevel) => void;
  onSetPriceDot: (price: string) => void;
  onSetRoyaltyBps: (bps: number) => void;
  onAddRoyaltySplit: () => void;
  onUpdateRoyaltySplit: (id: string, patch: Partial<ReleaseRoyaltySplitDraft>) => void;
  onRemoveRoyaltySplit: (id: string) => void;
  onRegisterRights: () => void;
};

export function NewReleaseTab(props: NewReleaseTabProps) {
  const [realUpload, setRealUpload] = useState(false);
  const t = useStudioCopy();
  if (!StudioFunding) return <ReleaseEditor {...props} />;

  // The actual draft remains with its scoped owner. Reopening the tab always
  // asks again before mounting either file picker or any publication action.
  return (
    <Suspense fallback={<p role='status'>{t('Publish a track')}…</p>}>
      <StudioFunding
        realUpload={realUpload}
        busy={props.assetAction !== 'idle' || props.isRegistering || Boolean(props.publicationVisibility)}
        onChooseUpload={setRealUpload}
      />
      {realUpload && <ReleaseEditor {...props} />}
    </Suspense>
  );
}

function ReleaseEditor({
  releaseStep,
  artistStudioLocked,
  publicationQuarantined,
  assetAction,
  audioSource,
  audioFileName,
  coverFileName,
  onPreviewPlay,
  fileHash,
  coverSource,
  coverCID,
  title,
  description,
  releaseMetadata,
  accessMode,
  personhoodRehearsal = false,
  personhoodLevel,
  priceDot,
  nativePaymentSymbol,
  royaltyBps,
  additionalRoyaltySplits,
  rightsStatus,
  isRegistering,
  publicationVisibility,
  canReviewRelease,
  artistName,
  onUpdateArtistName,
  activeEvmAddress,
  artistRuntimeAddress,
  onSetReleaseStep,
  onGoToPreviousStep,
  onGoToNextStep,
  onHandleAudioFile,
  onHandleCoverFile,
  onSetTitle,
  onSetDescription,
  onSetReleaseMetadata,
  onSetAccessMode,
  onSetPersonhoodLevel,
  onSetPriceDot,
  onSetRoyaltyBps,
  onAddRoyaltySplit,
  onUpdateRoyaltySplit,
  onRemoveRoyaltySplit,
  onRegisterRights
}: NewReleaseTabProps) {
  const t = useStudioCopy();
  const hosted = isBackendConfigured();
  const releaseStepIndex = RELEASE_STEPS.findIndex(step => step.id === releaseStep);
  const stepLabel = (step?: (typeof RELEASE_STEPS)[number]) => (step?.id === 'access' && t.language === 'fr' ? t('Access') : t.known(step?.label ?? 'draft'));
  const totalRoyaltyBps = royaltySplitTotal(royaltyBps, additionalRoyaltySplits);
  const remainingRoyaltyBps = royaltySplitRemaining(royaltyBps, additionalRoyaltySplits);
  const isFreeAccess = accessMode === 'free';
  // Keep the exact choices under review intact through approval and catalog
  // confirmation. Reading each step and checking visibility stay available.
  const draftLocked = artistStudioLocked || isRegistering || Boolean(publicationVisibility);
  const royaltySplitError = releaseRoyaltySplitPreflightError(accessMode, royaltyBps, additionalRoyaltySplits, artistRuntimeAddress, activeEvmAddress);
  const addressErrors = additionalRoyaltySplits.map(row => paymentRecipientError(row.recipient.trim(), artistRuntimeAddress));
  const invalidAddress = addressErrors.some(Boolean);
  const wizard = useRef<HTMLDivElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const previousStep = useRef(releaseStep);
  useLayoutEffect(() => {
    const from = previousStep.current;
    previousStep.current = releaseStep;
    // Continuing and publishing require separate gestures. A held Enter
    // must reach the review, never the action occupying the previous slot.
    if (from === 'access' && releaseStep === 'review' && review.current) {
      review.current.focus({ preventScroll: true });
      review.current.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    }
  }, [releaseStep]);
  const correction = useRef<'details' | 'price' | 'split' | 'address' | null>(null);
  useLayoutEffect(() => {
    const target = correction.current;
    correction.current = null;
    if (!target) return;
    const selectors = {
      details: 'input[aria-invalid=true], textarea[aria-invalid=true]',
      price: 'input[inputmode=decimal]',
      address: '.royalty-split-row input[inputmode=text][aria-invalid=true]',
      split: '.royalty-split-row input[type=number][aria-invalid=true]'
    };
    const input = wizard.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(selectors[target]);
    const fallback = target === 'split' ? wizard.current?.querySelector<HTMLInputElement>('[data-payment-share]') : null;
    (input ?? fallback)?.focus();
  }, [releaseStep]);
  const detailsErrors = releaseDetailsErrors({ title, artistName, description });
  const creditCount = releaseMetadata.credits.filter(credit => credit.name.trim()).length;
  const hasDetailsErrors = Object.keys(detailsErrors).length > 0;
  // Required fields are invitations on first entry. Show inline errors after
  // leaving the field, while keeping the final review and publish guard strict.
  const [visited, setVisited] = useState<Partial<Record<keyof ReleaseDetails, boolean>>>({});
  const noteVisit = (field: keyof ReleaseDetails) => setVisited(previous => ({ ...previous, [field]: true }));
  const titleError = visited.title && detailsErrors.title;
  const creditError = visited.artistName && detailsErrors.artistName;
  const descriptionError = visited.description && detailsErrors.description;
  const priceError = listeningPriceDraft(accessMode, priceDot, nativePaymentSymbol).error;
  const offerIssue = listeningOfferIssue(accessMode, personhoodRehearsal);
  const releaseCanPublish = assetAction === 'idle' && canReviewRelease && !hasDetailsErrors && !royaltySplitError && !priceError && !offerIssue;
  const filesDisabled = assetAction !== 'idle' || draftLocked;
  const hasCover = Boolean(coverFileName || coverCID || coverSource.startsWith('blob:'));
  const coverIssue = hosted ? coverUploadIssue(rightsStatus) : null;
  const releaseValueFlowRows = buildReleaseValueFlowRows({
    accessMode,
    artistRecipient: activeEvmAddress ?? '',
    primaryBps: royaltyBps,
    additionalSplits: additionalRoyaltySplits
  });
  const releasePublicationFacts =
    !accessMode || offerIssue
      ? []
      : buildReleasePublicationFacts({
          accessMode,
          priceDot,
          nativePaymentSymbol,
          personhoodLevel,
          artistRecipient: activeEvmAddress ?? '',
          runtimeAddress: artistRuntimeAddress
        });
  const releaseTechnicalFacts = buildReleaseTechnicalFacts({
    artistRecipient: activeEvmAddress ?? '',
    runtimeAddress: artistRuntimeAddress,
    additionalSplits: additionalRoyaltySplits
  });

  return (
    <section className='content-grid release-workbench-grid'>
      <div className='doc-panel studio-panel release-wizard' ref={wizard}>
        <PanelTitle
          icon={FileAudio}
          title={t('Publish a track')}
          meta={publicationQuarantined ? t('publishing paused') : artistStudioLocked ? t('create profile first') : stepLabel(RELEASE_STEPS[releaseStepIndex])}
        />

        <div className='release-stepper' aria-label={t('Publishing steps')}>
          {RELEASE_STEPS.map((step, index) => (
            <button
              key={step.id}
              type='button'
              data-active={releaseStep === step.id}
              aria-current={releaseStep === step.id ? 'step' : undefined}
              onClick={() => onSetReleaseStep(step.id)}
            >
              <span className='release-step-number'>{index + 1}</span>
              <span className='release-step-label'>{stepLabel(step)}</span>
            </button>
          ))}
        </div>

        {releaseStep === 'assets' && (
          <div className='wizard-panel'>
            {!hosted && (
              <p id='artist-cover-formats' className='rights-status'>
                {t('This demo uploads the original file publicly as soon as you select it. Remove location data first.')}
              </p>
            )}
            <div className='asset-actions'>
              <label className='file-button' data-disabled={filesDisabled}>
                {assetAction === 'audio' ? <Disc3 size={16} className='spin' /> : <Upload size={16} />}
                {assetAction === 'audio' ? t('Preparing audio…') : t('Add audio')}
                <input
                  type='file'
                  accept={hosted ? 'audio/*,.mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.webm' : 'audio/*'}
                  aria-describedby={hosted ? 'artist-audio-formats' : undefined}
                  data-testid='artist-audio-input'
                  onChange={onHandleAudioFile}
                  disabled={filesDisabled}
                />
              </label>
              <label className='file-button secondary-file' data-disabled={filesDisabled}>
                {assetAction === 'cover' ? <Disc3 size={16} className='spin' /> : <Upload size={16} />}
                {assetAction === 'cover' ? t('Preparing cover…') : hasCover ? t('Replace cover') : t('Add cover image')}
                <input
                  type='file'
                  accept={hosted ? 'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif' : 'image/*'}
                  aria-describedby='artist-cover-formats'
                  data-testid='artist-cover-input'
                  onChange={onHandleCoverFile}
                  disabled={filesDisabled}
                />
              </label>
            </div>
            <div className='asset-readiness'>
              <div>
                <strong>{audioSource ? (hosted ? t('Audio selected') : t('Audio ready')) : t('Audio missing')}</strong>
                {audioFileName && <bdi style={{ overflowWrap: 'anywhere' }}>{audioFileName}</bdi>}
                {hosted ? (
                  <span id='artist-audio-formats'>{t('MP3, WAV, FLAC, M4A, AAC, Ogg or WebM · up to 50 MiB and 15 minutes')}</span>
                ) : (
                  !fileHash && <span>{t('Add an audio file to start your track.')}</span>
                )}
              </div>
              <div>
                <strong>{hasCover ? (!hosted && coverCID ? t('Cover ready') : t('Cover selected')) : t('Generated cover')}</strong>
                {coverFileName && <bdi style={{ display: 'block', overflowWrap: 'anywhere' }}>{coverFileName}</bdi>}
                {hosted && <span id='artist-cover-formats'>{t('Still JPEG, PNG, WebP or GIF up to 5 MiB. The full image becomes public on upload.')}</span>}
              </div>
            </div>
            {audioSource?.startsWith('blob:') && <DraftPreview key={audioSource} source={audioSource} onPlay={onPreviewPlay} />}
          </div>
        )}

        {releaseStep === 'metadata' && (
          <div className='wizard-panel release-metadata-editor'>
            <div className='fields-grid'>
              <label>
                <span>{t('Track title (required)')}</span>
                <input
                  className='field'
                  data-testid='release-title-input'
                  required
                  onBlur={() => noteVisit('title')}
                  aria-invalid={Boolean(titleError)}
                  aria-describedby={titleError ? 'release-title-error' : undefined}
                  value={title}
                  onChange={event => onSetTitle(event.target.value)}
                  disabled={draftLocked}
                />
                {titleError && <small id='release-title-error'>{t.known(titleError)}</small>}
              </label>
              <label>
                <span>{t('Artist name (required)')}</span>
                <input
                  className='field'
                  data-testid='release-artist-name-input'
                  dir='auto'
                  autoComplete='off'
                  value={artistName}
                  onChange={event => onUpdateArtistName(event.target.value)}
                  disabled={draftLocked}
                  required
                  onBlur={() => noteVisit('artistName')}
                  aria-invalid={Boolean(creditError)}
                  aria-describedby={creditError ? 'release-artist-name-error' : 'release-artist-name-hint'}
                />
                {creditError ? (
                  <small id='release-artist-name-error'>{t.known(creditError)}</small>
                ) : (
                  <small id='release-artist-name-hint'>{t('You can change the credit for this track alone.')}</small>
                )}
              </label>
              <label>
                <span>{t('About this track (required)')}</span>
                <textarea
                  className='field textarea-field'
                  data-testid='release-description-input'
                  required
                  onBlur={() => noteVisit('description')}
                  aria-invalid={Boolean(descriptionError)}
                  aria-describedby={descriptionError ? 'release-description-error' : undefined}
                  value={description}
                  placeholder={t('Share the story, context or intention behind this track.')}
                  onChange={event => onSetDescription(event.target.value)}
                  disabled={draftLocked}
                  maxLength={2000}
                />
                {descriptionError && <small id='release-description-error'>{t.known(descriptionError)}</small>}
              </label>
            </div>

            <details className='release-editorial-details'>
              <summary>
                <span>{t('More track details')}</span>
                <small>{t('Album, date, genres, languages and credits')}</small>
              </summary>
              <div className='fields-grid release-editorial-fields'>
                <label>
                  <span>{t('Release format')}</span>
                  <select
                    className='field'
                    data-testid='release-kind-input'
                    value={releaseMetadata.releaseKind}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, releaseKind: event.target.value as ReleaseEditorialMetadata['releaseKind'] })}
                    disabled={draftLocked}
                  >
                    {RELEASE_KIND_OPTIONS.map(option => (
                      <option key={option.value} value={option.value}>
                        {t.known(option.label)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>{t('Album or EP')}</span>
                  <input
                    className='field'
                    data-testid='release-project-input'
                    value={releaseMetadata.projectTitle}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, projectTitle: event.target.value })}
                    placeholder={t('Project title')}
                    maxLength={200}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Original release date')}</span>
                  <input
                    className='field'
                    data-testid='release-date-input'
                    value={releaseMetadata.releaseDate}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, releaseDate: event.target.value })}
                    placeholder={t('YYYY or YYYY-MM-DD')}
                    inputMode='numeric'
                    pattern='\d{4}(-\d{2}-\d{2})?'
                    maxLength={10}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Version')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.version}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, version: event.target.value })}
                    placeholder={t('Original, acoustic, radio edit…')}
                    maxLength={120}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Genres')}</span>
                  <input
                    className='field'
                    data-testid='release-genres-input'
                    value={releaseMetadata.genres.join(', ')}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, genres: event.target.value.split(',').slice(0, 8) })}
                    placeholder={t('Hip hop, soul')}
                    disabled={draftLocked}
                  />
                  <small>{t('Separate up to eight genres with commas.')}</small>
                </label>
                <label>
                  <span>{t('Languages')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.languages.join(', ')}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, languages: event.target.value.split(',').slice(0, 8) })}
                    placeholder={t('French, Fang')}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Label')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.label}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, label: event.target.value })}
                    placeholder={t('Independent or label name')}
                    maxLength={200}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Recorded / produced in')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.productionLocation}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, productionLocation: event.target.value })}
                    placeholder={t('City, studio or context')}
                    maxLength={200}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>ISRC</span>
                  <input
                    className='field'
                    value={releaseMetadata.isrc}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, isrc: event.target.value })}
                    placeholder={t('Optional recording identifier')}
                    maxLength={15}
                    disabled={draftLocked}
                  />
                </label>
                <label className='release-explicit-field'>
                  <input
                    type='checkbox'
                    checked={releaseMetadata.explicitContent}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, explicitContent: event.target.checked })}
                    disabled={draftLocked}
                  />
                  <span>{t('Contains explicit content')}</span>
                </label>
                <label>
                  <span>{t('Copyright notice')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.copyrightNotice}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, copyrightNotice: event.target.value })}
                    placeholder={t('© notice')}
                    maxLength={300}
                    disabled={draftLocked}
                  />
                </label>
                <label>
                  <span>{t('Master recording notice')}</span>
                  <input
                    className='field'
                    value={releaseMetadata.masterNotice}
                    onChange={event => onSetReleaseMetadata({ ...releaseMetadata, masterNotice: event.target.value })}
                    placeholder={t('℗ notice')}
                    maxLength={300}
                    disabled={draftLocked}
                  />
                </label>
              </div>

              <div className='release-credit-editor'>
                <div className='release-credit-editor-head'>
                  <div>
                    <strong>{t('Credits')}</strong>
                    <small>{t('These names and roles appear in the public catalog. Use the names your collaborators chose.')}</small>
                  </div>
                  <button
                    className='secondary-action compact-action'
                    type='button'
                    onClick={() => onSetReleaseMetadata({ ...releaseMetadata, credits: [...releaseMetadata.credits, { name: '', role: 'performer' }] })}
                    disabled={draftLocked || releaseMetadata.credits.length >= 20}
                  >
                    <Plus size={16} /> {t('Add credit')}
                  </button>
                </div>
                {releaseMetadata.credits.map((credit, index) => (
                  <div className='release-credit-row' key={index}>
                    <input
                      className='field'
                      value={credit.name}
                      aria-label={t('Contributor {index}', { index: index + 1 })}
                      placeholder={t('Contributor name')}
                      maxLength={200}
                      disabled={draftLocked}
                      onChange={event => {
                        const credits = [...releaseMetadata.credits];
                        credits[index] = { ...credit, name: event.target.value };
                        onSetReleaseMetadata({ ...releaseMetadata, credits });
                      }}
                    />
                    <select
                      className='field'
                      value={credit.role}
                      aria-label={t('Contributor {index} role', { index: index + 1 })}
                      disabled={draftLocked}
                      onChange={event => {
                        const credits = [...releaseMetadata.credits];
                        credits[index] = { ...credit, role: event.target.value as typeof credit.role };
                        onSetReleaseMetadata({ ...releaseMetadata, credits });
                      }}
                    >
                      {RELEASE_CREDIT_ROLE_OPTIONS.map(option => (
                        <option key={option.value} value={option.value}>
                          {t.known(option.label)}
                        </option>
                      ))}
                    </select>
                    <button
                      className='icon-button release-credit-remove'
                      type='button'
                      aria-label={t('Remove contributor {index}', { index: index + 1 })}
                      onClick={() =>
                        onSetReleaseMetadata({ ...releaseMetadata, credits: releaseMetadata.credits.filter((_, creditIndex) => creditIndex !== index) })
                      }
                      disabled={draftLocked}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>
            </details>
          </div>
        )}

        {releaseStep === 'access' && (
          <div className='wizard-panel'>
            <div className='fields-grid'>
              <ListeningAccessFields
                personhoodRehearsal={personhoodRehearsal}
                mode={accessMode}
                price={priceDot}
                priceError={priceError}
                level={personhoodLevel}
                symbol={nativePaymentSymbol}
                disabled={draftLocked}
                onMode={onSetAccessMode}
                onPrice={onSetPriceDot}
                onLevel={onSetPersonhoodLevel}
              />
              <label>
                <span>{t('Your minimum share (%)')}</span>
                <input
                  className='field'
                  type='number'
                  data-testid='release-royalty-input'
                  data-payment-share=''
                  min={0}
                  max={100}
                  step={0.25}
                  value={royaltyBpsToPercent(royaltyBps)}
                  onChange={event => onSetRoyaltyBps(royaltyPercentToBps(Number(event.target.value)))}
                  disabled={draftLocked}
                />
              </label>
            </div>
            <div className='royalty-split-editor' data-disabled={draftLocked}>
              <div className='royalty-split-head'>
                <div>
                  <strong>{t('How revenue is shared')}</strong>
                  <span>
                    {isFreeAccess
                      ? t('Listening is free. Voluntary tips follow this distribution.')
                      : t('You receive the unassigned share. Choose the recipients of this recording’s Dotify revenue.')}
                  </span>
                </div>
                <button className='secondary-action compact-action' type='button' onClick={onAddRoyaltySplit} disabled={draftLocked}>
                  <Plus size={15} />
                  {t('Add recipient')}
                </button>
              </div>
              <div className='royalty-primary-row'>
                <span>{t('You receive')}</span>
                <strong>{additionalRoyaltySplits.length === 0 ? '100%' : formatRoyaltyPercent(royaltyBps + Math.max(0, remainingRoyaltyBps))}</strong>
              </div>
              {additionalRoyaltySplits.length > 0 && (
                <div className='royalty-split-list'>
                  {additionalRoyaltySplits.map((split, index) => {
                    const issue = addressErrors[index];
                    const labelId = 'release-recipient-label-' + index;
                    const errorId = 'release-recipient-error-' + index;
                    return (
                      <div className='royalty-split-row' key={split.id}>
                        <label>
                          <span>{t('Label')}</span>
                          <input
                            className='field'
                            value={split.label}
                            onChange={event => onUpdateRoyaltySplit(split.id, { label: event.target.value })}
                            disabled={draftLocked}
                          />
                        </label>
                        <label>
                          <span id={labelId}>{t('Payment address')}</span>
                          <input
                            className='field'
                            inputMode='text'
                            placeholder='0x…'
                            value={split.recipient}
                            aria-labelledby={labelId}
                            aria-invalid={Boolean(issue)}
                            aria-describedby={issue ? errorId : undefined}
                            onChange={event => onUpdateRoyaltySplit(split.id, { recipient: event.target.value })}
                            disabled={draftLocked}
                          />
                          {issue && (
                            <small id={errorId} className='release-price-error'>
                              {t.known(issue)}
                            </small>
                          )}
                        </label>
                        <label>
                          <span>{t('Share (%)')}</span>
                          <input
                            className='field'
                            type='number'
                            min={0}
                            max={100}
                            step={0.25}
                            aria-invalid={!issue && split.bps <= 0}
                            aria-describedby={!issue && !invalidAddress && split.bps <= 0 ? 'release-split-issue' : undefined}
                            value={royaltyBpsToPercent(split.bps)}
                            onChange={event => onUpdateRoyaltySplit(split.id, { bps: royaltyPercentToBps(Number(event.target.value)) })}
                            disabled={draftLocked}
                          />
                        </label>
                        <button
                          className='icon-action royalty-split-remove'
                          type='button'
                          aria-label={t('Remove {label}', { label: split.label || t('rights holder') })}
                          onClick={() => onRemoveRoyaltySplit(split.id)}
                          disabled={draftLocked}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
              {royaltySplitError && !addressErrors.includes(royaltySplitError) && (
                <p className='release-price-error' role='status' id='release-split-issue'>
                  {t.known(royaltySplitError)}
                </p>
              )}
              <div className='royalty-split-total' data-over-limit={remainingRoyaltyBps < 0}>
                <span>{t('Revenue split')}</span>
                <strong>
                  {remainingRoyaltyBps < 0
                    ? t('{total} · over 100%', { total: formatRoyaltyPercent(totalRoyaltyBps) })
                    : additionalRoyaltySplits.length === 0
                      ? t('You receive 100%')
                      : remainingRoyaltyBps === 0
                        ? t('100% assigned')
                        : t('{total} assigned · {remaining} returns to you', {
                            total: formatRoyaltyPercent(totalRoyaltyBps),
                            remaining: formatRoyaltyPercent(remainingRoyaltyBps)
                          })}
                </strong>
              </div>
            </div>
            {(accessMode !== 'human-free' || personhoodRehearsal) && (
              <div className='rights-status'>
                {offerIssue
                  ? t.known(offerIssue.message)
                  : accessMode === 'free'
                    ? t('Everyone can listen without an account or payment.')
                    : accessMode === 'human-free'
                      ? t('Local demo only. Lite confirms an account. Full verifies a person.')
                      : t('Listeners see the access price and recipients before they confirm payment.')}
              </div>
            )}
          </div>
        )}

        {releaseStep === 'review' && (
          <div ref={review} className='wizard-panel release-review' tabIndex={-1} role='group' aria-label={t('Final review')}>
            {(!fileHash || !audioSource) && <p className='error-box'>{t('Add an audio file before publishing.')}</p>}
            {hasDetailsErrors && (
              <div className='error-box' role='alert'>
                {Object.entries(detailsErrors).map(([field, message]) => (
                  <p key={field}>{t.known(message)}</p>
                ))}
                <button
                  className='secondary-action compact-action'
                  type='button'
                  onClick={() => {
                    correction.current = 'details';
                    setVisited({ title: true, artistName: true, description: true });
                    onSetReleaseStep('metadata');
                  }}
                >
                  {t('Complete track details')}
                </button>
              </div>
            )}
            {offerIssue && !publicationVisibility && (
              <div className='error-box' role='alert'>
                <p>{t.known(offerIssue.message)}</p>
                <button className='secondary-action compact-action' type='button' onClick={() => onSetReleaseStep('access')}>
                  {t('Choose listening access')}
                </button>
              </div>
            )}
            {priceError && (
              <div className='error-box' role='alert'>
                <p>{t.known(priceError)}</p>
                <button
                  className='secondary-action compact-action'
                  type='button'
                  onClick={() => {
                    correction.current = 'price';
                    onSetReleaseStep('access');
                  }}
                >
                  {t('Edit price')}
                </button>
              </div>
            )}
            <section className='release-review-summary' data-testid='release-preflight-panel' aria-label={t('Review before publishing')}>
              <div className='release-review-heading'>
                <span>{t('Final review')}</span>
                <h3>{title.trim() || t('Untitled')}</h3>
                <p>
                  {t('By')} {artistName.trim() || t('artist name needed')}
                </p>
              </div>
              <dl>
                {hasCover && (
                  <div>
                    <dt>{t('Public cover')}</dt>
                    <dd>{coverFileName ? <bdi>{coverFileName}</bdi> : t('Saved cover')}</dd>
                  </div>
                )}
                {releasePublicationFacts.map(fact => (
                  <div key={`${fact.label}-${fact.value}`}>
                    <dt>{t.known(fact.label)}</dt>
                    <dd>{t.known(fact.value)}</dd>
                  </div>
                ))}
              </dl>
              <div className='release-value-summary' data-testid='release-value-flow'>
                <h4>{t('How revenue is shared')}</h4>
                <dl>
                  {releaseValueFlowRows.map(row => (
                    <div key={`${row.label}-${row.value}`}>
                      <dt>{row.label}</dt>
                      <dd>{t.known(row.value)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              {draftConservationEnabled && artistRuntimeAddress && !draftLocked && <TrackConservation runtime={artistRuntimeAddress} draftHash={fileHash} />}
              <details className='artist-technical-disclosure'>
                <summary>{t('Track storage')}</summary>
                <p>
                  {conservationEnabled
                    ? t('Each track has its own schedule. After publication, check renewal under Tracks. Keep your original recording.')
                    : t('Keep your original recording. Storage is temporary during testing.')}
                </p>
              </details>
              <div className='release-review-editorial' data-testid='release-editorial-review'>
                <h4>{t('Track details')}</h4>
                <span>{t.known(releaseKindLabel(releaseMetadata.releaseKind))}</span>
                {releaseMetadata.projectTitle && <span>{releaseMetadata.projectTitle}</span>}
                {releaseMetadata.releaseDate && <span>{releaseMetadata.releaseDate}</span>}
                {releaseMetadata.genres.filter(Boolean).length > 0 && <span>{releaseMetadata.genres.filter(Boolean).join(' · ')}</span>}
                {creditCount > 0 && (
                  <span>{creditCount === 1 ? t('1 credited contributor(s)') : t('{count} credited contributor(s)', { count: creditCount })}</span>
                )}
              </div>
            </section>
            <details className='artist-technical-disclosure release-technical-review'>
              <summary>{t('Technical details')}</summary>
              <dl>
                {releaseTechnicalFacts.map(fact => (
                  <div key={`${fact.label}-${fact.value}`}>
                    <dt>{t.known(fact.label)}</dt>
                    <dd>
                      <TransactionFactValue fact={fact} />
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
            {publicationVisibility?.unconfirmed ? null : publicationVisibility?.schedule ? (
              <PublicationClock schedule={publicationVisibility.schedule} />
            ) : (
              <p id='artist-public-details' className='rights-status'>
                {hosted && hasCover && !coverCID
                  ? t('Dotify makes the track details and full cover public before you approve the track.')
                  : t('Dotify makes the track details public before you approve the track.')}
              </p>
            )}
            {royaltySplitError && (
              <div className='error-box' role='alert'>
                <p>{t.known(royaltySplitError)}</p>
                <button
                  type='button'
                  className='secondary-action compact-action'
                  onClick={() => {
                    correction.current = invalidAddress ? 'address' : 'split';
                    onSetReleaseStep('access');
                  }}
                >
                  {invalidAddress ? t('Edit payment address') : t('Edit payment split')}
                </button>
              </div>
            )}
          </div>
        )}

        <p className='rights-status' role='status' aria-live='polite'>
          {coverIssue ?? t.known(rightsStatus)}
        </p>
        {coverIssue && releaseStep !== 'assets' && !draftLocked && (
          <button type='button' className='secondary-action compact-action' onClick={() => onSetReleaseStep('assets')}>
            {t('Replace cover')}
          </button>
        )}

        <div className='wizard-actions'>
          <button className='secondary-action compact-action' type='button' onClick={onGoToPreviousStep} disabled={releaseStepIndex === 0}>
            {t('Back')}
          </button>
          {releaseStep === 'review' ? (
            <button
              className='primary-action compact-action'
              type='button'
              key='publish'
              data-testid='publish-release-button'
              aria-describedby={publicationVisibility ? undefined : 'artist-public-details'}
              onClick={publicationVisibility ? publicationVisibility.check : onRegisterRights}
              disabled={publicationVisibility ? publicationVisibility.checking : isRegistering || artistStudioLocked || !releaseCanPublish}
            >
              {publicationVisibility ? (
                publicationVisibility.checking ? (
                  <Disc3 size={16} className='spin' />
                ) : (
                  <RefreshCw size={16} />
                )
              ) : isRegistering ? (
                <Disc3 size={16} className='spin' />
              ) : (
                <BadgeCheck size={16} />
              )}
              {publicationVisibility
                ? publicationVisibility.checking
                  ? t('Checking visibility…')
                  : publicationVisibility.unconfirmed
                    ? t('Check again')
                    : t('Check visibility')
                : isRegistering
                  ? rightsStatus === 'Deleting preparation' || rightsStatus === 'Checking preparation'
                    ? t.known(rightsStatus)
                    : t('Publishing…')
                  : publicationQuarantined
                    ? t('Publishing paused')
                    : artistStudioLocked
                      ? t('Create profile first')
                      : t('Publish this track')}
            </button>
          ) : (
            <button
              className='primary-action compact-action'
              type='button'
              onClick={onGoToNextStep}
              disabled={releaseStep === 'access' && Boolean(priceError || offerIssue || royaltySplitError)}
            >
              {t('Continue')}
            </button>
          )}
        </div>
      </div>

      <div className='doc-panel release-preview-panel'>
        <PanelTitle icon={Library} title={t('Track preview')} />
        <div className='release-preview-card'>
          <div className='release-preview-cover'>
            <CoverImage src={coverSource} alt='' fallbackLabel={title || t('Untitled')} />
          </div>
          <div className='release-preview-copy'>
            <span className='release-preview-artist'>{artistName || t('Artist')}</span>
            <h2>{title || t('Untitled')}</h2>
            <p>{description || t('Add a short note to help listeners discover the world behind this track.')}</p>
            <div className='release-preview-meta'>
              <span>{t.known(releaseKindLabel(releaseMetadata.releaseKind))}</span>
              {releaseMetadata.projectTitle && <span>{releaseMetadata.projectTitle}</span>}
              {releaseMetadata.releaseDate && <span>{releaseMetadata.releaseDate}</span>}
            </div>
            <div className='access-badges'>
              <span>{accessMode ? t.known(accessModeLabelFromState(accessMode)) : t('Access to choose')}</span>
              {accessMode === 'classic' && <span>{`${t.decimal(priceDot)} ${nativePaymentSymbol}`}</span>}
              {accessMode === 'human-free' && <span>{t(personhoodLevel === 'DIM2' ? 'Free with Polkadot Full' : 'Free with Polkadot Lite or Full')}</span>}
            </div>
          </div>
        </div>
        <div className='rights-status'>
          {hosted && coverFileName
            ? t('The square crop may change when Dotify prepares your cover.')
            : t('This is how the track will appear to listeners. Storage and proof details remain available under Advanced.')}
        </div>
      </div>
    </section>
  );
}
