import { describe, expect, it, vi } from 'vitest';
import { cashTrialSession, readCashTrial } from './directCashTrial';
import { getPaymentManager, type PaymentManager } from '@parity/product-sdk/host';
import { setTruApiClient } from '@parity/product-sdk-host/testing';
import { ResultAsync, type TrUApiClient } from '@parity/truapi';

const id = ('0x' + '1'.repeat(64)) as `0x${string}`;
const destination = ('0x' + '2'.repeat(64)) as `0x${string}`;
const plan = { id, destination, amount: 100n, expectedCash: '0.01', expiresAt: 2000000000000 };

async function file(data: unknown) {
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoded));
  return { bytes: encoded.buffer, fingerprint: Buffer.from(digest).toString('hex') };
}

function fixture() {
  let saved: unknown = null;
  let status: Parameters<PaymentManager['subscribePaymentStatus']>[1] | undefined;
  let interrupt: ((reason?: unknown) => void) | undefined;
  const unsubscribe = vi.fn();
  const storage = {
    readJSON: vi.fn(async () => saved),
    writeJSON: vi.fn(async (_key: string, value: unknown) => {
      saved = value;
    })
  };
  const payment = {
    requestPayment: vi.fn<PaymentManager['requestPayment']>(async () => {}),
    subscribePaymentStatus: vi.fn<PaymentManager['subscribePaymentStatus']>((_id, callback) => {
      status = callback;
      return {
        unsubscribe,
        onInterrupt: callback => {
          interrupt = callback;
          return () => {};
        }
      };
    })
  };
  return {
    storage,
    payment,
    unsubscribe,
    emit: (item: Parameters<NonNullable<typeof status>>[0]) => status?.(item),
    interrupt: (reason?: unknown) => interrupt?.(reason)
  };
}

describe('direct CASH qualification', () => {
  it('only accepts the approved bytes, for the named Product and bounded expected amount', async () => {
    const input = {
      schema: 'dotify.direct-cash-trial.v1',
      product: 'trial.dot',
      asset: 'CASH-Devnet',
      id,
      destination,
      units: '100',
      expectedCash: '0.01',
      expiresAt: plan.expiresAt
    };
    const original = await file(input);
    await expect(readCashTrial(original.bytes, original.fingerprint, 'trial.dot')).resolves.toEqual(plan);
    await expect(readCashTrial(original.bytes, original.fingerprint, 'another.dot')).rejects.toThrow();
    const modified = await file({ ...input, units: '200' });
    await expect(readCashTrial(modified.bytes, original.fingerprint, 'trial.dot')).rejects.toThrow(/exact trial file/);
    const aboveLimit = await file({ ...input, expectedCash: '1.01' });
    await expect(readCashTrial(aboveLimit.bytes, aboveLimit.fingerprint, 'trial.dot')).rejects.toThrow();
  });

  it('records before asking the Host, then restores after lost acknowledgement with no new request', async () => {
    const { storage, payment, emit, unsubscribe } = fixture();
    const signal = new AbortController().signal;
    payment.requestPayment.mockImplementationOnce(async () => {
      expect(await storage.readJSON()).toEqual({ id, amount: '100' });
      throw new Error('lost response');
    });
    const first = cashTrialSession(storage, payment, 'approved');
    await expect(first.request(plan, signal)).resolves.toBe('unconfirmed');
    expect(await first.restore()).toEqual({ id, amount: '100', requestOutcome: 'unconfirmed' });
    expect(payment.requestPayment).toHaveBeenCalledExactlyOnceWith({ id, amount: 100n, destination });
    const reopened = cashTrialSession(storage, payment, 'approved');
    await expect(reopened.request(plan, signal)).rejects.toThrow(/already has a reference/);
    const observed = vi.fn();
    reopened.observe((await reopened.restore())!, observed, signal);
    expect(payment.subscribePaymentStatus).toHaveBeenCalledWith(id, expect.any(Function));
    emit({ tag: 'Processing' });
    emit({ tag: 'ClaimedPartially', value: { actualClaimed: 75n } });
    expect(observed.mock.calls).toEqual([[{ status: 'processing' }], [{ status: 'partial', reportedUnits: '75' }]]);
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(payment.requestPayment).toHaveBeenCalledOnce();
  });

  it('restores the typed refusal returned by the real SDK payment manager', async () => {
    const { storage } = fixture();
    const reason = { tag: 'Domain', value: { tag: 'V2', value: { tag: 'Rejected' } } } as const;
    const request = vi.fn(() => ResultAsync.fromPromise(Promise.reject(reason), () => reason));
    setTruApiClient({ payment: { request } } as unknown as TrUApiClient);
    try {
      const payment = (await getPaymentManager())!;
      const trial = cashTrialSession(storage, payment, 'refusal');
      await expect(trial.request(plan, new AbortController().signal)).resolves.toBe('rejected');
      expect(request).toHaveBeenCalledExactlyOnceWith({ id, amount: 100n, destination, from: undefined });
      expect(await storage.readJSON()).toEqual({ id, amount: '100', requestOutcome: 'rejected' });
      await expect(cashTrialSession(storage, payment, 'refusal').restore()).resolves.toMatchObject({ requestOutcome: 'rejected' });
    } finally {
      setTruApiClient(null);
    }
  });

  it('can read an older saved payment and detach a synchronously interrupted lookup', async () => {
    const { storage, payment, unsubscribe } = fixture();
    const trial = cashTrialSession(storage, payment, 'older');
    await storage.writeJSON('dotify.direct-cash-trial.v1:older', { id, amount: '100' });
    const detach = vi.fn();
    payment.subscribePaymentStatus.mockReturnValueOnce({
      unsubscribe,
      onInterrupt: callback => {
        callback({ reason: { tag: 'Domain', value: { tag: 'V1', value: { tag: 'PaymentNotFound' } } } });
        return detach;
      }
    });
    const saved = (await trial.restore())!;
    expect(saved).toEqual({ id, amount: '100' });
    const observed = vi.fn();
    trial.observe(saved, observed, new AbortController().signal);
    expect(observed).toHaveBeenCalledExactlyOnceWith({ status: 'unknown-reference' });
    expect(detach).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(payment.requestPayment).not.toHaveBeenCalled();
  });

  it('reports the lookup deadline independently of the request outcome', async () => {
    const { storage, payment, unsubscribe } = fixture();
    const trial = cashTrialSession(storage, payment, 'deadline');
    const signal = new AbortController().signal;
    await trial.request(plan, signal);
    const saved = (await trial.restore())!;
    const observed = vi.fn();
    vi.useFakeTimers();
    try {
      trial.observe(saved, observed, signal);
      await vi.advanceTimersByTimeAsync(10000);
      expect(observed).toHaveBeenCalledExactlyOnceWith({ status: 'timeout' });
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(await trial.restore()).toEqual({ id, amount: '100', requestOutcome: 'accepted' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks simultaneous opens and refuses to pay if saving is unavailable', async () => {
    const { storage, payment } = fixture();
    const signal = new AbortController().signal;
    const trial = cashTrialSession(storage, payment, 'concurrent');
    storage.writeJSON.mockRejectedValueOnce(new Error('Host storage unavailable'));
    const first = trial.request(plan, signal);
    const second = trial.request(plan, signal);
    await expect(second).rejects.toThrow(/already open/);
    await expect(first).rejects.toThrow(/unavailable/);
    expect(payment.requestPayment).not.toHaveBeenCalled();
  });

  it('distinguishes a reported failure from an unrecognized interruption or malformed partial status', async () => {
    const { storage, payment, emit, interrupt } = fixture();
    const trial = cashTrialSession(storage, payment, 'unresolved');
    const signal = new AbortController().signal;
    await trial.request(plan, signal);
    const saved = (await trial.restore())!;
    const seen = vi.fn();
    trial.observe(saved, seen, signal);
    emit({ tag: 'Failed', value: { reason: 'response lost' } });
    trial.observe(saved, seen, signal);
    interrupt();
    trial.observe(saved, seen, signal);
    emit({ tag: 'ClaimedPartially', value: { actualClaimed: 101n } });
    expect(seen.mock.calls).toEqual([[{ status: 'host-failed' }], [{ status: 'unresolved' }], [{ status: 'unresolved' }]]);
    expect(await trial.restore()).toEqual(saved);
    expect(payment.requestPayment).toHaveBeenCalledOnce();
  });

  it('stops a status read when the panel closes and labels completion as a Host observation', async () => {
    const { storage, payment, emit, unsubscribe } = fixture();
    const trial = cashTrialSession(storage, payment, 'readback');
    const stop = new AbortController();
    await trial.request(plan, stop.signal);
    const saved = (await trial.restore())!;
    const observed = vi.fn();
    trial.observe(saved, observed, stop.signal);
    stop.abort();
    emit({ tag: 'Completed' });
    expect(observed).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledOnce();
    trial.observe(saved, observed, new AbortController().signal);
    emit({ tag: 'Completed' });
    expect(observed).toHaveBeenCalledExactlyOnceWith({ status: 'host-complete' });
  });

  it('keeps unversioned domain failures inconclusive and ignores late completion', async () => {
    const { storage, payment, interrupt, emit, unsubscribe } = fixture();
    const trial = cashTrialSession(storage, payment, 'malformed');
    const signal = new AbortController().signal;
    payment.requestPayment.mockRejectedValueOnce(Object.assign(new Error('Unversioned failure'), { cause: { tag: 'Rejected' } }));
    await expect(trial.request(plan, signal)).resolves.toBe('unconfirmed');
    const seen = vi.fn();
    trial.observe((await trial.restore())!, seen, signal);
    interrupt({ reason: { tag: 'PaymentNotFound' } });
    emit({ tag: 'Completed' });
    expect(seen).toHaveBeenCalledExactlyOnceWith({ status: 'unresolved' });
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(payment.requestPayment).toHaveBeenCalledOnce();
  });

  it('retains the original reservation when the diagnostic write fails after AlreadyExists', async () => {
    const { storage, payment } = fixture();
    const signal = new AbortController().signal;
    const reopen = () => cashTrialSession(storage, payment, 'duplicate');
    payment.requestPayment.mockImplementationOnce(async () => {
      storage.writeJSON.mockRejectedValueOnce(new Error('diagnostic unavailable'));
      const cause = { tag: 'Domain', value: { tag: 'V2', value: { tag: 'AlreadyExists' } } };
      throw Object.assign(new Error('duplicate'), { cause });
    });
    await expect(reopen().request(plan, signal)).resolves.toBe('already-exists');
    await expect(reopen().restore()).resolves.toEqual({ id, amount: '100' });
    await expect(reopen().request(plan, signal)).rejects.toThrow(/already has a reference/);
    expect(payment.requestPayment).toHaveBeenCalledOnce();
  });

  it('closes a live subscription even when a partial event lacks its payload', () => {
    const { storage, payment, emit, unsubscribe } = fixture();
    const seen = vi.fn();
    cashTrialSession(storage, payment, 'partial').observe({ id, amount: '100' }, seen, new AbortController().signal);
    emit({ tag: 'ClaimedPartially' } as Parameters<typeof emit>[0]);
    expect(seen).toHaveBeenCalledExactlyOnceWith({ status: 'unresolved' });
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(payment.requestPayment).not.toHaveBeenCalled();
  });
});
