import { ProductHostSigningAllowanceError } from '../productHost/productHost';
import { productCdmPaymentWasNotSubmitted } from '../runtime/productCdmRuntimeAdapter';
import { RuntimeRegistrationStopped, RuntimeTransactionReverted } from '../runtime/runtimePorts';
import type { readPublicationReceipt } from '../runtime/publicationReceipt';
import type { TransactionFeedback } from '../../shared/types';
import { buildReleasePublicationRoadmap } from './releaseForm';

// An empty recovery has no proof reference (for example a lost Host reply).
// Its only evidence can be a fresh, exact match in the public catalog.
export type PublicationRecovery = { receipt?: () => ReturnType<typeof readPublicationReceipt> };
export const publicationWaiting = 'You can check whether your track is visible without signing again.';
export const publicationInconclusive = 'We still can’t confirm publication. You can check again later without signing.';
export const publicationReverted = 'The transaction failed. Review your draft before publishing again.';

export function submissionUncertain(error: unknown, sent: boolean, submissionObserved: boolean) {
  if (error instanceof RuntimeTransactionReverted) return false;
  // A Product broadcast can precede both finality and the first reference.
  if (submissionObserved) return true;
  if (!sent || error instanceof RuntimeRegistrationStopped || error instanceof ProductHostSigningAllowanceError || productCdmPaymentWasNotSubmitted(error))
    return false;
  return !publicationDeclined(error);
}

export function publicationDeclined(error: unknown) {
  // Only an explicit refusal can reopen Publish after a wallet request.
  // The SDK can report TxSigningRejectedError for a cancelled watcher
  // after broadcast. Never treat that name or a message as proof of refusal.
  for (let depth = 0; error && typeof error === 'object' && depth < 8; depth++) {
    const item = error as { name?: string; code?: number; cause?: unknown };
    if (item.code === 4001 || item.name === 'UserRejectedRequestError') return true;
    error = item.cause;
  }
  return false;
}

export function publicationRecoveryFeedback(base: TransactionFeedback, read: () => void, reading: boolean, attempted: boolean): TransactionFeedback {
  return {
    ...base,
    tone: 'pending',
    title: 'Waiting for confirmation',
    message: attempted ? publicationInconclusive : publicationWaiting,
    publicationVisibility: 'unconfirmed',
    publicationCheck: undefined,
    recoveryAction: { label: 'Check again', run: read, disabled: reading },
    steps: buildReleasePublicationRoadmap('registry', base.txHash)?.map(step => {
      if (step.status === 'submitted' || step.status === 'active')
        return { ...step, label: 'Approval unconfirmed', detail: 'Keep this draft open while you check your account activity.' };
      if (step.status === 'upcoming') return { ...step, label: 'Visibility pending', detail: 'Dotify will check the catalog when you ask.' };
      return step;
    })
  };
}
