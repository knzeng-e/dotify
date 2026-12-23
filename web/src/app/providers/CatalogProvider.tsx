import { catalogAccessAfterRefresh } from '../../features/catalog/releasePolicy';
import { usePilot } from '../../features/artist-month/pilot';
// Catalog provider - wraps the useCatalog hook and publishes it to the tree. The
// hook keeps its dependency-injection signature untouched; the wiring App.tsx used
// to do (sourcing wallet identity, UI feedback, navigation, and release-form
// setters) now happens here, and the two catalog-owned effects (load the on-chain
// catalog, keep per-track access in sync with the wallet) move in with it. Fail
// closed: the accessor throws outside the provider.

import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { deriveSupportSummary, type SupportSummary } from '../../features/wallet/supportSummary';
import { useCatalog } from '../../hooks/useCatalog';
import { deployments } from '../../shared/config/deployments';
import { useWalletContext } from './WalletProvider';
import { useUiFeedback } from './UiFeedbackProvider';
import { useNavigation } from './NavigationProvider';
import { useReleaseForm } from './ReleaseFormProvider';

type CatalogValue = ReturnType<typeof useCatalog> & { collection: SupportSummary };

const CatalogContext = createContext<CatalogValue | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const { ethRpcUrl, listenerEvmAddress, connectedWallet, getActiveWalletClient } = useWalletContext();
  const { openWalletModal, setTransactionFeedback } = useUiFeedback();
  const { activeView, navigateToView } = useNavigation();
  const { setTitle, setAccessMode, setPriceDot, setPersonhoodLevel, setArtistName, setDescription } = useReleaseForm();
  const directoryAddress = deployments.directory;
  const pilot = usePilot();

  const catalog = useCatalog({
    ethRpcUrl,
    listenerEvmAddress,
    connectedWallet,
    directoryAddress,
    openSupportWalletModal: () => openWalletModal('support'),
    setTransactionFeedback,
    setTitle,
    activeView,
    navigateToView,
    getActiveWalletClient,
    setAccessMode,
    setPriceDot,
    setPersonhoodLevel,
    setArtistName,
    setDescription
  });

  // Load the on-chain catalog when the registry/RPC changes. `catalog` is
  // intentionally excluded: including it would re-run this every render.
  useEffect(() => {
    void catalog.refreshCatalogFromRegistry();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directoryAddress, ethRpcUrl, pilot]);

  const scope = JSON.stringify([ethRpcUrl, listenerEvmAddress, connectedWallet?.method, connectedWallet?.chainId]);
  const previous = useRef<{ scope: string; tracks: CatalogValue['catalogTracks'] } | null>(null);
  // Recompute per-track access + paid access whenever the catalog or the active
  // listener changes. Fails closed to empty maps when the catalog is empty.
  useEffect(() => {
    const sameListener = previous.current?.scope === scope;
    const before = sameListener ? previous.current!.tracks : [];
    previous.current = { scope, tracks: catalog.catalogTracks };
    let cancelled = false;
    async function refreshCatalogAccess() {
      if (catalog.catalogTracks.length === 0) {
        catalog.setCatalogAccessByTrackId({});
        catalog.setCatalogPaidAccessByTrackId({});
        return;
      }
      // Catalog API mode keeps browsing to one backend request. Security-
      // sensitive policy reads happen on track intent inside selectTrack.
      if (catalog.usesCatalogApi) {
        catalog.setCatalogAccessByTrackId(access => catalogAccessAfterRefresh(catalog.catalogTracks, before, access));
        if (!sameListener) catalog.setCatalogPaidAccessByTrackId({});
        return;
      }
      const [accessEntries, paidEntries] = await Promise.all([
        Promise.all(catalog.catalogTracks.map(async track => [track.id, await catalog.checkTrackAccess(track, listenerEvmAddress)] as const)),
        Promise.all(catalog.catalogTracks.map(async track => [track.id, await catalog.checkTrackPaidAccess(track, listenerEvmAddress)] as const))
      ]);
      if (!cancelled) {
        catalog.setCatalogAccessByTrackId(Object.fromEntries(accessEntries));
        catalog.setCatalogPaidAccessByTrackId(Object.fromEntries(paidEntries));
      }
    }
    void refreshCatalogAccess();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog.catalogTracks, scope]);

  const collection = useMemo(
    () => deriveSupportSummary(catalog.catalogTracks, catalog.catalogPaidAccessByTrackId),
    [catalog.catalogTracks, catalog.catalogPaidAccessByTrackId]
  );
  return <CatalogContext.Provider value={{ ...catalog, collection }}>{children}</CatalogContext.Provider>;
}

export function useCatalogContext(): CatalogValue {
  const value = useContext(CatalogContext);
  if (!value) throw new Error('useCatalogContext must be used within a CatalogProvider.');
  return value;
}
