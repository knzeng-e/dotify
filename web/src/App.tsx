import { useAppCopy } from './i18n/app';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';

import { deployments } from './shared/config/deployments';
import { useTrackAura } from './features/player/useTrackAura';
import { runtimeIdentityKey } from './features/identity/walletIdentity';
import { useNavigation, useCatalogContext, useSessionContext, useArtistStudio, useWalletContext } from './app/providers';

import { ListenerShell } from './views/ListenerShell';
// Listeners never download the artist studio views; the artist portal loads
// them on entry.
const ArtistShell = lazy(() => import('./views/ArtistShell').then(module => ({ default: module.ArtistShell })));

// ── App ────────────────────────────────────────────────────────────────────────
// App is the shell switch: the provider stack (app/providers) owns all state, and
// the two shells (ListenerShell, ArtistShell) own their render trees. App only
// picks the shell and runs the handful of effects that span both shells.

export default function App() {
  const t = useAppCopy();
  const { activeView, isArtistPortal, publicArtistName } = useNavigation();
  const catalog = useCatalogContext();
  const session = useSessionContext();
  const { artistConsole } = useArtistStudio();
  const { activeEvmAddress, connectedWallet, ethRpcUrl, expectedChainId } = useWalletContext();
  const connectedArtistIdentity = runtimeIdentityKey(connectedWallet);
  const directoryAddress = deployments.directory;

  // Provider methods close over each render. Refresh on identity and route
  // transitions only, using the latest committed version of the methods.
  const actions = useRef({ artistConsole, session, catalog });
  useLayoutEffect(() => {
    actions.current = { artistConsole, session, catalog };
  });

  // Tear down the room and revoke object URLs on exit.
  useEffect(() => {
    return () => {
      actions.current.session.destroySession();
      actions.current.catalog.clearObjectUrls();
    };
  }, []);

  // Shared Score structure, Living Light presentation: the layout grammar of
  // the Shared Score redesign stays, and the whole field is bathed in the
  // active track's aura (styles/aura.css).
  useEffect(() => {
    document.body.classList.add('dotify-shared-score');
    return () => document.body.classList.remove('dotify-shared-score');
  }, []);

  useTrackAura(catalog.trackInfo ?? catalog.catalogTracks.find(track => track.id === catalog.selectedTrackId) ?? null, publicArtistName);

  useEffect(() => {
    // Runtime identity is needed in the account and artist surfaces. Deferring
    // this authoritative read keeps catalog browsing and shared-room arrival
    // independent from Product CDM availability, even when Product has already
    // supplied an account to the app shell.
    if (!connectedArtistIdentity) {
      actions.current.artistConsole.clearArtistRuntime();
      return;
    }
    if (!isArtistPortal && activeView !== 'you') return;
    // useArtistIdentity isolates network and wallet changes synchronously.
    // Keep the last known runtime visible during a same-account refresh.
    void actions.current.artistConsole.refreshArtistRuntime();
  }, [activeEvmAddress, activeView, connectedArtistIdentity, directoryAddress, ethRpcUrl, expectedChainId, isArtistPortal]);

  return isArtistPortal ? (
    <Suspense
      fallback={
        <p className='app-loading' role='status'>
          {t('Opening the artist studio…')}
        </p>
      }
    >
      <ArtistShell />
    </Suspense>
  ) : (
    <ListenerShell />
  );
}
