import { ChevronDown, Disc3, ExternalLink, FileSignature, Music2, RefreshCw, UserRoundPlus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { SupportAgreements } from './SupportAgreements';
import { StudioSleeve } from './StudioSleeve';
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
  const { artistName, setArtistName } = useReleaseForm();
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
  const [consented, setConsented] = useState(false);
  const [openAgreement, setOpenAgreement] = useState(false);
  const releases = connectedWallet ? catalog.allCatalogTracks.filter(track => isTrackManagedByArtist(track, activeEvmAddress, artistName)).length : 0;
  const canRegister = Boolean(
    artistRegistrationAvailable && connectedWallet && artistName.trim() && consented && !isRegisteringArtist && !isRefreshingArtistRuntime
  );
  const showStatus =
    !artistPublicationQuarantined && (connectedWallet || !artistRegistrationAvailable) && artistRegistrationStatus !== 'Artist space not created yet';

  return (
    <div className='artist-onboarding'>
      {artistPublicationQuarantined && (
        <div className='artist-publication-quarantine' role='status'>
          <strong>Artist publishing is temporarily paused.</strong>
          <span>{artistPublicationQuarantineReason}</span>
        </div>
      )}
      <section className='studio-welcome' aria-labelledby='artist-claim-title'>
        <div className='studio-intro'>
          <div className='artist-claim-kicker'>
            <Music2 size={16} aria-hidden='true' /> Dotify for Artists
          </div>
          <h1 id='artist-claim-title'>
            Your music,
            <br />
            <em>your terms.</em>
          </h1>
          <p>Choose who can listen to each release and how to share the earnings.</p>
          <StudioSleeve name={artistName} />
        </div>
        <div className='studio-enrol' id='claim-profile'>
          <h2>Create your artist profile</h2>
          {connectedWallet ? (
            <div className='studio-signing-account'>
              <Wallet size={18} aria-hidden='true' />
              <div>
                <span>Approves your releases</span>
                <strong dir='auto'>{connectedWallet.label}</strong>
              </div>
              <a
                className='verify-link'
                href={getBlockscoutAddressUrl(activeEvmAddress)}
                target='_blank'
                rel='noreferrer'
                aria-label={`View publishing address ${shortenAddress(activeEvmAddress)} on the explorer`}
                title={activeEvmAddress}
              >
                <ExternalLink size={16} aria-hidden='true' />
              </a>
            </div>
          ) : (
            <div className='studio-connect'>
              <p>Choose the account that will approve your releases.</p>
              <button className='primary-action' type='button' onClick={() => openWalletModal('artist')}>
                <Wallet size={17} aria-hidden='true' /> Use my account
              </button>
            </div>
          )}
          <label className='studio-artist-name'>
            <span>Artist name</span>
            <input
              type='text'
              className='field'
              data-testid='artist-name-input'
              placeholder='The name listeners will see'
              value={artistName}
              autoComplete='off'
              dir='auto'
              onChange={event => artistConsole.updateArtistName(event.target.value, setArtistName)}
              disabled={isRegisteringArtist}
            />
          </label>
          <label className='consent-row'>
            <input
              type='checkbox'
              className='consent-checkbox'
              checked={consented}
              disabled={!connectedWallet || isRegisteringArtist}
              onChange={event => setConsented(event.target.checked)}
            />
            <span>
              <strong>I understand and consent to shared listening.</strong>
              People with access can play my music for others in live rooms.
            </span>
          </label>
          {releases > 0 && (
            <p className='info-box'>
              We found {releases} release{releases === 1 ? '' : 's'} for this account. Check for an existing profile before creating one.
            </p>
          )}
          {showStatus && (
            <p className='registration-status' role='status'>
              {artistRegistrationStatus}
            </p>
          )}
          <button
            className={connectedWallet ? 'primary-action' : 'secondary-action'}
            type='button'
            data-testid='create-artist-profile'
            onClick={artistConsole.registerArtist}
            disabled={!canRegister}
          >
            {isRegisteringArtist ? <Disc3 size={17} className='spin' /> : <UserRoundPlus size={17} />}
            {isRegisteringArtist ? 'Creating profile…' : 'Create artist profile'}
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
                {isRefreshingArtistRuntime ? 'Checking…' : 'Check for an existing profile'}
              </button>
              <button
                type='button'
                className='text-action'
                aria-expanded={openAgreement}
                aria-controls='collaborator-workspace'
                onClick={() => setOpenAgreement(open => !open)}
              >
                <FileSignature size={16} aria-hidden='true' />
                {openAgreement ? 'Close collaborator workspace' : 'Review a collaborator agreement'}
                <ChevronDown size={15} aria-hidden='true' />
              </button>
            </div>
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
