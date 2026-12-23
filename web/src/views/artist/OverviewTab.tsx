import { useState } from 'react';
import { ArrowRight, Disc3, RefreshCw, Upload, UserRoundPlus } from 'lucide-react';
import type { CatalogTrack } from '../../shared/types';
import { earningsHistoryStatus, type ReleaseEarnings } from '../../features/artist-studio/earnings';
import type { EarningsSummaryProps } from './EarningsSummary';
import type { ContributionHistoryState } from '../../features/donations/useContributionHistory';
import type { ArtistActivity } from '../../features/artist-studio/dashboard';
import { ArtistEarningsSummary } from './ArtistEarningsSummary';
import { DashboardActivity } from './DashboardActivity';
import { ReleaseEarningsList } from './ReleaseEarningsList';
import { StudioSleeve } from './StudioSleeve';
import { ArtistLiveRooms } from './ArtistLiveRooms';

type OverviewTabProps = {
  artistName: string;
  artistRuntimeAddress: `0x${string}` | null;
  artistRegistrationStatus: string;
  isRegisteringArtist: boolean;
  isRefreshingArtistRuntime: boolean;
  artistRegistrationAvailable: boolean;
  history: ContributionHistoryState;
  activity: ArtistActivity[];
  earnings: EarningsSummaryProps;
  releases: ReleaseEarnings[];
  onUpdateArtistName: (name: string) => void;
  onRegisterArtist: () => void;
  onRefreshArtistRuntime: () => void;
  onSetArtistTab: (tab: 'overview' | 'new' | 'releases' | 'royalties' | 'advanced' | 'rights') => void;
  onOpenRelease: (track: CatalogTrack) => void;
};

export function OverviewTab({
  artistName,
  artistRuntimeAddress,
  artistRegistrationStatus,
  isRegisteringArtist,
  isRefreshingArtistRuntime,
  artistRegistrationAvailable,
  history,
  activity,
  earnings,
  releases,
  onUpdateArtistName,
  onRegisterArtist,
  onRefreshArtistRuntime,
  onSetArtistTab,
  onOpenRelease
}: OverviewTabProps) {
  const [registrationConsented, setRegistrationConsented] = useState(false);
  const status = earningsHistoryStatus(earnings, history);
  const known = status === 'ready' || status === 'stale';
  const needsArtistProfile = !artistRuntimeAddress;
  const isNewArtist = !needsArtistProfile && releases.length === 0;
  const hasEarningsActivity = activity.length > 0 || earnings.generatedWei > 0n || earnings.claimableWei > 0n;
  const canRegisterProfile = artistRegistrationAvailable && artistName.trim().length > 0 && registrationConsented && !isRegisteringArtist;
  return (
    <div className='studio-overview'>
      {needsArtistProfile && (
        <section className='studio-profile-setup' aria-labelledby='studio-profile-setup-title'>
          <div>
            <span className='studio-next-label'>Your own releases</span>
            <h2 id='studio-profile-setup-title'>Create your artist space</h2>
            <p>You can already receive payments for collaborations. Create a profile to publish your own music.</p>
          </div>
          <div className='studio-profile-setup-form'>
            <label>
              <span>Artist name</span>
              <input className='field' value={artistName} onChange={event => onUpdateArtistName(event.target.value)} placeholder='Your artist name' />
            </label>
            <label className='consent-row'>
              <input
                type='checkbox'
                className='consent-checkbox'
                checked={registrationConsented}
                onChange={event => setRegistrationConsented(event.target.checked)}
              />
              <span>I understand and consent to shared listening on Dotify. People with access can play my music for others in live rooms.</span>
            </label>
            <button className='primary-action compact-action' type='button' onClick={onRegisterArtist} disabled={!canRegisterProfile}>
              {isRegisteringArtist ? <Disc3 size={16} className='spin' /> : <UserRoundPlus size={16} />}
              {isRegisteringArtist ? 'Creating...' : 'Create artist profile'}
            </button>
            {!artistRegistrationAvailable && <p className='registration-guidance'>{artistRegistrationStatus}</p>}
          </div>
        </section>
      )}
      {isNewArtist && (
        <section className='studio-next-step' data-first-release='true'>
          <StudioSleeve name={artistName} />
          <div>
            <span className='studio-next-label'>Your next step</span>
            <h2>
              Bring your first track to <em>life.</em>
            </h2>
            <p>Add audio and a cover, then choose who can listen and how earnings are shared.</p>
            <button className='primary-action' type='button' onClick={() => onSetArtistTab('new')} disabled={!artistRegistrationAvailable}>
              <Upload size={18} />
              Start your first release
            </button>
          </div>
        </section>
      )}
      {(!isNewArtist || hasEarningsActivity) && (
        <ArtistEarningsSummary earnings={earnings} history={history} runtime={artistRuntimeAddress} onDetails={() => onSetArtistTab('royalties')} />
      )}

      {(!isNewArtist || hasEarningsActivity) && (
        <div className='studio-overview-columns'>
          <section className='studio-works'>
            <div className='studio-section-head'>
              <div>
                <h2>Music you own</h2>
              </div>
              {releases.length > 0 && (
                <button className='text-action' onClick={() => onSetArtistTab('releases')}>
                  View all <ArrowRight size={16} />
                </button>
              )}
            </div>
            {releases.length === 0 ? (
              <p className='studio-empty'>Your published music will appear here.</p>
            ) : (
              <ReleaseEarningsList rows={releases.slice(0, 5)} known={known} symbol={earnings.symbol} onOpen={onOpenRelease} />
            )}
            {releases.length > 0 && (
              <div className='dashboard-catalog-foot'>
                <span>
                  {releases.filter(row => row.track.active !== false).length} live · {releases.filter(row => row.track.active === false).length} paused
                </span>
                <button className='text-action' onClick={() => onSetArtistTab('rights')}>
                  Manage listening terms <ArrowRight size={15} />
                </button>
              </div>
            )}
          </section>
          <DashboardActivity
            incomplete={status === 'unavailable'}
            activity={activity}
            symbol={earnings.symbol}
            known={known}
            onDetails={() => onSetArtistTab('royalties')}
          />
        </div>
      )}
      {releases.length > 0 && <ArtistLiveRooms tracks={releases.map(row => row.track)} runtime={artistRuntimeAddress} />}

      {!needsArtistProfile && (
        <details className='studio-technical studio-profile-settings'>
          <summary>Artist name and profile status</summary>
          <p>This name is saved on this device for future releases. Published credits stay the same.</p>
          <label>
            <span>Artist name</span>
            <input className='field' value={artistName} onChange={event => onUpdateArtistName(event.target.value)} />
          </label>
          <p className='rights-status'>{artistRegistrationStatus}</p>
          <button className='secondary-action' type='button' onClick={onRefreshArtistRuntime} disabled={isRefreshingArtistRuntime}>
            {isRefreshingArtistRuntime ? <Disc3 size={16} className='spin' /> : <RefreshCw size={16} />}Refresh status
          </button>
        </details>
      )}
    </div>
  );
}
