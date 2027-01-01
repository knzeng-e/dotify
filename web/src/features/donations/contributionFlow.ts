import type { Address, Hash } from 'viem';
import { SupportNotSubmittedError, supportWasCanceled } from '../payments/supportPayment';
import type { ContributionContext, ContributionQuote, ContributionReceipt } from './contributions';
import { ContributionRevertedError, contributionId } from './contributions';
import type { NativeContributionBlock } from '../runtime/runtimePorts';

export type ContributionIntent = {
  network: number;
  sender: Address;
  runtime: Address;
  amount: bigint;
  context: ContributionContext;
  quote: ContributionQuote;
  proof: Hash;
};
type Saved = { id: Hash; amount: string; hash?: Hash; technicalMessage?: string; nativeBlock?: NativeContributionBlock };
export type ContributionScope = Pick<ContributionIntent, 'network' | 'sender' | 'runtime'> & { context: Pick<ContributionContext, 'contentHash'> };
export type ContributionOutcome = {
  status: 'confirmed' | 'uncertain' | 'failed';
  message: string;
  technicalMessage?: string;
  latestCheckMessage?: string;
  id?: Hash;
  hash?: Hash;
  receipt?: ContributionReceipt;
};
// A returning payer can join an in-flight check on this exact scope.
// Only the original task can write to the wallet. Every observer receives the
// same result, so release a verified reservation only if one is still present.
type PaymentObserver = () => boolean;
const operations = new Map<string, { promise: Promise<ContributionOutcome>; observers: Set<PaymentObserver> }>();

function observeContribution(key: string, currentAccount: PaymentObserver, execute: (observed: PaymentObserver) => Promise<ContributionOutcome>) {
  const running = operations.get(key);
  if (running) {
    running.observers.add(currentAccount);
    return running.promise;
  }
  const observers = new Set([currentAccount]);
  const check = () => execute(() => [...observers].some(active => active()));
  const promise = (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(key, check) : check()).finally(() => operations.delete(key));
  operations.set(key, { promise, observers });
  return promise;
}

export function contributionStorageKey(intent: ContributionScope) {
  return `dotify.contribution.v1:${intent.network}:${intent.sender.toLowerCase()}:${intent.runtime.toLowerCase()}:${intent.context.contentHash.toLowerCase()}`;
}
export function readSavedContribution(scope: ContributionScope, storage: Pick<Storage, 'getItem'>): Saved | undefined {
  const raw = storage.getItem(contributionStorageKey(scope));
  if (!raw) return undefined;
  const saved = JSON.parse(raw) as Saved;
  if (
    !saved ||
    !/^0x[\da-f]{64}$/i.test(saved.id) ||
    !/^[1-9]\d*$/.test(saved.amount) ||
    (saved.hash && !/^0x[\da-f]{64}$/i.test(saved.hash)) ||
    (saved.technicalMessage !== undefined && typeof saved.technicalMessage !== 'string') ||
    (saved.nativeBlock &&
      (!Number.isSafeInteger(saved.nativeBlock.number) ||
        saved.nativeBlock.number < 0 ||
        (saved.nativeBlock.hash !== undefined && !/^0x[\da-f]{64}$/i.test(saved.nativeBlock.hash)) ||
        (saved.nativeBlock.index !== undefined && (!Number.isSafeInteger(saved.nativeBlock.index) || saved.nativeBlock.index < 0))))
  )
    throw new Error('The saved contribution is unreadable. Check your account activity.');
  return saved;
}
export function saveNativeContributionBlock(scope: ContributionScope, number: number, storage: Pick<Storage, 'getItem' | 'setItem'>) {
  const saved = readSavedContribution(scope, storage);
  if (!saved?.hash || !Number.isSafeInteger(number) || number < 0) throw new Error('Choose the block number from this transaction’s network receipt.');
  storage.setItem(contributionStorageKey(scope), JSON.stringify({ ...saved, nativeBlock: { number } }));
}
function verifyReceipt(receipt: ContributionReceipt, saved: Saved, scope: ContributionScope) {
  if (
    receipt.id !== saved.id ||
    receipt.sender.toLowerCase() !== scope.sender.toLowerCase() ||
    receipt.amount !== BigInt(saved.amount) ||
    receipt.runtime.toLowerCase() !== scope.runtime.toLowerCase() ||
    receipt.contentHash.toLowerCase() !== scope.context.contentHash.toLowerCase()
  )
    throw new Error('The receipt does not match the saved contribution.');
}
function pendingOutcome(error?: unknown, saved?: Saved): ContributionOutcome {
  const current = error instanceof Error ? error.message.slice(0, 4_000) : undefined;
  const original = saved?.technicalMessage ?? current;
  return {
    status: 'uncertain',
    message: 'The contribution is still being checked. No new payment will be sent.',
    hash: saved?.hash,
    id: saved?.id,
    technicalMessage: original,
    latestCheckMessage: current && current !== original ? current : undefined
  };
}
function rememberUncertainty(saved: Saved | undefined, error: unknown, key: string, storage: Pick<Storage, 'setItem'>) {
  if (!saved || saved.technicalMessage || !(error instanceof Error)) return;
  saved.technicalMessage = error.message.slice(0, 4_000);
  try {
    storage.setItem(key, JSON.stringify(saved));
  } catch {
    // Diagnostics must never release a reserved payment or trigger resubmission.
  }
}
export async function runContribution(input: {
  intent: ContributionIntent;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  send: (beginSubmission: () => void) => Promise<Hash | { hash: Hash; nativeBlock?: NativeContributionBlock }>;
  onSubmitted?: (hash: Hash) => void;
  confirm: (hash: Hash, id: Hash, nativeBlock?: NativeContributionBlock) => Promise<ContributionReceipt>;
  recover: (id: Hash) => Promise<ContributionReceipt | undefined>;
  currentAccount: () => boolean;
}): Promise<ContributionOutcome> {
  const key = contributionStorageKey(input.intent);
  return observeContribution(key, input.currentAccount, async observed => {
    let saved: Saved | undefined;
    let submitting = false;
    let competing: Saved | undefined;
    try {
      saved = readSavedContribution(input.intent, input.storage);
      if (!input.currentAccount()) throw new Error('Your account changed. Reopen this contribution.');
      let receipt: ContributionReceipt;
      if (saved) {
        const recovered = saved.hash ? await input.confirm(saved.hash, saved.id, saved.nativeBlock) : await input.recover(saved.id);
        if (!recovered) return pendingOutcome(undefined, saved);
        receipt = recovered;
      } else {
        const reservation: Saved = { id: contributionId(input.intent.sender, input.intent.context.intentId), amount: input.intent.amount.toString() };
        // Keep the exclusive operation across preparation. A reload during a
        // Room lookup must never strand a payment that did not reach a wallet.
        const submission = await input.send(() => {
          if (submitting || !input.currentAccount()) throw new Error('This review is no longer current.');
          competing = readSavedContribution(input.intent, input.storage);
          if (competing) throw new Error('A contribution is pending. Check its receipt first.');
          input.storage.setItem(key, JSON.stringify(reservation));
          saved = reservation;
          submitting = true;
        });
        saved = reservation;
        saved.hash = typeof submission === 'string' ? submission : submission.hash;
        if (typeof submission !== 'string') saved.nativeBlock = submission.nativeBlock;
        input.storage.setItem(key, JSON.stringify(saved));
        input.onSubmitted?.(saved.hash);
        receipt = await input.confirm(saved.hash, saved.id, saved.nativeBlock);
      }
      verifyReceipt(receipt, saved, input.intent);
      if (observed()) input.storage.removeItem(key);
      return { status: 'confirmed', message: 'Contribution confirmed. Each recipient’s settlement is recorded below.', receipt, hash: receipt.transactionHash };
    } catch (error) {
      if (competing) return pendingOutcome(error, competing);
      let safe =
        (submitting && !saved?.hash && (error instanceof SupportNotSubmittedError || supportWasCanceled(error))) || error instanceof ContributionRevertedError;
      if (safe) {
        try {
          input.storage.removeItem(key);
        } catch {
          safe = false;
        }
      }
      const status = saved && !safe ? 'uncertain' : 'failed';
      const technicalMessage = error instanceof Error ? error.message : 'The contribution could not be checked.';
      if (status === 'uncertain') rememberUncertainty(saved, error, key, input.storage);
      return status === 'uncertain' ? pendingOutcome(error, saved) : { status, message: technicalMessage };
    }
  });
}

export async function recoverSavedContribution(input: {
  scope: ContributionScope;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  confirm: (hash: Hash, id: Hash, nativeBlock?: NativeContributionBlock) => Promise<ContributionReceipt>;
  recover: (id: Hash) => Promise<ContributionReceipt | undefined>;
  currentAccount: () => boolean;
}): Promise<ContributionOutcome> {
  const key = contributionStorageKey(input.scope);
  return observeContribution(key, input.currentAccount, async observed => {
    let saved: Saved | undefined;
    try {
      saved = readSavedContribution(input.scope, input.storage);
      if (!saved) return { status: 'failed', message: 'No pending contribution was found.' };
      if (!input.currentAccount()) return pendingOutcome(new Error('Reconnect the paying account to continue checking.'), saved);
      const receipt = saved.hash ? await input.confirm(saved.hash, saved.id, saved.nativeBlock) : await input.recover(saved.id);
      if (!receipt) return pendingOutcome(undefined, saved);
      verifyReceipt(receipt, saved, input.scope);
      if (observed()) input.storage.removeItem(key);
      return { status: 'confirmed', message: 'Contribution confirmed. Each recipient’s settlement is recorded below.', receipt, hash: receipt.transactionHash };
    } catch (error) {
      if (error instanceof ContributionRevertedError) {
        try {
          input.storage.removeItem(key);
          return { status: 'failed', message: error.message };
        } catch {
          /* Keep the journal until its final status can be shown safely. */
        }
      }
      rememberUncertainty(saved, error, key, input.storage);
      return pendingOutcome(error, saved);
    }
  });
}
