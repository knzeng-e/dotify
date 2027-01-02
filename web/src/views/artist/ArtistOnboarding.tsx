import { trackCountLabel } from '../../i18n/trackCount';
import { useStudioCopy } from '../../i18n/studioViews';
import { ChevronDown, Disc3, ExternalLink, FileSignature, Music2, RefreshCw, UserRoundPlus, Wallet } from 'lucide-react';
import { useMemo, useState } from 'react';
import { SupportAgreements } from './SupportAgreements';
import { StudioSleeve } from './StudioSleeve';
import { SharedListeningConsent } from './SharedListeningConsent';
import { PublishingPause } from './PublishingPause';
import { useContributionHistory } from '../../features/donations/useContributionHistory';
import { getBlockscoutAddressUrl } from '../../shared/utils/explorer';
import { shortenAddress } from '../../shared/utils/format';
import { isTrackManagedByArtist } from '../../features/catalog/trackModel';
import { useReleaseForm, useWalletContext, useUiFeedback, useCatalogContext, useArtistStudio } from '../../app/providers';

function CollaboratorAgreement() {
  const history = useContributionHistory();
  return <SupportAgreements tracks={[]} history={history} />;
}

export function ArtistOnboarding() {
  const t = useStudioCopy();
  const { artistName, setArtistName, scope } = useReleaseForm();
  const { connectedWallet, activeEvmAddress } = useWalletContext();
  const { openWalletModal } = useUiFeedback();
  const catalog = useCatalogContext();
  const { artistConsole } = useArtistStudio();
  const {
    artistRegistrationStatus,
    isRegisteringArtist,
    isRefreshingArtistRuntime,
    artistRegistrationConfigured,
    artistRegistrationAvailable,
    artistPublicationQuarantined,
    artistPublicationQuarantineReason
  } = artistConsole;
  // Returning after an account/network switch also needs a fresh choice.
  const visit = useMemo(() => ({ scope }), [scope]);
  const [consent, setConsent] = useState<typeof visit | null>(null);
  const consented = consent === visit;
  const [openAgreement, setOpenAgreement] = useState(false);
  const releases = connectedWallet ? catalog.allCatalogTracks.filter(track => isTrackManagedByArtist(track, activeEvmAddress, artistName)).length : 0;
  const canRegister = Boolean(
    artistRegistrationAvailable && connectedWallet && artistName.trim() && consented && !isRegisteringArtist && !isRefreshingArtistRuntime
  );
  const showStatus =
    !artistPublicationQuarantined && (connectedWallet || !artistRegistrationAvailable) && artistRegistrationStatus !== 'Artist space not created yet';

  return (
    <div className='artist-onboarding'>
      <section className='studio-welcome' aria-labelledby='artist-claim-title'>
        <div className='studio-intro'>
          <div className='artist-claim-kicker'>
            <Music2 size={16} aria-hidden='true' /> {t('Dotify for Artists')}
          </div>
          <h1 id='artist-claim-title'>
            {t('Your music,')}
            <br />
            <em>{t('your terms.')}</em>
          </h1>
          <p>{t('Choose who can listen to each track and how to share the earnings.')}</p>
          <StudioSleeve name={artistName} />
        </div>
        <div className='studio-enrol' id='claim-profile'>
          <h2>{t('Create your artist profile')}</h2>
          {artistPublicationQuarantined && <PublishingPause reason={artistPublicationQuarantineReason} />}
          {connectedWallet ? (
            <div className='studio-signing-account'>
              <Wallet size={18} aria-hidden='true' />
              <div>
                <span>{t('Approves publication')}</span>
                <strong dir='auto'>{connectedWallet.label}</strong>
              </div>
              <a
                className='verify-link'
                href={getBlockscoutAddressUrl(activeEvmAddress)}
                target='_blank'
                rel='noreferrer'
                aria-label={t('View publishing address {address} on the explorer', { address: shortenAddress(activeEvmAddress) })}
                title={activeEvmAddress}
              >
                <ExternalLink size={16} aria-hidden='true' />
              </a>
            </div>
          ) : (
            <div className='studio-connect'>
              <p>{t('Choose the account that will approve publication.')}</p>
              <button className='primary-action' type='button' onClick={() => openWalletModal('artist')}>
                <Wallet size={17} aria-hidden='true' /> {t('Use my account')}
              </button>
            </div>
          )}
          <label className='studio-artist-name'>
            <span>{t('Artist name')}</span>
            {/* A visitor's credit has no network yet. A late chain lookup
                must not replace the focused input while they type. */}
            <input
              type='text'
              key={connectedWallet ? scope : undefined}
              className='field'
              data-testid='artist-name-input'
              placeholder={t('The name listeners will see')}
              value={artistName}
              autoComplete='off'
              dir='auto'
              onChange={event => artistConsole.updateArtistName(event.target.value, setArtistName)}
              disabled={isRegisteringArtist}
            />
          </label>
          <SharedListeningConsent
            checked={consented}
            disabled={!connectedWallet || isRegisteringArtist}
            onChange={checked => setConsent(checked ? visit : null)}
          />
          {releases > 0 && (
            <p className='info-box'>
              {t('We found {tracks} for this account. Check for an existing profile before creating one.', { tracks: trackCountLabel(t, releases) })}
            </p>
          )}
          <button
            className={connectedWallet ? 'primary-action' : 'secondary-action'}
            type='button'
            data-testid='create-artist-profile'
            onClick={() => {
              // The name may have been typed before the wallet connected.
              artistConsole.updateArtistName(artistName, setArtistName);
              void artistConsole.registerArtist();
            }}
            disabled={!canRegister}
          >
            {isRegisteringArtist ? <Disc3 size={17} className='spin' /> : <UserRoundPlus size={17} />}
            {isRegisteringArtist ? t('Creating profile…') : t('Create artist profile')}
          </button>
          {connectedWallet && (
            <div className='studio-returning'>
              <button
                className='text-action'
                type='button'
                onClick={() => void artistConsole.refreshArtistRuntime(true)}
                disabled={isRefreshingArtistRuntime || !artistRegistrationConfigured || isRegisteringArtist}
              >
                <RefreshCw size={15} className={isRefreshingArtistRuntime ? 'spin' : undefined} aria-hidden='true' />
                {isRefreshingArtistRuntime ? t('Checking…') : t('Check for an existing profile')}
              </button>
              <button
                type='button'
                className='text-action'
                aria-expanded={openAgreement}
                aria-controls='collaborator-workspace'
                onClick={() => setOpenAgreement(open => !open)}
              >
                <FileSignature size={16} aria-hidden='true' />
                {openAgreement ? t('Close collaborator workspace') : t('Review a collaborator agreement')}
                <ChevronDown size={15} aria-hidden='true' />
              </button>
            </div>
          )}
          {/* A late profile lookup must not move any action under a held pointer. */}
          {showStatus && (
            <p className='registration-status' role='status'>
              {t.known(artistRegistrationStatus)}
            </p>
          )}
        </div>
      </section>
      {connectedWallet && (
        <div id='collaborator-workspace' hidden={!openAgreement}>
          {openAgreement && <CollaboratorAgreement />}
        </div>
      )}
    </div>
  );
}
