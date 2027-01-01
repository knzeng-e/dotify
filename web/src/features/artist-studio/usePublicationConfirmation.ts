import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { CatalogTrack, PublicationTarget, TransactionFeedback } from '../../shared/types';
import { isEncryptedAudioRef } from '../../shared/utils/protectedAudio';
import { decodeAccessMode, decodePersonhood } from '../runtime/accessEncoding';
import { parseExactEvmAmount } from '../runtime/nativePrice';
import type { RuntimeTrackRegistration } from '../runtime/runtimePorts';
import { buildReleasePublicationRoadmap } from './releaseForm';
import type { PublicationTiming } from './publicationTiming';
import { publicationWaiting, publicationInconclusive, publicationRecoveryFeedback, publicationReverted, type PublicationRecovery } from './publicationRecovery';

type Publication = PublicationTarget & { registration: RuntimeTrackRegistration };
type PendingPublication = Publication & { feedback: TransactionFeedback; timing?: PublicationTiming; recovery?: PublicationRecovery };
type ObservedPublication = PendingPublication & { startedAt: number };
type Schedule = NonNullable<TransactionFeedback['publicationCheck']>;
type Progress = { reads: number; dueAt: number | null; reading: boolean; mismatch?: boolean; resume?: () => void };

function priceMatches(track: CatalogTrack, amount: bigint) {
  if (track.pricePlanck !== amount || !track.priceDot?.trim()) return false;
  try {
    // Both the exact amount and the decimal shown to listeners must agree.
    return parseExactEvmAmount(track.priceDot) === amount;
  } catch {
    return false;
  }
}

// Count all occurrences before checking the artist or active flag. A conflicting
// row for the same release makes even an otherwise exact match ambiguous.
export function publicationVisibility(tracks: CatalogTrack[], { runtime, account, registration }: Publication) {
  const id = `${runtime}:${registration.contentHash}`.toLowerCase();
  const matches = tracks.filter(track => track.id?.toLowerCase() === id);
  if (!matches.length) return 'absent';
  const [track] = matches;
  const { royaltyRecipients, royaltyShares } = registration;
  const exact =
    matches.length === 1 &&
    track.source === 'artist' &&
    track.active === true &&
    track.hash?.toLowerCase() === registration.contentHash.toLowerCase() &&
    track.artistAddress?.toLowerCase() === account.toLowerCase() &&
    track.audioRef === registration.audioRef &&
    track.encrypted === true &&
    isEncryptedAudioRef(registration.audioRef) &&
    track.imageRef === registration.imageRef &&
    track.metadataRef === registration.metadataRef &&
    track.artistContractRef === registration.artistContractRef &&
    track.title === registration.title &&
    track.artist === registration.artistName &&
    track.description === registration.description &&
    track.accessMode === decodeAccessMode(registration.accessMode) &&
    priceMatches(track, registration.pricePlanck) &&
    (track.accessMode !== 'human-free' || track.personhoodLevel === decodePersonhood(registration.requiredPersonhood)) &&
    track.royaltyBps === royaltyShares.reduce((sum, share) => sum + share, 0) &&
    Array.isArray(track.royaltySplits) &&
    track.royaltySplits.length === royaltyRecipients.length &&
    royaltyRecipients.every((recipient, i) => {
      const split = track.royaltySplits[i];
      return split?.recipient?.toLowerCase() === recipient.toLowerCase() && split.bps === royaltyShares[i];
    });
  return exact ? 'visible' : 'different';
}

const mismatchMessage = 'The catalog doesn’t match what you approved. Check again without resubmitting.';

// Short intervals through the first minute, then fewer reads as the catalog
// catches up. The same bounded 28 reads cover almost ten minutes plus latency.
export function nextVisibilityDelay(reads: number) {
  if (reads >= 28) return null;
  if (reads >= 24) return 60_000;
  if (reads >= 20) return 45_000;
  if (reads >= 12) return 15_000;
  return 5_000;
}

export function catalogVisibilityFeedback(
  base: TransactionFeedback,
  delayed: boolean,
  schedule: Schedule,
  check: () => void,
  mismatch = false
): TransactionFeedback {
  return {
    ...base,
    tone: 'pending',
    publicationVisibility: delayed ? 'delayed' : 'checking',
    publicationCheck: schedule,
    title: 'Publication approved',
    message: mismatch
      ? mismatchMessage
      : delayed
        ? 'Your track is taking longer to appear in the catalog.'
        : 'Waiting for the catalog. Check again without resubmitting.',
    recoveryAction: { label: 'Check visibility', run: check, disabled: schedule.next === 'reading' },
    steps: buildReleasePublicationRoadmap('catalog', base.txHash)
  };
}

// Recovery reads a known receipt or checks the catalog. It cannot repeat a write.
export function usePublicationConfirmation({
  scope,
  refresh,
  setFeedback,
  setStatus,
  activeFeedback,
  onPublished
}: {
  scope: string;
  refresh: (hash: undefined, options: { fresh: true; confirmPublication: PublicationTarget }) => Promise<CatalogTrack[]>;
  setFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>;
  setStatus: (status: string) => void;
  activeFeedback?: TransactionFeedback | null;
  onPublished?: (account: `0x${string}`, hash: `0x${string}`, canNavigate: boolean) => void;
}) {
  // Keep outstanding attempts (including any proof) in this mounted session only.
  // Account B can publish independently while A's observation is suspended.
  const [attempts, setAttempts] = useState<ReadonlyMap<string, ObservedPublication>>(() => new Map());
  const pending = attempts.get(scope);
  const outstanding = useRef(new Set<string>());
  const [clock, setClock] = useState<{ item: ObservedPublication; timing: Schedule } | null>(null);
  const schedule = clock && clock.item === pending ? clock.timing : null;
  const progressByItem = useRef(new WeakMap<ObservedPublication, Progress>());
  const latest = useRef({ scope, refresh, setFeedback, setStatus, activeFeedback, onPublished });
  useLayoutEffect(() => {
    const changed = latest.current.scope !== scope;
    // The first render back on A can still carry B's outgoing dialog.
    // It must not veto A's completion.
    const visibleFeedback = changed && activeFeedback?.operationKind === 'publication' ? null : activeFeedback;
    latest.current = { scope, refresh, setFeedback, setStatus, activeFeedback: visibleFeedback, onPublished };
    if (changed) {
      // Hide the outgoing account's proof and controls before paint. Leave
      // any concurrently opened payment or other task alone.
      setFeedback(previous => (previous?.operationKind === 'publication' ? null : previous));
    }
  });
  const requestRead = useRef<{ item: ObservedPublication; run: () => void } | null>(null);
  const completed = useRef(new WeakSet<ObservedPublication>());
  const checkVisibility = useCallback(() => {
    if (pending && requestRead.current?.item === pending && latest.current.scope === scope) requestRead.current.run();
  }, [pending, scope]);
  const settle = useCallback(
    (item: ObservedPublication, reverted = false) => {
      if (latest.current.scope !== scope || completed.current.has(item)) return;
      completed.current.add(item);
      outstanding.current.delete(scope);
      setClock(null);
      setAttempts(previous => {
        if (previous.get(scope) !== item) return previous;
        const next = new Map(previous);
        next.delete(scope);
        return next;
      });
      if (reverted) {
        latest.current.setStatus(publicationReverted);
        latest.current.setFeedback(previous =>
          previous && previous.operationId !== item.feedback.operationId
            ? previous
            : {
                ...item.feedback,
                tone: 'error',
                title: 'Publication needs attention',
                message: publicationReverted,
                steps: undefined,
                recoveryAction: undefined,
                publicationVisibility: undefined,
                publicationCheck: undefined
              }
        );
        return;
      }
      const timing = item.recovery ? null : item.timing?.visible();
      const title = item.recovery ? 'Track visible' : 'Track published';
      latest.current.setStatus(title);
      // Finalize the reviewed draft even while a different dialog owns
      // attention. Only navigation and presentation depend on the dialog.
      const canNavigate = !latest.current.activeFeedback || latest.current.activeFeedback.operationId === item.feedback.operationId;
      latest.current.onPublished?.(item.account, item.registration.contentHash, canNavigate);
      if (!canNavigate) return;
      latest.current.setFeedback(previous =>
        previous && previous.operationId !== item.feedback.operationId
          ? previous
          : {
              ...item.feedback,
              tone: 'success',
              txHash: item.recovery ? undefined : item.feedback.txHash,
              title,
              message: 'Your track is now visible in Dotify.',
              ...(timing && {
                facts: [...(item.feedback.facts ?? []), timing.total],
                technicalFacts: [...(item.feedback.technicalFacts ?? []), ...timing.details]
              }),
              publicationVisibility: undefined,
              publicationCheck: undefined,
              recoveryAction: undefined,
              steps: item.recovery ? undefined : buildReleasePublicationRoadmap('complete', item.feedback.txHash)
            }
      );
    },
    [scope]
  );
  useEffect(() => {
    if (!pending || completed.current.has(pending)) return;
    const item = pending;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const progress: Progress = progressByItem.current.get(item) ?? { reads: 0, dueAt: item.recovery ? null : item.startedAt, reading: false };
    progressByItem.current.set(item, progress);
    const current = () => !stopped && latest.current.scope === scope && !completed.current.has(item);
    function show(next: Schedule['next']) {
      const timing = { approvedAt: item.startedAt, next };
      const delayed = progress.reads >= 12 || Date.now() - item.startedAt >= 60_000;
      setClock({ item, timing });
      latest.current.setFeedback(previous =>
        previous && previous.operationId !== item.feedback.operationId
          ? previous
          : item.recovery
            ? publicationRecoveryFeedback(item.feedback, checkVisibility, next === 'reading', progress.reads > (progress.reading ? 1 : 0))
            : catalogVisibilityFeedback(item.feedback, delayed, timing, checkVisibility, progress.mismatch)
      );
    }
    async function check(manual = false) {
      if (!current() || progress.reading || document.hidden) return;
      clearTimeout(timer);
      // Manual checks between polls never reset the automatic read budget.
      // A deliberate check after the pause starts another bounded window.
      if (manual && progress.dueAt === null && !item.recovery) progress.reads = 0;
      if (!manual || progress.reads === 0 || item.recovery) progress.reads += 1;
      progress.reading = true;
      show('reading');
      try {
        if (item.recovery?.receipt) {
          const result = await item.recovery.receipt();
          if (!current()) return;
          if (result === 'reverted') {
            settle(item, true);
            return;
          }
          if (result === 'confirmed') {
            // Start the bounded catalog window only after an actual receipt.
            completed.current.add(item);
            item.timing?.mark('confirmed');
            const approved = { ...item, startedAt: Date.now(), recovery: undefined };
            setAttempts(previous => (previous.get(scope) === item ? new Map(previous).set(scope, approved) : previous));
            latest.current.setStatus('Publication approved. Dotify is checking the catalog automatically.');
            return;
          }
        }
        // Only a new read for this attempt carries evidence. Browsing rows
        // can predate the approval or come from a saved or bundled catalog.
        if (!item.recovery) item.timing?.checkingCatalog();
        const refreshed = await latest.current.refresh(undefined, { fresh: true, confirmPublication: { runtime: item.runtime, account: item.account } });
        if (!current()) return;
        const visibility = publicationVisibility(refreshed, item);
        progress.mismatch = visibility === 'different';
        if (visibility === 'visible') {
          settle(item);
          return;
        }
      } catch {
        // A failed read cannot revoke a confirmed registry approval.
      } finally {
        progress.reading = false;
        // A → B → A may finish before this old read. Discard its result
        // and wake the current observer without overlapping catalog calls.
        if (!current()) progress.resume?.();
      }
      if (!current()) return;
      if (item.recovery) {
        show('paused');
        latest.current.setStatus(publicationInconclusive);
        return;
      }
      const delay = nextVisibilityDelay(progress.reads);
      progress.dueAt = delay === null ? null : Date.now() + delay;
      show(progress.dueAt ?? 'paused');
      latest.current.setStatus(
        progress.mismatch
          ? mismatchMessage
          : delay === null
            ? 'Publication approved. Check visibility to resume updates.'
            : 'Publication approved. Dotify is checking the catalog automatically.'
      );
      if (delay !== null && !document.hidden) timer = setTimeout(check, delay);
    }
    function resume() {
      clearTimeout(timer);
      if (!current() || document.hidden) return;
      if (progress.reading) show('reading');
      else if (progress.dueAt === null) show('paused');
      else if (progress.dueAt <= Date.now()) void check();
      else {
        show(progress.dueAt);
        timer = setTimeout(check, progress.dueAt - Date.now());
      }
    }
    progress.resume = resume;
    requestRead.current = { item, run: () => void check(true) };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    resume();
    return () => {
      stopped = true;
      delete progress.resume;
      requestRead.current = null;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [pending, settle, checkVisibility, scope]);

  return {
    pending: Boolean(pending),
    checking: Boolean(pending && (!schedule || schedule.next === 'reading')),
    schedule: pending?.recovery ? null : schedule,
    unconfirmed: Boolean(pending?.recovery),
    isOutstanding: () => outstanding.current.has(scope),
    checkVisibility,
    confirm: (item: PendingPublication) => {
      if (outstanding.current.has(scope)) return;
      outstanding.current.add(scope);
      const approval: ObservedPublication = {
        ...item,
        startedAt: Date.now(),
        feedback: {
          ...item.feedback,
          operationKind: 'publication',
          operationId: item.feedback.operationId ?? `publication:${item.runtime}:${item.registration.contentHash}`
        }
      };
      setAttempts(previous => (previous.has(scope) ? previous : new Map(previous).set(scope, approval)));
      setStatus(item.recovery ? publicationWaiting : 'Publication approved. Dotify is checking the catalog automatically.');
    }
  };
}
