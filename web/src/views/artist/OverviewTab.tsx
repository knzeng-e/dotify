import { useStudioCopy } from '../../i18n/studioViews';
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
import { SharedListeningConsent } from './SharedListeningConsent';
import { ArtistLiveRooms } from './ArtistLiveRooms';
import { StudioTools } from './StudioTools';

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
  const t = useStudioCopy();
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
            <span className='studio-next-label'>{t('Your own tracks')}</span>
            <h2 id='studio-profile-setup-title'>{t('Create your artist space')}</h2>
            <p>{t('You can already receive payments for collaborations. Create a profile to publish your own music.')}</p>
          </div>
          <div className='studio-profile-setup-form'>
            <label>
              <span>{t('Artist name')}</span>
              <input className='field' value={artistName} onChange={event => onUpdateArtistName(event.target.value)} placeholder={t('Your artist name')} />
            </label>
            <SharedListeningConsent checked={registrationConsented} disabled={isRegisteringArtist} onChange={setRegistrationConsented} />
            <button className='primary-action compact-action' type='button' onClick={onRegisterArtist} disabled={!canRegisterProfile}>
              {isRegisteringArtist ? <Disc3 size={16} className='spin' /> : <UserRoundPlus size={16} />}
              {isRegisteringArtist ? t('Creating...') : t('Create artist profile')}
            </button>
            {!artistRegistrationAvailable && <p className='registration-guidance'>{t.known(artistRegistrationStatus)}</p>}
          </div>
        </section>
      )}
      {isNewArtist && (
        <section className='studio-next-step' data-first-release='true'>
          <StudioSleeve name={artistName} />
          <div>
            <span className='studio-next-label'>{t('Your next step')}</span>
            <h2>
              {t('Bring your first track to')} <em>{t('life.')}</em>
            </h2>
            <p>{t('Add audio and a cover, then choose who can listen and how earnings are shared.')}</p>
            <button className='primary-action' type='button' onClick={() => onSetArtistTab('new')} disabled={!artistRegistrationAvailable}>
              <Upload size={18} />
              {t('Publish a track')}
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
                <h2>{t('Music you own')}</h2>
              </div>
              {releases.length > 0 && (
                <button className='text-action' onClick={() => onSetArtistTab('releases')}>
                  {t('View all')} <ArrowRight size={16} />
                </button>
              )}
            </div>
            {releases.length === 0 ? (
              <p className='studio-empty'>{t('Your published music will appear here.')}</p>
            ) : (
              <ReleaseEarningsList rows={releases.slice(0, 5)} known={known} symbol={earnings.symbol} onOpen={onOpenRelease} />
            )}
            {releases.length > 0 && (
              <div className='dashboard-catalog-foot'>
                <span>
                  {releases.filter(row => row.track.active !== false).length} {t('live ·')} {releases.filter(row => row.track.active === false).length}{' '}
                  {t('paused')}
                </span>
                <button className='text-action' onClick={() => onSetArtistTab('rights')}>
                  {t('Manage listening terms')} <ArrowRight size={15} />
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
      {artistRuntimeAddress && import.meta.env.VITE_DOTIFY_ARTIST_INVENTORY === 'true' && <StudioTools runtime={artistRuntimeAddress} />}

      {!needsArtistProfile && (
        <details className='studio-technical studio-profile-settings'>
          <summary>{t('Artist name and profile status')}</summary>
          <p>{t('This name is saved on this device for future tracks. Published credits stay the same.')}</p>
          <label>
            <span>{t('Artist name')}</span>
            <input className='field' value={artistName} onChange={event => onUpdateArtistName(event.target.value)} />
          </label>
          <p className='rights-status'>{t.known(artistRegistrationStatus)}</p>
          <button className='secondary-action' type='button' onClick={onRefreshArtistRuntime} disabled={isRefreshingArtistRuntime}>
            {isRefreshingArtistRuntime ? <Disc3 size={16} className='spin' /> : <RefreshCw size={16} />}
            {t('Refresh status')}
          </button>
        </details>
      )}
    </div>
  );
}
