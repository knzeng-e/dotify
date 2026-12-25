import { createContext, useContext, type ReactNode } from 'react';
import { useArtistCredit } from '../../features/artist-studio/artistCredit';
import { releaseScopeFor, useReleaseDraft } from '../../features/artist-studio/releaseDraft';
import { deployments } from '../../shared/config/deployments';
import { useWalletContext } from './WalletProvider';

type ReleaseFormValue = ReturnType<typeof useArtistCredit> & ReturnType<typeof useReleaseDraft>;
const ReleaseFormContext = createContext<ReleaseFormValue | null>(null);

export function ReleaseFormProvider({ children }: { children: ReactNode }) {
  const { connectedWallet, activeEvmAddress, expectedChainId, ethRpcUrl } = useWalletContext();
  const scope = releaseScopeFor({ activeEvmAddress, connectedWallet, currentChainId: expectedChainId, directoryAddress: deployments.directory, ethRpcUrl });
  const draft = useReleaseDraft(scope);
  const credit = useArtistCredit(connectedWallet?.evmAddress ?? null, scope);
  return <ReleaseFormContext.Provider value={{ ...draft, ...credit }}>{children}</ReleaseFormContext.Provider>;
}

export function useReleaseForm(): ReleaseFormValue {
  const value = useContext(ReleaseFormContext);
  if (!value) throw new Error('useReleaseForm must be used within a ReleaseFormProvider.');
  return value;
}
