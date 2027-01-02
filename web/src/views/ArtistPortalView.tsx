// Artist portal shell - the /artists screen chrome (topbar + layout + modals).
// The artist content (ArtistConsole / ArtistOnboarding) is passed in as children;
// the wallet + transaction modals are self-contained (context-driven), so they
// render here directly rather than being threaded down from App.

import { useStudioCopy } from '../i18n/studioViews';
import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { TopBar } from '../components/TopBar';
import { ToastRegion } from '../components/ToastRegion';
import { PlayerDockSurface } from '../components/PlayerDockSurface';
import { AccountWalletModal } from '../components/AccountWalletModal';
import { TransactionModal } from '../components/TransactionModal';
import { useNavigation } from '../app/providers/NavigationProvider';

export function ArtistPortalView({ children }: { children: ReactNode }) {
  const t = useStudioCopy();
  const { navigateToView } = useNavigation();
  const openListener = () => navigateToView('listen');
  return (
    <>
      <div className='app-shell artist-portal-shell'>
        <a className='skip-link' href='#artist-main'>
          {t('Skip to studio')}
        </a>
        <TopBar
          className='artist-portal-topbar'
          brandHref='/'
          onBrandClick={openListener}
          brandAriaLabel={t('Dotify home')}
          navAriaLabel={t('Artist portal actions')}
        >
          <a
            className='artist-entry-link'
            href='/'
            aria-label={t('Listener app')}
            title={t('Listener app')}
            onClick={event => {
              event.preventDefault();
              openListener();
            }}
          >
            <ArrowLeft size={18} />
            <span className='artist-entry-label'>{t('Listener app')}</span>
          </a>
        </TopBar>

        <AccountWalletModal />
        <TransactionModal inStudio />

        <main className='artist-portal-main' id='artist-main'>
          {children}
        </main>

        <PlayerDockSurface />
        <ToastRegion />
      </div>
    </>
  );
}
