import { expect, it, vi } from 'vitest';
import type { TransactionFeedback } from '../../shared/types';
import { AudioPreparationError, AudioPreparationPending, InvalidPreparationResponse } from '../uploads/streamingPreparation';
import { reviewPreparation } from './reviewPreparation';

async function checkFailure(error: Error, leave = false) {
  let current = true;
  const check = vi.fn(async () => {
    if (leave) current = false;
    throw error;
  });
  const notices: TransactionFeedback[] = [];
  const onReady = vi.fn();
  const removalAction = vi.fn((discard: () => Promise<void>) => ({
    label: 'Review deletion',
    confirmPreparationRemoval: { title: 'After rain' },
    run: discard
  }));
  await new Promise<void>(finish => {
    reviewPreparation(new AudioPreparationPending(undefined, check), {
      current: () => current,
      begin: () => finish,
      contentHash: '0x' + 'a'.repeat(64),
      runtimeAddress: null,
      onReady,
      removalAction,
      present: notice => notices.push(notice)
    });
    notices[0].recoveryAction!.run();
  });
  expect(check).toHaveBeenCalledOnce();
  expect(onReady).not.toHaveBeenCalled();
  return { notice: notices[notices.length - 1], removalAction };
}

it('offers a separate deletion review after a terminal check without using the removal capability', async () => {
  const discard = vi.fn<() => Promise<void>>();
  const { notice, removalAction } = await checkFailure(new AudioPreparationError('Retry limit', discard, false));
  expect(removalAction).toHaveBeenCalledWith(discard);
  expect(notice).toMatchObject({ tone: 'error', recoveryAction: { label: 'Review deletion', confirmPreparationRemoval: { title: 'After rain' } } });
  expect(notice.recoveryAction?.checkPreparation).toBeUndefined();
  expect(discard).not.toHaveBeenCalled();
});

it('does not present a late deletion review after the artist leaves this draft', async () => {
  const discard = vi.fn<() => Promise<void>>();
  const { notice, removalAction } = await checkFailure(new AudioPreparationError('Retry limit', discard, false), true);
  expect(notice.checkingPreparation).toBe(true);
  expect(removalAction).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it('never offers a retry or deletion for a retained, retryable or malformed status', async () => {
  const discard = vi.fn<() => Promise<void>>();
  const retained = await checkFailure(new AudioPreparationError('Retained', undefined, false));
  const retryable = await checkFailure(new AudioPreparationError('Retryable', discard, true));
  const malformed = await checkFailure(Object.assign(new InvalidPreparationResponse(), { discard }));
  expect(retained.notice.recoveryAction).toBeUndefined();
  expect(retryable.notice.recoveryAction).toBeUndefined();
  expect(malformed.notice.recoveryAction).toMatchObject({ label: 'Check preparation', checkPreparation: true });
  for (const result of [retained, retryable, malformed]) expect(result.removalAction).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});
