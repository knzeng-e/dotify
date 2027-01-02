import { PublicationCapacityError } from './publicationCapacity';
import { describe, it, expect, vi } from 'vitest';
import { waitForAudioPreparation, AudioPreparationError, AudioPreparationPending, audioPreparationLabel } from './streamingPreparation';
const id = '12345678-1234-4234-8234-123456789abc';
const removalReview = '033153f8-ae41-485a-8be2-b29c89eb17e9';
it('does not retry or discard a persisted publication admission refusal', async () => {
  const request = vi.fn(),
    discard = vi.fn();
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'failed', attempts: 1, reason: 'PUBLICATION_NOT_ADMITTED' },
      storageKey: 'synthetic',
      request,
      discard,
      retryFailed: true
    })
  ).rejects.toMatchObject({ canRetry: false, discard: undefined, message: expect.stringContaining('not enabled') });
  expect(request).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it('retries the same legacy failed job when the registered publisher advertises prepared admission recovery', async () => {
  const request = vi.fn().mockResolvedValue(ready);
  const discard = vi.fn();
  const job = { id, state: 'failed', attempts: 1, reason: 'PUBLICATION_NOT_ADMITTED', retryableAdmission: true };
  await expect(waitForAudioPreparation({ job, storageKey: 'legacy-large-audio', request, discard })).rejects.toMatchObject({
    canRetry: true,
    discard: undefined,
    message: expect.stringContaining('fresh capacity check')
  });
  expect(request).not.toHaveBeenCalled();
  await expect(waitForAudioPreparation({ job, storageKey: 'legacy-large-audio', request, discard, retryFailed: true })).resolves.toEqual(ready.result);
  expect(request).toHaveBeenCalledExactlyOnceWith(id, true);
  expect(discard).not.toHaveBeenCalled();
});

it('explains an older saved job whose retry now needs publication admission', async () => {
  const request = vi.fn().mockRejectedValue(Object.assign(new Error('Publication needs operator admission.'), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED' }));
  await expect(
    waitForAudioPreparation({ job: { id, state: 'failed' }, storageKey: 'synthetic', request, discard: vi.fn(), retryFailed: true })
  ).rejects.toMatchObject({
    canRetry: false,
    discard: undefined,
    message: 'Publication needs operator admission.'
  });
  expect(request).toHaveBeenCalledTimes(1);
});
const ready = {
  id,
  state: 'ready',
  result: {
    ref: 'dotify:enc:v3:key-v2:ipfs://Qm4SqYb857winFMDRhCDJobJKar9BDtsE8q1oZhDVSrZhC',
    runtimeAddress: `0x${'12'.repeat(20)}`,
    contentHash: `0x${'34'.repeat(32)}`,
    keyVersion: 'dotify-content-key-v2'
  }
};
it('keeps the same audio job available for an explicit retry after a storage refill', async () => {
  const capacity = {
    kind: 'bulletin-quota',
    account: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
    genesis: `0x${'ab'.repeat(32)}`,
    transactions: 2,
    storageBytes: '1024',
    renewalBytes: '0'
  };
  const job = { id, state: 'failed', attempts: 0, failure: { stage: 'storage', capacity } };
  const request = vi.fn().mockResolvedValue(ready);
  const discard = vi.fn();
  const input = { job, storageKey: 'refill', request, discard };
  await expect(waitForAudioPreparation(input)).rejects.toBeInstanceOf(PublicationCapacityError);
  expect(request).not.toHaveBeenCalled();
  await expect(waitForAudioPreparation({ ...input, retryFailed: true })).resolves.toEqual(ready.result);
  expect(request).toHaveBeenCalledExactlyOnceWith(id, true);
  expect(discard).not.toHaveBeenCalled();
});

describe('artist streaming preparation', () => {
  it('reports real phases and finishes without re-uploading the master', async () => {
    const states: string[] = [];
    const request = vi.fn().mockResolvedValueOnce({ id, state: 'encoding' }).mockResolvedValueOnce({ id, state: 'publishing' }).mockResolvedValue(ready);
    expect(
      await waitForAudioPreparation({
        job: { id, state: 'queued' },
        storageKey: 'synthetic',
        request,
        sleep: async () => {},
        onProgress: phase => states.push(phase)
      })
    ).toEqual(ready.result);
    expect(states).toEqual(['queued', 'encoding', 'publishing', 'ready']);
    expect(request).toHaveBeenCalledTimes(3);
  });
  it('allows one explicit resume of a failed job and never loops encoder retries', async () => {
    const request = vi.fn().mockResolvedValueOnce({ id, state: 'queued' }).mockResolvedValue({ id, state: 'failed' });
    await expect(
      waitForAudioPreparation({ job: { id, state: 'failed' }, storageKey: 'synthetic', request, retryFailed: true, sleep: async () => {} })
    ).rejects.toThrow('Your upload is saved');
    expect(request.mock.calls[0]).toEqual([id, true]);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('rejects job substitution and bounds stalled polling without starting another upload', async () => {
    await expect(
      waitForAudioPreparation({
        job: { id, state: 'queued' },
        storageKey: 'synthetic',
        request: async () => ({ ...ready, id: '99999999-1234-4234-8234-123456789abc' }),
        sleep: async () => {}
      })
    ).rejects.toThrow('Invalid audio preparation');
    let clock = 1;
    await expect(
      waitForAudioPreparation({
        job: { id, state: 'queued' },
        storageKey: 'synthetic',
        request: async () => ({ id, state: 'queued' }),
        now: () => clock,
        sleep: async () => {
          clock += 16 * 60_000;
        }
      })
    ).rejects.toThrow('still being prepared');
  });
});

it.each([
  {},
  { discardable: false },
  { removalReview: 'yes' },
  { removalReview: true },
  { removalReview, retryableAdmission: true },
  { removalReview, attempts: undefined },
  { removalReview, attempts: 2 },
  { removalReview, attempts: 4 },
  { removalReview, attempts: '3' },
  { removalReview, result: ready.result },
  { removalReview, progress: { storedBlocks: 1, totalBlocks: 3 } },
  { removalReview, progress: { storedBlocks: 3, totalBlocks: 3 } },
  { removalReview, failure: { capacity: {} } },
  { removalReview, reason: 'PUBLICATION_NOT_ADMITTED' },
  { removalReview, reason: 'OTHER' }
])('needs an explicit, consistent storage decision before offering removal %o', async detail => {
  const request = vi.fn();
  const discard = vi.fn();
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'failed', attempts: 3, reason: 'RETRY_LIMIT', ...detail },
      storageKey: 'guard',
      request,
      discard,
      retryFailed: true
    })
  ).rejects.toMatchObject({ canRetry: false, discard: undefined });
  expect(request).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it.each([
  { state: 'failed', attempts: 2, reason: 'PREPARATION_FAILED' },
  { state: 'failed', attempts: 1, reason: 'PUBLICATION_NOT_ADMITTED', retryableAdmission: true },
  { state: 'queued' },
  { state: 'encoding' },
  { state: 'encrypting' },
  { state: 'publishing', progress: { storedBlocks: 1, totalBlocks: 3 } }
])('keeps the saved handle and sends no request when a resumable $state job includes a removal review', async job => {
  const request = vi.fn().mockResolvedValue(ready);
  const discard = vi.fn();
  const storage = { setItem: vi.fn(), removeItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  try {
    await expect(
      waitForAudioPreparation({
        job: { id, ...job, removalReview },
        resumeId: id,
        retryFailed: true,
        storageKey: 'mixed',
        request,
        sleep: async () => {},
        discard
      })
    ).rejects.toMatchObject({ canRetry: false, discard: undefined, message: expect.stringContaining('Invalid audio preparation') });
    expect(request).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each(['STREAMING_RETRY_LIMIT', 'STREAMING_RECOVERY_REQUIRED', undefined])('a lost or refused retry cannot authorize deletion (%s)', async code => {
  const request = vi.fn().mockRejectedValue(Object.assign(new Error('Retry blocked'), { code }));
  const discard = vi.fn();
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'failed', attempts: 2 },
      storageKey: 'retry',
      request,
      discard,
      retryFailed: true
    })
  ).rejects.toMatchObject({ canRetry: !code, discard: undefined });
  expect(request).toHaveBeenCalledExactlyOnceWith(id, true);
  expect(discard).not.toHaveBeenCalled();
});

it.each(['RETRY_LIMIT', undefined])('waits for explicit removal after the server clears exhausted files (%s)', async reason => {
  const discard = vi.fn().mockResolvedValue(undefined);
  let failure: unknown;
  try {
    await waitForAudioPreparation({ job: { id, state: 'failed', attempts: 3, reason, removalReview }, storageKey: 'synthetic', request: vi.fn(), discard });
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(AudioPreparationError);
  expect(discard).not.toHaveBeenCalled();
  await (failure as AudioPreparationError).discard!();
  expect(discard).toHaveBeenCalledWith(id, removalReview);
});

it('distinguishes storage refusal and exhausted attempts without losing the saved job', async () => {
  const request = vi.fn();
  const discard = vi.fn();
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'failed', attempts: 2, failure: { stage: 'storage', storageStatus: 403 } },
      storageKey: 'synthetic',
      request,
      discard
    })
  ).rejects.toMatchObject({ canRetry: true, message: expect.stringContaining('refusing new uploads') });
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'failed', attempts: 3, failure: { stage: 'storage', storageStatus: 403 } },
      storageKey: 'synthetic',
      request,
      discard,
      retryFailed: true
    })
  ).rejects.toMatchObject({ canRetry: false, discard: undefined, message: expect.stringContaining('for review') });
  expect(request).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it('keeps following confirmed progress past fifteen minutes and verifies completion separately', async () => {
  let clock = 1;
  let stored = 0;
  const updates: string[] = [];
  const result = await waitForAudioPreparation({
    job: { id, state: 'publishing', progress: { storedBlocks: 0, totalBlocks: 3 } },
    storageKey: 'slow-preparation',
    now: () => clock,
    sleep: async () => {
      clock += 8 * 60_000;
    },
    request: async () => (++stored > 3 ? ready : { id, state: 'publishing', progress: { storedBlocks: stored, totalBlocks: 3 } }),
    onProgress: (phase, progress) => updates.push(audioPreparationLabel(phase, progress))
  });
  expect(result).toEqual(ready.result);
  expect(updates).toContain('66% of audio blocks confirmed');
  expect(updates).toContain('Checking your saved audio');
  expect(clock).toBeGreaterThan(15 * 60_000);
});

it('hands a stalled saved job back as pending, without retry or discard', async () => {
  let clock = 1;
  const request = vi.fn(async () => ({ id, state: 'publishing' }));
  const discard = vi.fn();
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'publishing' },
      storageKey: 'pending-preparation',
      request,
      discard,
      now: () => clock,
      sleep: async () => {
        clock += 16 * 60_000;
      }
    })
  ).rejects.toBeInstanceOf(AudioPreparationPending);
  expect(request).toHaveBeenCalledExactlyOnceWith(id);
  expect(discard).not.toHaveBeenCalled();
});

it('bounds the overall wait even when receipts keep progressing', async () => {
  let clock = 1,
    stored = 0;
  await expect(
    waitForAudioPreparation({
      job: { id, state: 'publishing' },
      storageKey: 'bounded-preparation',
      request: async () => ({ id, state: 'publishing', progress: { storedBlocks: ++stored, totalBlocks: 100 } }),
      now: () => clock,
      sleep: async () => {
        clock += 10 * 60_000;
      }
    })
  ).rejects.toBeInstanceOf(AudioPreparationPending);
  expect(stored).toBeLessThan(15);
});

it.each([
  { storedBlocks: 2, totalBlocks: 1 },
  { storedBlocks: -1, totalBlocks: 2 },
  { storedBlocks: 1, totalBlocks: 10000 }
])('rejects invented progress: %j', async progress => {
  await expect(waitForAudioPreparation({ job: { id, state: 'publishing', progress }, storageKey: 'invalid', request: vi.fn() })).rejects.toThrow(
    'Invalid audio preparation progress'
  );
});

it('preserves an accepted job when status reads lose their connection', async () => {
  const request = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  const discard = vi.fn();
  await expect(
    waitForAudioPreparation({ job: { id, state: 'publishing' }, storageKey: 'offline', request, discard, sleep: async () => {} })
  ).rejects.toBeInstanceOf(AudioPreparationPending);
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls.every(([requested, retry]) => requested === id && !retry)).toBe(true);
  expect(discard).not.toHaveBeenCalled();
});
