import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CoinPaymentClient,
  ResultAsync,
  VersionedHostCoinPaymentQueryPurseError,
  VersionedHostCoinPaymentQueryPurseRequest,
  VersionedHostCoinPaymentQueryPurseResponse,
  scale,
  type RequestParams,
  type TrUApiClient,
  type TrUApiTransport
} from '@parity/truapi';
import { setTruApiClient } from '@parity/product-sdk-host/testing';
import { createCoinPaymentProbe, probeCoinPayment } from './coinPaymentProbe';

const signal = () => new AbortController().signal;
const unknownPurse = { tag: 'Domain', value: { tag: 'V1', value: 'PurseNotFound' } } as const;
const response = (error: unknown) => ({ match: async (_ok: (value: unknown) => void, fail: (value: unknown) => void) => fail(error) });

afterEach(() => {
  setTruApiClient(null);
  vi.useRealTimers();
});

describe('CoinPayment merchant lookup qualification', () => {
  it('uses the pinned SDK queryPurse V1 wire method and its decoded missing-purse response', async () => {
    const codec = scale.Result(VersionedHostCoinPaymentQueryPurseResponse, scale.CallError(VersionedHostCoinPaymentQueryPurseError));
    const request = vi.fn((params: RequestParams<unknown, unknown>) => {
      expect(params.ids).toMatchObject({ trait: 5, method: 1 });
      const decoded = VersionedHostCoinPaymentQueryPurseRequest.dec(params.payload);
      expect(decoded.tag).toBe('V1');
      expect(decoded.value.purse).toBeGreaterThanOrEqual(0x80000000);
      expect(decoded.value.purse).toBeLessThanOrEqual(0xffffffff);
      expect(params.signal).toBeInstanceOf(AbortSignal);
      const result = params.decodeResponse(codec.enc({ success: false, value: unknownPurse }));
      expect(result).toEqual({ success: false, value: unknownPurse });
      return ResultAsync.fromPromise(Promise.reject(result.value), error => error);
    });
    const client = new CoinPaymentClient({ request } as unknown as TrUApiTransport);
    setTruApiClient({ coinPayment: client } as unknown as TrUApiClient);
    await expect(probeCoinPayment(signal())).resolves.toBe('unknown-purse');
    expect(request).toHaveBeenCalledOnce();
  });

  it.each([
    [unknownPurse, 'unknown-purse'],
    [{ tag: 'Domain', value: { tag: 'V1', value: 'UserAgentCapabilityUnavailable' } }, 'capability-unavailable'],
    [{ tag: 'Domain', value: { tag: 'V1', value: 'Denied' } }, 'denied'],
    [{ tag: 'Unsupported' }, 'unsupported'],
    [{ tag: 'Denied' }, 'denied'],
    [{ tag: 'Domain', value: { tag: 'V2', value: 'PurseNotFound' } }, 'inconclusive'],
    [{ tag: 'Domain', value: { tag: 'V1', value: { tag: 'PurseNotFound' } } }, 'inconclusive'],
    [{ tag: 'PurseNotFound' }, 'inconclusive'],
    [{ tag: 'HostFailure', value: { reason: 'sensitive device information' } }, 'inconclusive']
  ])('classifies only the supported typed result %j', async (error, expected) => {
    const queryPurse = vi.fn(() => response(error));
    await expect(createCoinPaymentProbe(async () => ({ queryPurse }))(signal())).resolves.toBe(expected);
    expect(queryPurse).toHaveBeenCalledOnce();
  });

  it('discards any successful purse payload without inspecting it', async () => {
    const value = new Proxy(
      {},
      {
        get: () => {
          throw Error('private purse');
        }
      }
    );
    const queryPurse = vi.fn(() => ({ match: async (ok: (result: unknown) => void) => ok(value) }));
    await expect(createCoinPaymentProbe(async () => ({ queryPurse }))(signal())).resolves.toBe('unexpected-purse');
  });

  it('cancels its own request and keeps the outstanding slot until the SDK settles', async () => {
    vi.useFakeTimers();
    let settle!: () => void;
    let requestSignal: AbortSignal | undefined;
    const queryPurse = vi.fn((_request, options: { signal: AbortSignal }) => {
      requestSignal = options.signal;
      return {
        match: async (_ok: (value: unknown) => void, fail: (value: unknown) => void) => {
          await new Promise<void>(resolve => {
            settle = resolve;
          });
          fail(unknownPurse);
        }
      };
    });
    const probe = createCoinPaymentProbe(async () => ({ queryPurse }), 10);
    const first = probe(signal());
    await vi.advanceTimersByTimeAsync(10);
    await expect(first).resolves.toBe('timeout');
    expect(requestSignal?.aborted).toBe(true);
    await expect(probe(signal())).resolves.toBe('busy');
    expect(queryPurse).toHaveBeenCalledOnce();
    settle();
    await vi.runAllTimersAsync();
    const controller = new AbortController();
    const next = probe(controller.signal);
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();
    await expect(next).resolves.toBe('cancelled');
    expect(queryPurse).toHaveBeenCalledTimes(2);
    expect(requestSignal?.aborted).toBe(true);
    settle();
  });

  it('does not start a lookup after closing or timing out during SDK loading', async () => {
    vi.useFakeTimers();
    const queryPurse = vi.fn(() => response(unknownPurse));
    let complete!: (value: { queryPurse: typeof queryPurse }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ queryPurse: typeof queryPurse }>(resolve => {
          complete = resolve;
        })
    );
    const probe = createCoinPaymentProbe(load, 10);
    const closed = new AbortController();
    closed.abort();
    await expect(probe(closed.signal)).resolves.toBe('cancelled');
    expect(load).not.toHaveBeenCalled();
    const first = probe(signal());
    await vi.advanceTimersByTimeAsync(10);
    await expect(first).resolves.toBe('timeout');
    complete({ queryPurse });
    await vi.runAllTimersAsync();
    expect(queryPurse).not.toHaveBeenCalled();
  });
});
