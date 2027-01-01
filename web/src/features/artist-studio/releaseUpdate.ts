import { studioText } from '../../i18n/studio';
import type { Dispatch, SetStateAction } from 'react';
import type { CatalogRefreshOptions } from '../../hooks/useCatalog';
import { dotToPlanck } from '../../shared/utils/format';
import type { AccessMode, CatalogTrack, PersonhoodLevel, TransactionFeedback } from '../../shared/types';
import { priceDotForAccessMode, runtimeAddressFromTrackId } from '../catalog/trackModel';
import { encodeAccessMode, encodeRequiredPersonhood } from '../runtime/accessEncoding';
import { RuntimeTransactionReverted, type RuntimeWritePort } from '../runtime/runtimePorts';

type Update = { kind: 'access'; mode: AccessMode; priceDot: string; level: PersonhoodLevel } | { kind: 'active'; active: boolean };
type Hash = `0x${string}`;
export type RefreshRelease = (hash?: Hash, options?: CatalogRefreshOptions) => Promise<CatalogTrack[]>;
type Retry = () => void;
type ReleaseWriter = Pick<RuntimeWritePort, 'setAccessMode' | 'setReleaseActive' | 'waitForTransaction' | 'contributionConfirmationMode'>;
export type ReleaseUpdateState = { releaseActionId: string | null; retries: ReadonlyMap<string, Retry> };

function matches(track: CatalogTrack, update: Update, price: bigint, readback: CatalogTrack[]) {
  const [record] = readback;
  if (
    readback.length !== 1 ||
    !record.artistAddress ||
    record.source !== 'artist' ||
    record.id.toLowerCase() !== track.id.toLowerCase() ||
    record.hash.toLowerCase() !== track.hash.toLowerCase() ||
    record.artistAddress.toLowerCase() !== track.artistAddress?.toLowerCase()
  )
    return false;
  if (update.kind === 'active') return record.active === update.active;
  return (
    record.active === true &&
    record.accessMode === update.mode &&
    record.pricePlanck === price &&
    (update.mode !== 'human-free' || record.personhoodLevel === update.level)
  );
}

// One in-flight Studio action per wallet session. After submission, retries
// only inspect the same receipt and release. They never submit another write.
export function createReleaseUpdates(
  refresh: RefreshRelease,
  feedback: Dispatch<SetStateAction<TransactionFeedback | null>>,
  onChange: (state: ReleaseUpdateState) => void
) {
  let active: AbortController | null = null;
  const retries = new Map<string, Retry>();
  const notify = (releaseActionId: string | null) => onChange({ releaseActionId, retries: new Map(retries) });

  async function submit(track: CatalogTrack, update: Update, getWriter: () => ReleaseWriter) {
    const key = track.id.toLowerCase();
    if (active || retries.has(key)) return;
    const runtime = runtimeAddressFromTrackId(track);
    if (!runtime) {
      feedback({ tone: 'error', title: 'Artist space missing', message: 'This track is not linked to an artist space.' });
      return;
    }
    const session = new AbortController();
    active = session;
    const actionId = `${track.id}:${update.kind}`;
    const operationId = `release-update:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
    const access = update.kind === 'access';
    let txHash: Hash | undefined;
    let price = 0n;
    let proofKind: TransactionFeedback['proofKind'];
    function show(item: TransactionFeedback, start = false) {
      if (session.signal.aborted) return;
      const next = { ...item, txHash, proofKind, operationId, operationKind: 'release-update' as const };
      feedback(previous => (start || previous?.operationId === operationId ? next : previous));
    }
    function finish() {
      if (active !== session) return;
      active = null;
      notify(null);
    }
    function defer(title: string, message: string, label: string, check: () => Promise<void>) {
      const retry = () => {
        if (active || retries.get(key) !== retry) return;
        retries.delete(key);
        active = session;
        notify(actionId);
        void check();
      };
      retries.set(key, retry);
      show({ tone: 'pending', title, message, recoveryAction: { label, run: retry } });
      finish();
    }

    notify(actionId);
    let writer: ReleaseWriter;
    try {
      show(
        {
          tone: 'pending',
          title: access ? 'Updating access' : update.active ? 'Reactivating track' : 'Deactivating track',
          message: studioText('Confirm the change to “{title}” in your wallet.', { title: track.title })
        },
        true
      );
      writer = getWriter();
      proofKind = writer.contributionConfirmationMode === 'finalized-event' ? 'substrate-extrinsic' : 'evm-transaction';
      if (access) {
        price = dotToPlanck(priceDotForAccessMode(update.mode, update.priceDot));
        txHash = await writer.setAccessMode(runtime, {
          contentHash: track.hash,
          accessMode: encodeAccessMode(update.mode),
          pricePlanck: price,
          requiredPersonhood: encodeRequiredPersonhood(update.mode, update.level)
        });
      } else {
        txHash = await writer.setReleaseActive(runtime, track.hash, update.active);
      }
    } catch (error) {
      const title = access ? 'Access update failed' : 'Track update failed';
      show({ tone: 'error', title, message: error instanceof Error ? error.message : title });
      finish();
      return;
    }

    async function confirm(hash: Hash, manual: boolean) {
      if (session.signal.aborted) return;
      show({ tone: 'pending', title: 'Awaiting confirmation', message: 'Track update submitted.' }, manual);
      try {
        await writer.waitForTransaction(hash);
      } catch (error) {
        if (session.signal.aborted) return;
        if (error instanceof RuntimeTransactionReverted) {
          show({ tone: 'error', title: 'Track update reverted', message: 'The transaction did not change your track settings.' });
          finish();
          return;
        }
        defer(
          'Waiting for confirmation',
          studioText('The update to “{title}” may still complete. Check this transaction before making another change.', { title: track.title }),
          'Check transaction',
          () => confirm(hash, true)
        );
        return;
      }
      await check(false);
    }

    async function check(manual: boolean) {
      if (session.signal.aborted) return;
      show(
        {
          tone: 'pending',
          title: 'Checking track settings',
          message: studioText('Your update was included. Checking “{title}” before showing the new settings.', { title: track.title })
        },
        manual
      );
      for (const delay of manual ? [0] : [0, 3000, 7000]) {
        if (delay) await pause(delay, session.signal);
        if (session.signal.aborted) return;
        try {
          const tracks = await refresh(undefined, { fresh: true, confirmRelease: track });
          if (session.signal.aborted) return;
          if (!matches(track, update, price, tracks)) continue;
          show({
            tone: 'success',
            title: access ? 'Access updated' : update.active ? 'Track reactivated' : 'Track deactivated',
            message: access
              ? studioText('“{title}” now uses the selected access policy.', { title: track.title })
              : update.active
                ? studioText('“{title}” is back in the catalog.', { title: track.title })
                : studioText('“{title}” is inactive.', { title: track.title })
          });
          finish();
          return;
        } catch {
          // A read failure cannot turn a confirmed write into a failed write.
          if (session.signal.aborted) return;
        }
      }
      defer(
        'Waiting for the catalog',
        studioText('The update to “{title}” was included. The catalog has not confirmed the new settings yet. No further approval is needed.', {
          title: track.title
        }),
        'Check catalog',
        () => check(true)
      );
    }
    await confirm(txHash, false);
  }

  return {
    submit,
    reset() {
      active?.abort();
      active = null;
      retries.clear();
      feedback(previous => (previous?.operationKind === 'release-update' ? null : previous));
      notify(null);
    }
  };
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}
