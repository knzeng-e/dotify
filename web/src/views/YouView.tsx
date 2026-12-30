import { trackCountLabel } from '../i18n/trackCount';
import { StorageReminder } from '../features/artist-studio/StorageReminder';
import { MyArtists } from '../features/artist-month/MyArtists';
import { pilotEnabled } from '../features/artist-month/pilot';
import { useNavigation } from '../app/providers/NavigationProvider';
import { ListeningProfile } from '../components/ListeningProfile';
import { lagonEnabled } from '../app/lagon';
import { ArrowRight, Mic2, Music2, Sparkles, Wallet } from 'lucide-react';

import { LanguageSettings } from '../components/LanguageSettings';
import { useAppCopy } from '../i18n/app';
import { AboutDotify } from '../components/AboutDotify';
import { ProductionReadinessPanel, type ProductionReadinessPanelProps } from '../components/ProductionReadinessPanel';
import type { WalletState } from '../hooks/useWallet';
import { AccountCollection } from '../components/AccountCollection';
import type { CatalogTrack } from '../shared/types';

import { ContributionHistory } from './artist/ContributionHistory';

type YouViewProps = {
  onFavorites?: () => void;
  walletState: WalletState;
  artistName: string;
  artistRuntimeAddress: `0x${string}` | null;
  artistReleaseCount: number;
  onInspectTrack: (track: CatalogTrack) => void;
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
  onInspectTrack,
  productionReadiness,
  onOpenArtistStudio,
  onShowWalletModal
}: YouViewProps) {
  const t = useAppCopy();
  const { openArtistProfile } = useNavigation();
  const wallet = walletState.status === 'connected' ? walletState.wallet : null;
  const isConnected = wallet !== null;
  const identityAddress = wallet?.substrateAddress ?? wallet?.evmAddress ?? '';
  const isArtist = Boolean(artistRuntimeAddress);

  return (
    <section className='you-view' aria-labelledby='you-view-title'>
      <header className='you-hero'>
        <div className='you-hero-heading'>
          <h2 id='you-view-title'>
            {t('Your')} <em>{t('music.')}</em>
          </h2>
          <div className='you-settings'>
            <AboutDotify />
            <LanguageSettings />
          </div>
        </div>
        {lagonEnabled && onFavorites && <ListeningProfile key={identityAddress} onFavorites={onFavorites} />}
      </header>

      {pilotEnabled && <MyArtists open={openArtistProfile} />}
      <div className='you-layout'>
        {!isConnected ? (
          <section className='you-panel you-invitation' aria-label={t('Your collection')}>
            <Music2 size={28} aria-hidden='true' />
            <h3>{t('Your collection')}</h3>
            <p>{t('Connect to see the music you have unlocked and the artists you support.')}</p>
            <button className='primary-action' type='button' onClick={onShowWalletModal}>
              {t('Connect your account')}
            </button>
          </section>
        ) : (
          <AccountCollection onInspect={onInspectTrack} />
        )}

        <aside className='you-side' aria-label={t('Your artist and confirmation spaces')}>
          <button
            className={'you-panel ' + (isArtist ? 'artist-studio-card' : 'artist-setup-card')}
            type='button'
            onClick={onOpenArtistStudio}
            aria-label={isArtist ? t('Open {name} Studio', { name: artistName }) : t('Set up your artist studio')}
          >
            <span className='you-panel-head'>
              <span className='you-panel-icon lime'>{isArtist ? <Mic2 size={18} /> : <Sparkles size={18} />}</span>
              <span className='you-destination'>
                <strong>{isArtist ? artistName : t('Artist studio')}</strong>
                <span>{isArtist ? t('Open Studio · {tracks}', { tracks: trackCountLabel(t, artistReleaseCount) }) : t('Publish a track')}</span>
              </span>
              <ArrowRight className='you-card-arrow' size={18} />
            </span>
          </button>
          {import.meta.env.VITE_DOTIFY_ARTIST_RENEWALS === 'true' && wallet && artistRuntimeAddress && (
            <StorageReminder key={[identityAddress, artistRuntimeAddress, wallet.method, wallet.chainId].join(':')} runtime={artistRuntimeAddress} />
          )}
          {isConnected && (
            <button
              className='you-panel wallet-pass-panel'
              type='button'
              onClick={onShowWalletModal}
              aria-label={t('Manage wallet · {name}', { name: wallet.label })}
            >
              <span className='you-panel-head'>
                <span className='you-panel-icon'>
                  <Wallet size={18} />
                </span>
                <span className='you-destination'>
                  <strong>{wallet.label}</strong>
                  <span>{t('Manage wallet')}</span>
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
