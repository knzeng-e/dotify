// Artist shell - the /artists mount point. Both children (ArtistConsole,
// ArtistOnboarding) are self-contained via context, so this shell is just the
// portal-gated royalty refresh and the console-vs-onboarding switch.
// The shared release form keeps the artist's credit across navigation.

import { StudioRehearsal } from '../features/artist-month/StudioRehearsal';
import { pilotEnabled } from '../features/artist-month/pilot';
import { useLayoutEffect } from 'react';
import { useVisibleRefresh } from '../hooks/useVisibleRefresh';
import { useWalletContext, useArtistStudio } from '../app/providers';
import { ArtistPortalView } from './ArtistPortalView';
import { ArtistConsole } from './artist/ArtistConsole';
import { ArtistOnboarding } from './artist/ArtistOnboarding';
import '../styles/artist-dashboard.css';
import '../styles/studio-profile.css';
import '../styles/studio-workspace.css';

export function ArtistShell() {
  const { connectedWallet } = useWalletContext();
  const { artistConsole } = useArtistStudio();
  // If a background receipt read is still running, follow it with the full Studio read.
  useVisibleRefresh(() => artistConsole.refreshArtistRoyalties(false, true), connectedWallet ? artistConsole.royaltyScope : null);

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
