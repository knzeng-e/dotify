// Artist shell - the /artists mount point. Both children (ArtistConsole,
// ArtistOnboarding) are self-contained via context, so this shell is just the
// portal-gated effects (royalty refresh, stored-name sync on entry) and the
// console-vs-onboarding switch. Global artist-identity effects that also feed the
// listener account view (runtime resolution, initial name sync) live in App.

import { StudioRehearsal } from '../features/artist-month/StudioRehearsal';
import { pilotEnabled } from '../features/artist-month/pilot';
import { useEffect, useLayoutEffect } from 'react';
import { useVisibleRefresh } from '../hooks/useVisibleRefresh';
import { getStoredArtistName } from '../hooks/useArtistConsole';
import { useReleaseForm, useWalletContext, useArtistStudio } from '../app/providers';
import { ArtistPortalView } from './ArtistPortalView';
import { ArtistConsole } from './artist/ArtistConsole';
import { ArtistOnboarding } from './artist/ArtistOnboarding';
import '../styles/artist-dashboard.css';
import '../styles/studio-profile.css';
import '../styles/studio-workspace.css';

export function ArtistShell() {
  const { setArtistName } = useReleaseForm();
  const { connectedWallet, activeEvmAddress } = useWalletContext();
  const { artistConsole } = useArtistStudio();
  useVisibleRefresh(() => artistConsole.refreshArtistRoyalties(), connectedWallet ? artistConsole.royaltyScope : null);

  // Re-sync the stored artist name on entering the portal / switching accounts.
  useEffect(() => {
    const storedName = getStoredArtistName(activeEvmAddress);
    if (storedName) setArtistName(storedName);
  }, [activeEvmAddress, setArtistName]);

  const showConsole = Boolean(connectedWallet && (artistConsole.artistRuntimeAddress || artistConsole.hasKnownRoyaltyRuntime));

  // Start the new workspace at its tabs, even after keyboard scrolling.
  useLayoutEffect(() => {
    if (showConsole) window.scrollTo({ top: 0, behavior: 'instant' });
  }, [showConsole]);

  // A new signing account must give its own consent and review its own files.
  return (
    <ArtistPortalView>
      {pilotEnabled ? <StudioRehearsal /> : showConsole ? <ArtistConsole /> : <ArtistOnboarding key={connectedWallet?.evmAddress} />}
    </ArtistPortalView>
  );
}
