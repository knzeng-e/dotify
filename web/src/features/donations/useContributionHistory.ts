import { createContext, useContext, useMemo, useLayoutEffect, useRef, useState } from 'react';
import type { Address } from 'viem';
import { useCatalogContext } from '../../app/providers/CatalogProvider';
import { useWalletContext } from '../../app/providers/WalletProvider';
import { useVisibleRefresh, runSerializedRefresh, type RefreshGate } from '../../hooks/useVisibleRefresh';
import { contributionE2e } from '../../e2e/contributionMock';
import { mergeContributionHistory, readNativeContributionHistory } from './nativeContributionHistory';
import { receiptRuntimes } from './receiptSources';
import { contributionReader, type ContributionReceipt } from './contributions';

const empty: ContributionReceipt[] = [];
/** One serialized read for Studio, the listener account and its receipt badge. */
export function useContributionSource(runtime: Address | null, enabled: boolean, ambient: boolean) {
  const wallet = useWalletContext();
  const catalog = useCatalogContext();
  const runtimes = useMemo(
    () => (enabled ? receiptRuntimes(catalog.allCatalogTracks, runtime, wallet.listenerEvmAddress ?? undefined, catalog.artistReleaseIds, ambient) : []),
    [enabled, catalog.allCatalogTracks, runtime, wallet.listenerEvmAddress, catalog.artistReleaseIds, ambient]
  );
  // Service selection is per document. Client-side navigation must not
  // change the configured source or make confirmed receipts disappear.
  const [apiUrl] = useState(() =>
    contributionE2e
      ? new URLSearchParams(location.search).get('e2eNativeHistory') === 'on'
        ? 'https://receipt.dotify.test'
        : undefined
      : import.meta.env.VITE_DOTIFY_API_URL
  );
  const nativeEnabled = Boolean(apiUrl && wallet.expectedChainId === 420420417);
  const owner = JSON.stringify([apiUrl, wallet.expectedChainId, wallet.ethRpcUrl, wallet.listenerEvmAddress?.toLowerCase()]);
  const scope = JSON.stringify([owner, enabled, ambient, runtimes]);
  const visit = useMemo(() => ({ scope }), [scope]);
  const current = useRef<typeof visit | null>(visit);
  const gate = useRef<RefreshGate>({ current: null });
  const [snapshot, setSnapshot] = useState<{ owner: string; scope: string; rows: ContributionReceipt[]; updated: number }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    current.current = visit;
    gate.current.current = null;
    setBusy(false);
    setError('');
    return () => {
      current.current = null;
    };
  }, [visit]);
  async function read() {
    if (!enabled || !wallet.listenerEvmAddress || !wallet.expectedChainId || current.current !== visit) return;
    setBusy(true);
    try {
      if (!runtimes.length) {
        setSnapshot({ owner, scope, rows: [], updated: Date.now() });
        setError('');
        return;
      }
      const reader = contributionReader(wallet.ethRpcUrl);
      if ((await reader.client.getChainId()) !== wallet.expectedChainId) throw new Error('Contribution history network mismatch.');
      if (current.current !== visit) return;
      const [evm, native] = await Promise.all([
        Promise.all(runtimes.map(address => reader.history(address))).then(rows => rows.flat()),
        nativeEnabled ? readNativeContributionHistory(apiUrl!, runtimes) : Promise.resolve([])
      ]);
      const rows = mergeContributionHistory(evm, native);
      // A native claim may also be absent from eth_getLogs. Finalized contract state
      // settles the outstanding share without inventing another contribution.
      // Do not use a listener's address to query outstanding shares in the
      // background. The full history alone reconciles claims without a log.
      if (current.current !== visit) return;
      if (!ambient)
        await Promise.all(
          rows.flatMap(row =>
            row.shares
              .filter(share => !share.paid && !share.claimed)
              .map(async share => {
                const remaining = await reader.pending(row.runtime, row.id, share.recipient);
                if (remaining === 0n) share.claimed = true;
                else if (remaining !== share.amount) throw new Error('The outstanding contribution share could not be reconciled.');
              })
          )
        );
      if (current.current === visit) {
        setSnapshot({ owner, scope, rows, updated: Date.now() });
        setError('');
      }
    } catch (error) {
      if (current.current === visit) setError(`Update delayed. ${error instanceof Error ? error.message.split('\n')[0] : 'History unavailable.'}`);
    } finally {
      if (current.current === visit) setBusy(false);
    }
  }
  const refresh = () => runSerializedRefresh(gate.current, read, true);
  const autoRefresh = () => {
    // A focus burst from the Product host must not replay the full scan.
    if (ambient && snapshot?.scope === scope && Date.now() - snapshot.updated < 15000) return Promise.resolve();
    return runSerializedRefresh(gate.current, read);
  };
  useVisibleRefresh(autoRefresh, enabled && wallet.listenerEvmAddress ? scope : null, ambient ? 60000 : 15000);
  const known = Boolean(enabled && wallet.listenerEvmAddress && snapshot?.scope === scope);
  return {
    rows: known ? snapshot!.rows : empty,
    // Keep the previous confirmed receipts for the same account while a
    // different view loads. Their visibility never authorizes claims.
    receiptRows: enabled && snapshot?.owner === owner ? snapshot.rows : empty,
    known,
    coverage: nativeEnabled ? ('verified-receipts' as const) : ('evm-only' as const),
    updatedAt: known ? snapshot!.updated : null,
    error,
    busy,
    refresh
  };
}

export type ContributionHistoryState = ReturnType<typeof useContributionSource>;
export const ContributionHistoryContext = createContext<ContributionHistoryState | null>(null);

export function useContributionHistory(runtime?: Address | null): ContributionHistoryState {
  const history = useContext(ContributionHistoryContext);
  const { listenerEvmAddress } = useWalletContext();
  if (!history) throw new Error('Contribution history is unavailable outside the account provider.');
  const account = listenerEvmAddress?.toLowerCase();
  return {
    ...history,
    rows: history.rows.filter(
      row =>
        (runtime && row.runtime.toLowerCase() === runtime.toLowerCase()) ||
        row.sender.toLowerCase() === account ||
        row.shares.some(share => share.recipient.toLowerCase() === account)
    )
  };
}
