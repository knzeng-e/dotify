import type { ProtectedAudioUpload } from './preparedUpload';
import { parsePublicationCapacity, PublicationCapacityError } from './publicationCapacity';

export class AudioPreparationError extends Error {
  constructor(
    message: string,
    readonly discard?: () => Promise<void>,
    readonly canRetry = true
  ) {
    super(message);
    this.name = 'AudioPreparationError';
  }
}
export class InvalidPreparationResponse extends AudioPreparationError {
  constructor() {
    super('Invalid audio preparation response.', undefined, false);
  }
}

// A pending response may carry the current visit's one-shot status reader.
export class AudioPreparationPending extends Error {
  constructor(
    message = 'Your music is still being prepared. You can come back here to check on it.',
    readonly check?: () => Promise<ProtectedAudioUpload>,
    readonly needsSignIn = false
  ) {
    super(message);
    this.name = 'AudioPreparationPending';
  }
}
export type AudioPreparationProgress = { storedBlocks: number; totalBlocks: number };
export type AudioPreparationPhase = 'queued' | 'encoding' | 'encrypting' | 'publishing' | 'ready' | 'failed';
type Job = {
  progress?: AudioPreparationProgress;
  reason?: string;
  retryableAdmission?: boolean;
  removalReview?: string;
  attempts?: number;
  failure?: { stage?: string; storageStatus?: number; capacity?: unknown };
  id: string;
  state: AudioPreparationPhase;
  result?: { ref: string; runtimeAddress: string; contentHash: string; keyVersion: string };
};
const retainedForReview = 'Dotify is keeping these files for review. Contact the Dotify team before trying again.';
const phases: AudioPreparationPhase[] = ['queued', 'encoding', 'encrypting', 'publishing', 'ready', 'failed'];
export const AUDIO_PREPARATION_LABELS: Record<AudioPreparationPhase, string> = {
  queued: 'Your music is queued',
  encoding: 'Preparing streaming audio',
  encrypting: 'Protecting your music',
  publishing: 'Dotify is saving the encrypted audio.',
  ready: 'Checking your saved audio',
  failed: 'Audio preparation needs another try'
};
export function audioPreparationLabel(phase: AudioPreparationPhase, progress?: AudioPreparationProgress) {
  if (phase !== 'publishing' || !progress) return AUDIO_PREPARATION_LABELS[phase];
  return progress.storedBlocks === progress.totalBlocks
    ? 'Checking your saved audio'
    : `${Math.floor((100 * progress.storedBlocks) / progress.totalBlocks)}% of audio blocks confirmed`;
}
export function readPreparationHandle(key: string): string | null {
  try {
    const handle = localStorage.getItem(key);
    // A server can reuse a job ID. A local revision keeps an old response
    // from erasing a new upload's handle. Accept the previous bare ID too.
    return handle && /^[0-9a-f-]{36}(?::[0-9a-f-]{36})?$/.test(handle) ? handle : null;
  } catch {
    return null;
  }
}
function localRevision() {
  try {
    return crypto.randomUUID();
  } catch {
    // Older browsers may only offer getRandomValues. Keep the 36-character
    // local suffix distinct from the service's removal review.
    return Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('');
  }
}
export async function waitForAudioPreparation(input: {
  job: unknown;
  resumeId?: string;
  assertCurrent?: (id: string) => void;
  assertReady?: (result: NonNullable<Job['result']>) => void;
  storageKey: string;
  onHandleSaved?: (handle: string) => void;
  request: (id: string, retry?: boolean) => Promise<unknown>;
  onProgress?: (phase: AudioPreparationPhase, progress?: AudioPreparationProgress) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  retryFailed?: boolean;
  /** A manual check only inspects the supplied status. No retry or poll loop. */
  checkOnly?: boolean;
  discard?: (id: string, review: string) => Promise<void>;
}) {
  const now = input.now ?? Date.now;
  const started = now();
  const sleep = input.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  let job = input.job as Job;
  let id = input.resumeId;
  let hasHandle = Boolean(id);
  let previous: string | undefined;
  let lastChange = started;
  for (;;) {
    if (!job || typeof job.id !== 'string' || !/^[0-9a-f-]{36}$/.test(job.id) || !phases.includes(job.state) || (id && job.id !== id))
      throw new Error('Invalid audio preparation response.');
    const progress = job.progress;
    // POST and GET share this validation before saving a job or showing
    // progress. A requeued job can retain its previous reason. A mixed reply cannot
    // authorize cleanup, complete a release or trigger another attempt.
    if (
      'error' in job ||
      'code' in job ||
      (job.state !== 'failed' && (job.failure !== undefined || job.retryableAdmission !== undefined)) ||
      (job.state === 'ready' && job.reason !== undefined) ||
      (job.attempts !== undefined && (!Number.isInteger(job.attempts) || job.attempts < 0 || job.attempts > 3)) ||
      (job.state !== 'publishing' && progress !== undefined) ||
      (job.state !== 'ready' && job.result !== undefined) ||
      (job.removalReview !== undefined && (job.state !== 'failed' || job.attempts !== 3))
    )
      throw new InvalidPreparationResponse();
    if (
      progress !== undefined &&
      (!progress ||
        !Number.isSafeInteger(progress.storedBlocks) ||
        !Number.isSafeInteger(progress.totalBlocks) ||
        progress.storedBlocks < 0 ||
        progress.totalBlocks < 1 ||
        progress.totalBlocks > 2048 ||
        progress.storedBlocks > progress.totalBlocks)
    )
      throw new Error('Invalid audio preparation progress.');
    // Retain a new 202 acknowledgment even after leaving Studio. Never
    // replace another attempt's handle or revive it from a late poll.
    if (!id) {
      id = job.id;
      try {
        if (!readPreparationHandle(input.storageKey)) {
          const handle = `${id}:${localRevision()}`;
          localStorage.setItem(input.storageKey, handle);
          hasHandle = true;
          input.onHandleSaved?.(handle);
        }
      } catch {
        /* Server job remains durable when local storage is unavailable. */
      }
    }
    input.assertCurrent?.(id);
    const checkpoint = `${job.state}:${progress?.storedBlocks ?? ''}:${progress?.totalBlocks ?? ''}`;
    if (checkpoint !== previous) {
      input.onProgress?.(job.state, progress);
      input.assertCurrent?.(id);
      previous = checkpoint;
      lastChange = now();
    }
    if (job.state === 'ready') {
      if (!job.result || typeof job.result.ref !== 'string' || !job.result.ref.startsWith('dotify:enc:v3:key-v'))
        throw new Error('The prepared audio reference is missing.');
      input.assertReady?.(job.result);
      try {
        if (hasHandle) localStorage.removeItem(input.storageKey);
      } catch {
        /* No sensitive material is stored. */
      }
      return job.result;
    }
    if (job.state === 'failed') {
      const needsAdmission = job.reason === 'PUBLICATION_NOT_ADMITTED';
      const canRetry =
        job.reason !== 'RETRY_LIMIT' &&
        (!needsAdmission || job.retryableAdmission === true) &&
        (job.attempts === undefined || (Number.isSafeInteger(job.attempts) && job.attempts >= 0 && job.attempts < 3));
      if (!input.checkOnly && input.retryFailed && canRetry) {
        input.retryFailed = false;
        try {
          job = (await input.request(id, true)) as Job;
        } catch (error) {
          input.assertCurrent?.(id);
          if (error instanceof PublicationCapacityError) throw error;
          const code = (error as { code?: string })?.code ?? '';
          // A retry can race a different tab or an operator. Its error never grants permission to delete.
          if (code === 'STREAMING_RETRY_LIMIT' || code === 'STREAMING_RECOVERY_REQUIRED') throw new AudioPreparationError(retainedForReview, undefined, false);
          throw new AudioPreparationError(
            error instanceof Error ? error.message : 'Preparation could not resume.',
            undefined,
            code !== 'STREAMING_PUBLICATION_NOT_ADMITTED'
          );
        }
        continue;
      }
      const capacity = parsePublicationCapacity(job.failure?.capacity);
      if (capacity) throw capacity;
      // Only a terminal job with an explicit positive decision may invite review.
      // The service rechecks storage again when it receives the removal request.
      const review = job.removalReview;
      const offerRemoval =
        job.attempts === 3 &&
        (job.reason === 'RETRY_LIMIT' || job.reason === undefined) &&
        typeof review === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(review) &&
        job.retryableAdmission === undefined &&
        job.failure?.capacity === undefined &&
        input.discard;
      throw new AudioPreparationError(
        needsAdmission && canRetry
          ? 'Your prepared audio needs a fresh capacity check. Try publishing again to resume the same draft.'
          : needsAdmission
            ? 'Publishing is not enabled for this audio yet. Your draft is safe. Please contact the Dotify operator before trying again.'
            : !canRetry
              ? offerRemoval
                ? 'Preparation failed three times. You can delete this preparation to start over.'
                : retainedForReview
              : job.failure?.stage === 'storage' && job.failure.storageStatus === 403
                ? 'The storage service is refusing new uploads. Your prepared music is saved. Please try again after the service is restored.'
                : job.failure?.stage === 'storage'
                  ? 'The storage service could not save your prepared audio. Your upload is saved. Try publishing again to resume.'
                  : 'Audio preparation could not finish. Your upload is saved. Try publishing again to resume.',
        offerRemoval ? () => offerRemoval(id!, review) : undefined,
        canRetry
      );
    }
    // A healthy stream of confirmed receipts can outlive the former 15-minute
    // foreground limit. An idle or very long wait hands back the saved job;
    // it never retries, discards it, or labels it a storage failure.
    if (input.checkOnly || now() - lastChange > 15 * 60_000 || now() - started > 2 * 60 * 60_000) throw new AudioPreparationPending();
    await sleep(2500);
    let failure: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        job = (await input.request(id)) as Job;
        failure = undefined;
        break;
      } catch (error) {
        input.assertCurrent?.(id);
        failure = error;
        if (attempt < 2) await sleep(1000 * (attempt + 1));
      }
    }
    if (failure) {
      if (failure instanceof Error && ['TimeoutError', 'AbortError', 'TypeError'].includes(failure.name))
        throw new AudioPreparationPending('Preparation could not be checked over this connection. You can try again with this draft.');
      throw failure;
    }
  }
}
