import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogTrack, TransactionFeedback } from '../../shared/types';
import { RuntimeTransactionReverted } from '../runtime/runtimePorts';
import { createReleaseUpdates, type RefreshRelease, type ReleaseUpdateState } from './releaseUpdate';

const artist = `0x${'11'.repeat(20)}` as const;
const runtime = `0x${'22'.repeat(20)}`;
const hash = `0x${'33'.repeat(32)}` as const;
const txHash = `0x${'44'.repeat(32)}` as const;
const track = {
  source: 'artist',
  artistAddress: artist,
  hash,
  id: `${runtime}:${hash}`,
  title: 'Night lights',
  active: true,
  accessMode: 'free',
  priceDot: '0',
  pricePlanck: 0n,
  personhoodLevel: 'DIM1'
} as CatalogTrack;
const change = { kind: 'access', mode: 'classic', level: 'DIM1', priceDot: '4.21' } as const;
const paid = { ...track, accessMode: change.mode, priceDot: change.priceDot, pricePlanck: 4210000000000000000n };

function setup() {
  const refresh = vi.fn<RefreshRelease>(async () => [paid]);
  const writer = {
    contributionConfirmationMode: 'finalized-event' as const,
    setAccessMode: vi.fn(async () => txHash),
    setReleaseActive: vi.fn(async () => txHash),
    waitForTransaction: vi.fn(async () => {})
  };
  const getWriter = vi.fn(() => writer);
  const state = { feedback: null as TransactionFeedback | null, update: null as ReleaseUpdateState | null };
  const updates = createReleaseUpdates(
    refresh,
    value => {
      state.feedback = typeof value === 'function' ? value(state.feedback) : value;
    },
    value => {
      state.update = value;
    }
  );
  return { refresh, writer, getWriter, state, ...updates };
}

describe('post-write release checks', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('only confirms the exact runtime and price, preserving the submission proof and current player selection', async () => {
    const { refresh, writer, getWriter, state, submit } = setup();
    refresh.mockResolvedValueOnce([{ ...paid, id: `${artist}:${hash}` }]).mockResolvedValueOnce([{ ...paid, pricePlanck: 0n }]);
    const submitted = submit(track, change, getWriter);
    await submit(track, change, getWriter);
    await vi.advanceTimersByTimeAsync(9999);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(state.feedback).toMatchObject({ tone: 'pending', txHash });
    expect(state.update?.releaseActionId).toBe(`${track.id}:access`);
    await vi.advanceTimersByTimeAsync(1);
    await submitted;
    expect(writer.setAccessMode).toHaveBeenCalledExactlyOnceWith(runtime, {
      contentHash: hash,
      accessMode: 1,
      pricePlanck: paid.pricePlanck,
      requiredPersonhood: 0
    });
    expect(writer.waitForTransaction).toHaveBeenCalledExactlyOnceWith(txHash);
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenLastCalledWith(undefined, { fresh: true, confirmRelease: track });
    expect(state.feedback).toMatchObject({ tone: 'success', title: 'Access updated', txHash, proofKind: 'substrate-extrinsic' });
    expect(state.update?.releaseActionId).toBeNull();
  });

  it('keeps the approved change pending after outages and stale values, coalesces retries and never signs twice', async () => {
    const { refresh, getWriter, state, submit } = setup();
    refresh.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]).mockResolvedValueOnce([track]);
    const submitted = submit(track, change, getWriter);
    await vi.runAllTimersAsync();
    await submitted;
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(state.feedback).toMatchObject({ tone: 'pending', txHash, recoveryAction: { label: 'Check catalog' } });
    const check = state.update?.retries.get(track.id);
    expect(check).toBe(state.feedback?.recoveryAction?.run);
    await submit(track, change, getWriter);
    check!();
    check!();
    await vi.runAllTimersAsync();
    check!();
    expect(state.feedback?.tone).toBe('success');
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(state.update?.retries.size).toBe(0);
    expect(getWriter).toHaveBeenCalledTimes(1);
  });

  it('checks active state, release owner, hash and personhood before confirming HumanFree', async () => {
    const { refresh, getWriter, state, submit, writer } = setup();
    const human = { ...track, accessMode: 'human-free', personhoodLevel: 'DIM2' } as const;
    refresh
      .mockResolvedValueOnce([{ ...human, hash: txHash }])
      .mockResolvedValueOnce([{ ...human, artistAddress: txHash }])
      .mockResolvedValueOnce([{ ...human, active: false }])
      .mockResolvedValueOnce([{ ...human, personhoodLevel: 'DIM1' }])
      .mockResolvedValueOnce([human]);
    const submitted = submit(track, { ...change, mode: 'human-free', level: 'DIM2' }, getWriter);
    await vi.runAllTimersAsync();
    await submitted;
    expect(writer.setAccessMode).toHaveBeenCalledExactlyOnceWith(runtime, { contentHash: hash, accessMode: 0, pricePlanck: 0n, requiredPersonhood: 2 });
    state.feedback?.recoveryAction?.run();
    await vi.runAllTimersAsync();
    expect(state.feedback?.tone).toBe('pending');
    state.feedback?.recoveryAction?.run();
    await vi.runAllTimersAsync();
    expect(state.feedback?.tone).toBe('success');
  });

  it('requires an explicit matching inactive record, not an empty public catalog', async () => {
    const { refresh, getWriter, state, submit, writer } = setup();
    refresh.mockResolvedValueOnce([]).mockResolvedValueOnce([{ ...track, active: false }]);
    const submitted = submit(track, { kind: 'active', active: false }, getWriter);
    await vi.runAllTimersAsync();
    await submitted;
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(writer.setReleaseActive).toHaveBeenCalledExactlyOnceWith(runtime, hash, false);
    expect(state.feedback).toMatchObject({ tone: 'success', title: 'Release deactivated' });
  });

  it('shows denials and confirmed reversions without starting catalog checks', async () => {
    const { refresh, writer, getWriter, state, submit } = setup();
    writer.setAccessMode.mockRejectedValueOnce(new Error('Rejected by artist'));
    await submit(track, change, getWriter);
    expect(state.feedback).toMatchObject({ tone: 'error', message: 'Rejected by artist' });
    expect(writer.waitForTransaction).not.toHaveBeenCalled();
    writer.waitForTransaction.mockRejectedValueOnce(new RuntimeTransactionReverted('Reverted'));
    await submit(track, change, getWriter);
    expect(state.feedback).toMatchObject({ tone: 'error', txHash });
    expect(state.update?.retries.size).toBe(0);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('keeps an uncertain receipt pending until the same hash is confirmed, even across repeated checks', async () => {
    const { refresh, writer, getWriter, state, submit } = setup();
    writer.waitForTransaction.mockRejectedValueOnce(new Error('Missing receipt')).mockRejectedValueOnce(new Error('Pending'));
    await submit(track, change, getWriter);
    expect(state.feedback).toMatchObject({ tone: 'pending', txHash, recoveryAction: { label: 'Check transaction' } });
    expect(state.feedback?.message).not.toContain('included');
    const retry = state.feedback?.recoveryAction?.run;
    retry!();
    retry!();
    await vi.runAllTimersAsync();
    expect(state.feedback?.tone).toBe('pending');
    expect(refresh).not.toHaveBeenCalled();
    await submit(track, change, getWriter);
    state.update?.retries.get(track.id)?.();
    await vi.runAllTimersAsync();
    expect(state.feedback).toMatchObject({ tone: 'success', txHash });
    expect(writer.waitForTransaction.mock.calls).toEqual([[txHash], [txHash], [txHash]]);
    expect(writer.setAccessMode).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps delayed checks isolated when an artist switches to another release with the same hash', async () => {
    const { refresh, getWriter, state, submit } = setup();
    const other = { ...track, id: `${artist}:${hash}` };
    refresh.mockResolvedValue([]);
    const first = submit(track, change, getWriter);
    await vi.runAllTimersAsync();
    await first;
    const second = submit(other, change, getWriter);
    await vi.runAllTimersAsync();
    await second;
    expect(state.update?.retries.size).toBe(2);
    refresh.mockResolvedValueOnce([paid]);
    state.update?.retries.get(track.id)?.();
    await vi.runAllTimersAsync();
    expect(state.update?.retries.has(other.id)).toBe(true);
    expect(state.update?.retries.has(track.id)).toBe(false);
    expect(getWriter).toHaveBeenCalledTimes(2);
  });

  it('discards late results after disconnect and preserves another active dialog', async () => {
    const { refresh, getWriter, state, submit, reset } = setup();
    let resolve!: (tracks: CatalogTrack[]) => void;
    refresh.mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    );
    const first = submit(track, change, getWriter);
    await vi.advanceTimersByTimeAsync(0);
    reset();
    expect(state.feedback).toBeNull();
    const second = submit(track, change, getWriter);
    state.feedback = { operationId: 'other', tone: 'pending', title: 'Approve payment', message: '' };
    await second;
    resolve([track]);
    await first;
    expect(state.feedback.operationId).toBe('other');
    expect(state.update?.retries.size).toBe(0);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('cancels the timer on network change and invalidates retries from a disconnected session', async () => {
    const { refresh, getWriter, state, submit, reset } = setup();
    refresh.mockResolvedValue([]);
    const first = submit(track, change, getWriter);
    await vi.advanceTimersByTimeAsync(0);
    reset();
    await first;
    expect(vi.getTimerCount()).toBe(0);
    const second = submit(track, change, getWriter);
    await vi.runAllTimersAsync();
    await second;
    const retry = state.feedback?.recoveryAction?.run;
    expect(retry).toBeDefined();
    reset();
    retry!();
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(state.feedback).toBeNull();
  });
});
