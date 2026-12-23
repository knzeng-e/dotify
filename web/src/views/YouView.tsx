import { MyArtists } from '../features/artist-month/MyArtists';
import { pilotEnabled } from '../features/artist-month/pilot';
import { useNavigation } from '../app/providers/NavigationProvider';
import { ListeningProfile } from '../components/ListeningProfile';
import { lagonEnabled } from '../app/lagon';
import { ArrowRight, ExternalLink, Mic2, Music2, Sparkles, Users, Wallet } from 'lucide-react';

import { AboutDotify } from '../components/AboutDotify';
import { ProductionReadinessPanel, type ProductionReadinessPanelProps } from '../components/ProductionReadinessPanel';
import type { WalletState } from '../hooks/useWallet';
import { getBlockscoutAddressUrl } from '../shared/utils/explorer';

import { ContributionHistory } from './artist/ContributionHistory';
type AccountSupportedArtist = { artist: string; artistAddress?: `0x${string}`; trackCount: number };
type AccountPaidTrack = { id: string; title: string; artist: string; accessVerified: boolean };

type YouViewProps = {
  onFavorites?: () => void;
  walletState: WalletState;
  artistName: string;
  artistRuntimeAddress: `0x${string}` | null;
  artistReleaseCount: number;
  supportedArtists: AccountSupportedArtist[];
  paidTracks: AccountPaidTrack[];
  productionReadiness: ProductionReadinessPanelProps | null;
  onOpenArtistStudio: () => void;
  onShowWalletModal: () => void;
};

export function YouView({
  onFavorites,
  walletState,
  artistName,
  artistRuntimeAddress,
  artistReleaseCount,
  supportedArtists,
  paidTracks,
  productionReadiness,
  onOpenArtistStudio,
  onShowWalletModal
}: YouViewProps) {
  const { openArtistProfile, navigateToView } = useNavigation();
  const wallet = walletState.status === 'connected' ? walletState.wallet : null;
  const isConnected = wallet !== null;
  const identityAddress = wallet?.substrateAddress ?? wallet?.evmAddress ?? '';
  const isArtist = Boolean(artistRuntimeAddress);

  return (
    <section className='you-view' aria-labelledby='you-view-title'>
      <header className='you-hero'>
        <div className='you-hero-heading'>
          <h2 id='you-view-title'>
            Your <em>music.</em>
          </h2>
          <AboutDotify />
        </div>
        {lagonEnabled && onFavorites && <ListeningProfile key={identityAddress} onFavorites={onFavorites} />}
      </header>

      {pilotEnabled && <MyArtists open={openArtistProfile} />}
      <div className='you-layout'>
        {!isConnected ? (
          <section className='you-panel you-invitation' aria-label='Your collection'>
            <Music2 size={28} aria-hidden='true' />
            <h3>Your collection</h3>
            <p>Connect to see the music you have unlocked and the artists you support.</p>
            <button className='primary-action' type='button' onClick={onShowWalletModal}>
              Connect your account
            </button>
          </section>
        ) : (
          <section className='you-panel account-dashboard' aria-labelledby='account-dashboard-title'>
            <div className='account-dashboard-head'>
              <span className='you-panel-icon'>
                <Music2 size={18} />
              </span>
              <div>
                <h3 id='account-dashboard-title' tabIndex={-1}>
                  Your collection
                </h3>
                <p>{paidTracks.length ? 'These are the payments we could confirm for this account.' : 'Tracks you pay for will appear here.'}</p>
              </div>
              {paidTracks.length > 0 && (
                <div className='account-summary' aria-label='Music summary'>
                  <span>
                    <strong className='tnum'>{paidTracks.length}</strong>
                    paid track{paidTracks.length === 1 ? '' : 's'}
                  </span>
                  <span>
                    <strong className='tnum'>{supportedArtists.length}</strong>
                    artist{supportedArtists.length === 1 ? '' : 's'}
                  </span>
                </div>
              )}
            </div>

            {!paidTracks.length ? (
              <button type='button' className='text-action' onClick={() => navigateToView('listen')}>
                Explore music <ArrowRight size={16} />
              </button>
            ) : (
              <div className='account-detail-grid'>
                <section className='account-detail-section' id='account-unlocked-tracks' tabIndex={-1} aria-labelledby='account-unlocked-title'>
                  <div className='account-detail-title'>
                    <Music2 size={16} />
                    <h4 id='account-unlocked-title'>Tracks you paid for</h4>
                  </div>

                  <div className='account-detail-list'>
                    {paidTracks.map(track => (
                      <div className='account-detail-row' key={track.id}>
                        <span>
                          <strong>{track.title}</strong>
                          <small>{track.artist}</small>
                        </span>
                        <span className='support-record-label'>{track.accessVerified ? 'Access verified' : 'Access not verified'}</span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className='account-detail-section' id='account-artists-backed' tabIndex={-1} aria-labelledby='account-artists-title'>
                  <div className='account-detail-title'>
                    <Users size={16} />
                    <h4 id='account-artists-title'>Artists in your collection</h4>
                  </div>

                  <div className='account-detail-list'>
                    {supportedArtists.map(artist => (
                      <div className='account-detail-row' key={artist.artistAddress ?? artist.artist}>
                        <span>
                          <strong>{artist.artist}</strong>
                          <small>
                            {artist.trackCount} paid track{artist.trackCount === 1 ? '' : 's'}
                          </small>
                        </span>
                        {artist.artistAddress && (
                          <a
                            className='icon-link'
                            href={getBlockscoutAddressUrl(artist.artistAddress)}
                            target='_blank'
                            rel='noreferrer'
                            aria-label={`Open ${artist.artist} on Blockscout`}
                          >
                            <ExternalLink size={14} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}
          </section>
        )}

        <aside className='you-side' aria-label='Your artist and confirmation spaces'>
          <button
            className={'you-panel ' + (isArtist ? 'artist-studio-card' : 'artist-setup-card')}
            type='button'
            onClick={onOpenArtistStudio}
            aria-label={isArtist ? `Open ${artistName} Studio` : 'Set up your artist studio'}
          >
            <span className='you-panel-head'>
              <span className='you-panel-icon lime'>{isArtist ? <Mic2 size={18} /> : <Sparkles size={18} />}</span>
              <span className='you-destination'>
                <strong>{isArtist ? artistName : 'Artist studio'}</strong>
                <span>{isArtist ? `Open Studio · ${artistReleaseCount} release${artistReleaseCount === 1 ? '' : 's'}` : 'Share your first release'}</span>
              </span>
              <ArrowRight className='you-card-arrow' size={18} />
            </span>
          </button>
          {isConnected && (
            <button className='you-panel wallet-pass-panel' type='button' onClick={onShowWalletModal} aria-label={`Manage wallet · ${wallet.label}`}>
              <span className='you-panel-head'>
                <span className='you-panel-icon'>
                  <Wallet size={18} />
                </span>
                <span className='you-destination'>
                  <strong>{wallet.label}</strong>
                  <span>Manage wallet · {wallet.method === 'product-host' ? 'Polkadot app' : 'Browser wallet'}</span>
                </span>
                <ArrowRight className='you-card-arrow' size={18} />
              </span>
            </button>
          )}
          {productionReadiness && <ProductionReadinessPanel {...productionReadiness} />}
        </aside>
      </div>
      <ContributionHistory personal />
    </section>
  );
}
