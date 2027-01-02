import type { TransactionFeedback } from '../../shared/types';
import type { ProtectedAudioUpload } from '../uploads/preparedUpload';
import { PublicationCapacityError, publicationCapacityFeedback } from '../uploads/publicationCapacity';
import { publicationDeclined } from './publicationRecovery';
import { AudioPreparationError, AudioPreparationPending, InvalidPreparationResponse } from '../uploads/streamingPreparation';

type PreparationReview = {
  begin: () => (() => void) | null;
  current: () => boolean;
  runtimeAddress: string | null;
  contentHash: string;
  onReady: (audio: ProtectedAudioUpload) => void;
  removalAction: (discard: NonNullable<AudioPreparationError['discard']>) => NonNullable<TransactionFeedback['recoveryAction']>;
  present: (notice: TransactionFeedback) => void;
};

// A check can reuse the visit's accepted recording. It has no reference to
// a file uploader, the next publication stage or a registry writer.
export function reviewPreparation(pending: AudioPreparationPending, review: PreparationReview) {
  function offer(check: AudioPreparationPending['check'], notice: TransactionFeedback) {
    review.present({
      ...notice,
      recoveryAction: check && {
        label: pending.needsSignIn ? 'Sign in and check' : 'Check preparation',
        checkPreparation: true,
        run: () => void inspect(check)
      }
    });
  }

  async function inspect(check: NonNullable<AudioPreparationPending['check']>) {
    if (!review.current()) return;
    const finish = review.begin();
    if (!finish) return;
    try {
      review.present({ tone: 'pending', checkingPreparation: true, title: 'Checking preparation', message: 'Checking this recording only.' });
      const audio = await check();
      if (!review.current()) return;
      review.onReady(audio);
      review.present({ tone: 'success', title: 'Music ready', message: 'Review your draft, then publish when you’re ready.' });
    } catch (error) {
      if (!review.current()) return;
      if (error instanceof AudioPreparationPending) {
        reviewPreparation(error, review);
        return;
      }
      if (error instanceof PublicationCapacityError) {
        review.present({
          tone: 'error',
          ...publicationCapacityFeedback(error, { runtimeAddress: review.runtimeAddress, contentHash: review.contentHash, audioSent: true })
        });
        return;
      }
      if (error instanceof AudioPreparationError && !(error instanceof InvalidPreparationResponse)) {
        review.present({
          tone: 'error',
          title: 'Publication needs attention',
          message: error.message,
          recoveryAction: !error.canRetry && error.discard ? review.removalAction(error.discard) : undefined
        });
        return;
      }
      if (pending.needsSignIn && publicationDeclined(error)) {
        offer(check, { tone: 'error', title: 'Sign-in declined', message: 'Close to review your draft.' });
        return;
      }
      // A lookup can lose its session, fail in transit, or find an expired
      // job. None of those authorize another attempt or a replacement upload.
      offer(check, unknown);
    } finally {
      finish();
    }
  }

  const unknown: TransactionFeedback = { tone: 'error', title: 'Couldn’t check preparation', message: 'Publishing may send the file again.' };
  offer(pending.check, pending.check ? { tone: 'pending', title: 'Recording received', message: pending.message } : unknown);
}
