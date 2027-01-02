import { afterEach, describe, expect, it, vi } from 'vitest';
import { submitAndWatch, TxTimeoutError } from '@parity/product-sdk-tx';
import { createProductPaymentApproval, type ProductPaymentSigner } from './productPaymentApproval';
import { createProductCdmRuntimeWriter } from './productCdmRuntimeAdapter';
import { submissionUncertain } from '../artist-studio/publicationRecovery';
import { startPublicationTiming } from '../artist-studio/publicationTiming';
import { RuntimeRegistrationStopped } from './runtimePorts';
import type { ProductCdmContractMethod } from './productCdmRuntimeAdapter';
import { createSupportPaymentFlow, SupportNotSubmittedError } from '../payments/supportPayment';
import { DOTIFY_PRODUCT_DEVNET_NATIVE_RUNTIME_ASSET } from '../payments/paymentModel';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function signerFor(promise: Promise<string>) {
  return Object.assign(
    vi.fn(() => promise),
    { publicKey: new Uint8Array(32), signBytes: vi.fn() }
  ) as unknown as ProductPaymentSigner;
}
function sign(signer: ProductPaymentSigner, mocked = false) {
  return signer({} as never, {} as never, {} as never, mocked);
}

afterEach(() => vi.useRealTimers());

describe('Product payment approval lifetime', () => {
  it('fences a late Host signature before allowing an unsigned timeout to retry', async () => {
    const host = deferred<string>();
    const signer = signerFor(host.promise);
    const scope = createProductPaymentApproval(signer);
    const pending = sign(scope.signer);
    expect(scope.unsignedTimeout(new TxTimeoutError(100))).toBe(false);
    scope.close();
    expect(scope.unsignedTimeout(new TxTimeoutError(100))).toBe(true);
    const rejected = expect(pending).rejects.toThrow('confirmation request has ended');
    host.resolve('0xsigned');
    await rejected;
    await expect(sign(scope.signer)).rejects.toThrow('confirmation request has ended');
    expect(signer).toHaveBeenCalledTimes(1);
  });

  it('never calls a returned signature or observed submission retryable', async () => {
    const scope = createProductPaymentApproval(signerFor(Promise.resolve('0xsigned')));
    await sign(scope.signer);
    scope.close();
    expect(scope.unsignedTimeout(new TxTimeoutError(100))).toBe(false);
  });

  it.each(['signing', 'broadcasting', 'in-block', 'finalized'] as const)('retains uncertainty after SDK %s evidence', async status => {
    const scope = createProductPaymentApproval(signerFor(new Promise(() => {})));
    void sign(scope.signer);
    scope.observe(status);
    scope.close();
    expect(scope.unsignedTimeout(new TxTimeoutError(100))).toBe(false);
  });

  it('does not mistake mock signing, generic errors or an unrelated Host timeout for approval expiry', async () => {
    const scope = createProductPaymentApproval(signerFor(Promise.resolve('0xmock')));
    await sign(scope.signer, true);
    scope.close();
    expect(scope.unsignedTimeout(new TxTimeoutError(100))).toBe(false);
    const active = createProductPaymentApproval(signerFor(new Promise(() => {})));
    void sign(active.signer);
    active.close();
    expect(active.unsignedTimeout(new Error('timeout'))).toBe(false);
    expect(active.unsignedTimeout({ name: 'HostTimeoutError', call: 'getStorage' })).toBe(false);
    expect(active.unsignedTimeout({ cause: { name: 'HostTimeoutError', call: 'createTransaction' } })).toBe(true);
  });

  it('uses the real pinned SDK timeout, releases only its unsigned reservation, and blocks a late broadcast', async () => {
    vi.useFakeTimers();
    const host = deferred<string>();
    const broadcast = vi.fn();
    const unsubscribe = vi.fn();
    const signer = signerFor(host.promise);
    let oldSigning: Promise<void> | undefined;
    const method = {
      tx: vi.fn(async (...args: unknown[]) => {
        const options = args[1] as { signer: ProductPaymentSigner; onStatus: NonNullable<import('@parity/product-sdk-tx').SubmitOptions['onStatus']> };
        return submitAndWatch(
          {
            createSubmitAndWatch(scopedSigner: ProductPaymentSigner) {
              return {
                subscribe(observer: { error: (e: unknown) => void }) {
                  // Intentionally ignore unsubscribe here: even a badly behaved late
                  // continuation must not receive a signed transaction from the guard.
                  oldSigning = sign(scopedSigner).then(
                    () => {
                      broadcast();
                    },
                    error => {
                      observer.error(error);
                    }
                  );
                  return { unsubscribe };
                }
              };
            }
          } as never,
          options.signer,
          { timeoutMs: 100, onStatus: options.onStatus }
        );
      })
    };
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      getPaymentSigner: () => signer,
      contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicRoyPayAccess: method }) }
    });
    const items = new Map<string, string>();
    const flow = createSupportPaymentFlow(() => ({
      getItem: key => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, value);
      },
      removeItem: key => {
        items.delete(key);
      }
    }));
    const input = {
      network: 'product-cdm:devnet',
      listenerAddress: `0x${'11'.repeat(20)}` as const,
      intent: {
        kind: 'track-access' as const,
        rail: 'runtime-native' as const,
        asset: DOTIFY_PRODUCT_DEVNET_NATIVE_RUNTIME_ASSET,
        runtimeAddress: `0x${'22'.repeat(20)}` as const,
        contentHash: `0x${'33'.repeat(32)}` as const,
        amountPlanck: 1_000_000_000_000_000_000n
      },
      reader: { hasPaid: async () => false, canAccess: async () => false } as never,
      writer,
      currentAccount: () => true,
      verifyTerms: async () => true,
      onProgress: vi.fn(),
      verificationOptions: { attempts: 1, delayMs: 0 }
    };
    const result = flow.run(input);
    await vi.advanceTimersByTimeAsync(110);
    await expect(result).resolves.toMatchObject({ status: 'failed', failureKind: 'approval-expired', message: expect.stringContaining('No payment was sent') });
    expect(items.size).toBe(0);
    expect(unsubscribe).toHaveBeenCalled();
    host.resolve('0xlate');
    await oldSigning;
    expect(items.size).toBe(0);
    expect(broadcast).not.toHaveBeenCalled();
    // No automatic second request was made. The next request is a user action.
    expect(method.tx).toHaveBeenCalledTimes(1);
    expect(signer).toHaveBeenCalledTimes(1);
    expect(new SupportNotSubmittedError(new Error(), 'approval-expired').failureKind).toBe('approval-expired');
  });
});

describe('the publishing artist owns the Product signing visit', () => {
  const runtime = `0x${'11'.repeat(20)}` as const;
  const hash = `0x${'aa'.repeat(32)}` as const;
  const details = {
    contentHash: hash,
    title: 'Track',
    artistName: 'Artist',
    description: 'Note',
    imageRef: 'cover',
    audioRef: 'dotify:enc:v3:key-v2:bulletin-pack-v1://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw',
    metadataRef: 'metadata',
    artistContractRef: 'artist',
    accessMode: 2,
    pricePlanck: 0n,
    requiredPersonhood: 0,
    royaltyRecipients: [runtime],
    royaltyShares: [10000]
  };
  type Options = { signer: ProductPaymentSigner; waitFor: 'finalized'; onStatus: NonNullable<import('@parity/product-sdk-tx').SubmitOptions['onStatus']> };
  const writerFor = (signer: ProductPaymentSigner, tx: ProductCdmContractMethod['tx']) =>
    createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      getPaymentSigner: () => signer,
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({
          musicRegNativeDecimals: { query: async () => ({ success: true as const, value: 10 }) },
          musicRegRegister: { tx }
        })
      }
    });

  function publicationClock() {
    let now = 0;
    const timing = startPublicationTiming(true, () => now);
    timing.mark('prepared');
    timing.mark('audio');
    timing.assets(details.audioRef, false, true);
    timing.mark('details');
    timing.mark('approval');
    return {
      timing,
      broadcast: vi.fn(() => timing.mark('submitted')),
      advance(ms: number) {
        now += ms;
      }
    };
  }

  it('splits approval, confirmation and catalog time at the first Product broadcast and finalized result', async () => {
    const signer = signerFor(Promise.resolve('0xsigned'));
    const { timing, broadcast, advance } = publicationClock();
    const recorded = deferred<void>();
    const finality = deferred<void>();
    const writer = writerFor(signer, async (...args: unknown[]) => {
      const options = args[3] as Options;
      expect(options.waitFor).toBe('finalized');
      await sign(options.signer);
      advance(20);
      options.onStatus('signing');
      expect(broadcast).not.toHaveBeenCalled();
      advance(30);
      options.onStatus('broadcasting');
      advance(100);
      options.onStatus('broadcasting');
      recorded.resolve();
      await finality.promise;
      options.onStatus('in-block');
      advance(900);
      options.onStatus('finalized');
      return { ok: true, value: { ok: true, txHash: hash } };
    });
    let finished = false;
    const pending = writer.registerTrack(runtime, details, undefined, broadcast).then(result => {
      finished = true;
      return result;
    });
    await Promise.race([recorded.promise, pending]);
    expect(finished).toBe(false);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith();
    finality.resolve();
    await expect(pending).resolves.toBe(hash);
    await writer.waitForTransaction(hash, 'publication');
    timing.mark('confirmed');
    timing.checkingCatalog();
    advance(140);
    const report = timing.visible()?.details.find(fact => fact.copyValue);
    expect(JSON.parse(report!.copyValue!).ms).toMatchObject({ approval: 50, confirmation: 1000, catalog: 140, total: 1190 });
    expect(broadcast).toHaveBeenCalledOnce();
    expect(signer).toHaveBeenCalledOnce();
  });

  it.each([null, 'in-block', 'finalized'] as const)('omits timings when the broadcast is missing or follows %s', async status => {
    const { timing, broadcast } = publicationClock();
    let notify!: Options['onStatus'];
    const writer = writerFor(signerFor(Promise.resolve('0xsigned')), async (...args: unknown[]) => {
      const options = args[3] as Options;
      notify = options.onStatus;
      await sign(options.signer);
      if (status) {
        notify(status);
        notify('broadcasting');
      }
      return { ok: true, value: { ok: true, txHash: hash } };
    });
    await expect(writer.registerTrack(runtime, details, undefined, broadcast)).resolves.toBe(hash);
    notify('broadcasting');
    timing.mark('confirmed');
    timing.checkingCatalog();
    expect(timing.visible()).toBeNull();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('keeps waiting for a receipt if the publication observer throws', async () => {
    const observer = vi.fn(() => {
      throw new Error('Observation unavailable');
    });
    const writer = writerFor(signerFor(Promise.resolve('0xsigned')), async (...args: unknown[]) => {
      const options = args[3] as Options;
      await sign(options.signer);
      options.onStatus('broadcasting');
      return { ok: true, value: { ok: true, txHash: hash } };
    });
    await expect(writer.registerTrack(runtime, details, undefined, observer)).resolves.toBe(hash);
    expect(observer).toHaveBeenCalledOnce();
  });

  it.each(['dry run', 'wallet prompt'])('stops a switched visit during the %s before it can broadcast', async phase => {
    const processing = deferred<void>();
    const gate = deferred<string>();
    const signer = signerFor(gate.promise);
    let active = true;
    const broadcast = vi.fn();
    const writer = writerFor(signer, async (...args: unknown[]) => {
      const options = args[3] as Options;
      processing.resolve();
      if (phase === 'dry run') await gate.promise;
      await sign(options.signer);
      broadcast();
      return { ok: true, value: { ok: true, txHash: hash } };
    });
    const pending = writer.registerTrack(runtime, details, () => {
      if (!active) throw new Error('left');
    });
    await processing.promise;
    active = false;
    gate.resolve('0xsigned');
    await expect(pending).rejects.toBeInstanceOf(RuntimeRegistrationStopped);
    expect(signer).toHaveBeenCalledTimes(phase === 'dry run' ? 0 : 1);
    expect(broadcast).not.toHaveBeenCalled();
  });

  it.each(['declined', 'timeout'])('releases the current draft only after an unsigned Host request is fenced (%s)', async state => {
    vi.useFakeTimers();
    const host = deferred<string>();
    const broadcast = vi.fn();
    const signer = signerFor(host.promise);
    let late!: Promise<void>;
    let unsignedError: unknown;
    const writer = writerFor(signer, async (...args: unknown[]) => {
      const options = args[3] as Options;
      const result = await submitAndWatch(
        {
          createSubmitAndWatch(scoped: ProductPaymentSigner) {
            return {
              subscribe(observer: { error: (e: unknown) => void }) {
                late = sign(scoped).then(
                  () => {
                    broadcast();
                  },
                  error => {
                    observer.error(error);
                  }
                );
                if (state === 'declined') host.reject(new Error('User rejected the request'));
                return { unsubscribe() {} };
              }
            };
          }
        } as never,
        options.signer,
        { waitFor: options.waitFor, onStatus: options.onStatus, timeoutMs: 100 }
      );
      if (!result.ok) unsignedError = result.error;
      return result;
    });
    let sent = false;
    const pending = writer
      .registerTrack(runtime, details, () => {
        sent = true;
      })
      .catch(e => e);
    await vi.advanceTimersByTimeAsync(150);
    const outcome = await pending;
    expect(unsignedError).toMatchObject({ name: state === 'timeout' ? 'TxTimeoutError' : 'TxSigningRejectedError' });
    expect(outcome).toBeInstanceOf(RuntimeRegistrationStopped);
    expect(submissionUncertain(outcome, sent, false)).toBe(false);
    host.resolve('0xlate');
    await late;
    expect(signer).toHaveBeenCalledOnce();
    expect(broadcast).not.toHaveBeenCalled();
  });

  it('can retry a failed preflight before the Host signer was called', async () => {
    const signer = signerFor(Promise.resolve('0xsigned'));
    let scoped!: ProductPaymentSigner;
    let sent = false;
    const tx = vi.fn(async (...args: unknown[]) => {
      scoped = (args[3] as Options).signer;
      throw new Error('RPC disconnected during dry run');
    });
    const writer = writerFor(signer, tx);
    const outcome = await writer
      .registerTrack(runtime, details, () => {
        sent = true;
      })
      .catch(e => e);
    expect(outcome).toBeInstanceOf(RuntimeRegistrationStopped);
    expect(submissionUncertain(outcome, sent, false)).toBe(false);
    await expect(sign(scoped)).rejects.toThrow('confirmation request has ended');
    expect(tx).toHaveBeenCalledOnce();
    expect(signer).not.toHaveBeenCalled();
  });

  it('retains a signed submission when the transport fails before a status arrives', async () => {
    const signer = signerFor(Promise.resolve('0xsigned'));
    let sent = false;
    const writer = writerFor(signer, async (...args: unknown[]) => {
      await sign((args[3] as Options).signer);
      throw new Error('connection lost');
    });
    const outcome = await writer
      .registerTrack(runtime, details, () => {
        sent = true;
      })
      .catch(e => e);
    expect(submissionUncertain(outcome, sent, false)).toBe(true);
    expect(signer).toHaveBeenCalledOnce();
  });

  it('does not turn a cancelled SDK watcher into permission to sign again', async () => {
    const signer = signerFor(Promise.resolve('0xsigned'));
    const broadcast = vi.fn();
    const unsubscribe = vi.fn();
    let seen: unknown;
    const tx = vi.fn(async (...args: unknown[]) => {
      const options = args[3] as Options;
      expect(options.waitFor).toBe('finalized');
      const result = await submitAndWatch(
        {
          createSubmitAndWatch() {
            return {
              subscribe(observer: { next: (x: unknown) => void; error: (e: unknown) => void }) {
                queueMicrotask(() => {
                  observer.next({ type: 'broadcasted', txHash: hash });
                  observer.error(new Error('Subscription cancelled'));
                });
                return { unsubscribe };
              }
            };
          }
        } as never,
        options.signer,
        { waitFor: options.waitFor, onStatus: options.onStatus, timeoutMs: 1000 }
      );
      if (!result.ok) seen = result.error;
      return result;
    });
    const writer = writerFor(signer, tx);
    let sent = false;
    const result = await writer
      .registerTrack(
        runtime,
        details,
        () => {
          sent = true;
        },
        broadcast
      )
      .catch(e => e);
    expect(seen).toMatchObject({ name: 'TxSigningRejectedError' });
    expect(submissionUncertain(result, sent, false)).toBe(true);
    expect(broadcast).toHaveBeenCalledExactlyOnceWith();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(tx).toHaveBeenCalledOnce();
  });
});
