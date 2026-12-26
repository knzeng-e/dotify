import { DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET } from '../payments/paymentModel';
import { useCallback, useMemo, useLayoutEffect, useState, type ReactNode } from 'react';
import { useArtistStudio } from '../../app/providers/ArtistStudioProvider';
import { useWalletContext } from '../../app/providers/WalletProvider';
import { useCatalogContext } from '../../app/providers/CatalogProvider';
import { useNavigation } from '../../app/providers/NavigationProvider';
import { useVisibleRefresh } from '../../hooks/useVisibleRefresh';
import { ContributionHistoryContext, useContributionSource } from '../donations/useContributionHistory';
import { receivedPayments, mergeReceiptInbox, readMarkers, saveMarkers, marker, receiptScope, type Receipt } from './receivedPayments';

import { WalletReceipts } from './walletReceiptsContext';

function useConfirmedInbox(scope: string | null, source: Receipt[]) {
  const [last, setLast] = useState<{ scope: string | null; rows: Receipt[] }>({ scope: null, rows: [] });
  const rows = useMemo(() => (scope === last.scope ? mergeReceiptInbox(last.rows, source) : source), [last, scope, source]);
  useLayoutEffect(() => {
    if (last.rows !== rows || last.scope !== scope) setLast({ scope, rows });
  }, [scope, rows, last]);
  return rows;
}

function useReviewMarkers(scope: string | null, rows: Receipt[]) {
  // Keep reads available during this session if the webview blocks storage.
  const [session, setSession] = useState<ReadonlyMap<string, ReadonlySet<string>>>(() => new Map());
  useLayoutEffect(() => {
    if (!scope) return;
    const key = scope;
    function sync(event?: StorageEvent) {
      if (event && event.key !== key && event.key !== null) return;
      const stored = readMarkers(key);
      setSession(previous => {
        const keep = event?.newValue === null ? [] : (previous.get(key) ?? []);
        return new Map(previous).set(key, new Set([...keep, ...stored]));
      });
    }
    sync();
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [scope]);

  const tokens = useMemo(() => new Map(scope ? rows.map(row => [row.id, marker(scope, row.id)] as const) : []), [scope, rows]);
  const read = scope ? session.get(scope) : undefined;
  const unseen = useMemo(() => {
    const result = new Set<string>();
    if (read) for (const [id, token] of tokens) if (!read.has(token)) result.add(id);
    return result;
  }, [tokens, read]);
  const review = useCallback(
    (ids: readonly string[]) => {
      if (!scope || document.hidden || !read) return;
      const next = new Set(read);
      for (const id of ids) {
        const token = tokens.get(id);
        if (token && unseen.has(id)) next.add(token);
      }
      if (next.size === read.size) return;
      const saved = saveMarkers(scope, next);
      setSession(previous => new Map(previous).set(scope, new Set([...(previous.get(scope) ?? []), ...saved])));
    },
    [scope, tokens, unseen, read]
  );
  return { unseen, review };
}

/** The Studio and wallet share the same read-only receipt sources. Background
 * reads are reserved for known artists and beneficiaries on the right chain.
 * No balance, key or signature prompt is triggered by opening the wallet. */
export function WalletReceiptsProvider({ children }: { children: ReactNode }) {
  const { artistConsole } = useArtistStudio();
  const { connectedWallet, expectedChainId, listenerEvmAddress, ethRpcUrl } = useWalletContext();
  const catalog = useCatalogContext();
  const { isArtistPortal, activeView } = useNavigation();
  const chainMatches = !!expectedChainId && !!connectedWallet && (connectedWallet.chainId === undefined || connectedWallet.chainId === expectedChainId);
  const account = chainMatches && listenerEvmAddress ? listenerEvmAddress.toLowerCase() : null;
  const knowsBeneficiary = artistConsole.hasKnownRoyaltyRuntime || catalog.artistReleaseIds.size > 0;
  const ambient = !isArtistPortal && activeView !== 'you';
  const history = useContributionSource(artistConsole.artistRuntimeAddress, !!account && (knowsBeneficiary || !ambient), ambient);
  // Studio already owns the foreground royalty refresh.
  useVisibleRefresh(
    () => artistConsole.refreshReceivedRoyalties(),
    !isArtistPortal && account && artistConsole.hasKnownRoyaltyRuntime ? artistConsole.royaltyScope : null,
    ambient ? 60000 : 15000
  );
  const scope = useMemo(() => (account && expectedChainId ? receiptScope(expectedChainId, account) : null), [expectedChainId, account]);
  const source = useMemo(
    () => (account ? receivedPayments(account, artistConsole.royaltyPayments, history.receiptRows, catalog.allCatalogTracks) : []),
    [account, artistConsole.royaltyPayments, history.receiptRows, catalog.allCatalogTracks]
  );
  const rows = useConfirmedInbox(scope && JSON.stringify([scope, ethRpcUrl]), source);
  const { unseen, review } = useReviewMarkers(scope, rows);
  const delayed = !!history.error || ['stale', 'unavailable'].includes(artistConsole.royaltyHistoryState);
  const symbol = catalog.nativeRuntimePaymentAsset === DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET ? '' : catalog.nativeRuntimePaymentAsset.symbol;
  const value = useMemo(() => ({ rows, unseen, review, symbol, delayed }), [rows, unseen, review, symbol, delayed]);
  return (
    <ContributionHistoryContext.Provider value={history}>
      <WalletReceipts.Provider value={value}>{children}</WalletReceipts.Provider>
    </ContributionHistoryContext.Provider>
  );
}
