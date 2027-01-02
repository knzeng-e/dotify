import { ContractDryRunFailedError } from '@parity/product-sdk/contracts';
import { describe, expect, it, vi } from 'vitest';
import { resolveDonationArtist } from '../donations/donationModel';
import { DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET, createNativeRuntimeAccessPaymentIntent } from '../payments/paymentModel';
import {
  ArtistRuntimeStorageFundsError,
  ProductCdmRuntimeError,
  ProductCdmRuntimeUnsupportedOperationError,
  createProductCdmRuntimeContractResolver,
  createProductCdmRuntimeReader,
  createProductCdmRuntimeWriter,
  evmValueToNativeUnits,
  productCdmPaymentWasNotSubmitted,
  type ProductCdmContractHandle
} from './productCdmRuntimeAdapter';
import type { CatalogTrack, OnchainTrackRecord } from '../../shared/types';

const directory = '0x1000000000000000000000000000000000000000' as const;
const factory = '0x2000000000000000000000000000000000000000' as const;
const runtime = '0x3000000000000000000000000000000000000000' as const;
const artist = '0x4000000000000000000000000000000000000000' as const;
const listener = '0x5000000000000000000000000000000000000000' as const;
const splitRecipient = '0x6000000000000000000000000000000000000000' as const;
const hash = `0x${'ab'.repeat(32)}` as const;
const txHash = `0x${'cd'.repeat(32)}` as const;

function baseTrackRecord(patch: Partial<OnchainTrackRecord> = {}): OnchainTrackRecord {
  return {
    artist,

    title: 'Product runtime song',
    artistName: 'Product runtime artist',
    description: 'CDM-backed description',
    imageRef: 'ipfs://cover',
    audioRef: 'dotify.audio.v2:audio',
    metadataRef: 'ipfs://metadata',
    artistContractRef: 'dotify:self-certified',
    royaltyBps: 9000,
    accessMode: 1,
    pricePlanck: 1_000_000_000_000_000_000n,
    requiredPersonhood: 0,
    registeredAtBlock: 12n,
    active: true,
    ...patch
  };
}

function queryMethod(value: unknown) {
  return {
    query: vi.fn(async () => ({ success: true as const, value }))
  };
}

function txMethod() {
  return {
    tx: vi.fn(async () => ({
      ok: true as const,
      value: {
        txHash,
        ok: true
      }
    }))
  };
}

describe('createProductCdmRuntimeContractResolver', () => {
  it('resolves static CDM packages and requires an explicit runtime instance factory', async () => {
    const directoryContract = {};
    const factoryContract = {};
    const manager = {
      getContract: vi.fn((packageName: string) => {
        if (packageName === '@dotify/directory') return directoryContract;
        if (packageName === '@dotify/factory') return factoryContract;
        throw new Error(`unexpected package ${packageName}`);
      }),
      getAddress: vi.fn((packageName: string) => {
        if (packageName === '@dotify/directory') return directory;
        if (packageName === '@dotify/factory') return factory;
        return runtime;
      })
    };
    const resolver = createProductCdmRuntimeContractResolver({
      manager,
      packages: {
        directory: '@dotify/directory',
        factory: '@dotify/factory',
        runtime: '@dotify/runtime'
      }
    });

    expect(await resolver.hasContract?.(directory)).toBe(true);
    expect(await resolver.hasContract?.(runtime)).toBe(false);
    expect(resolver.getDirectoryContract(directory)).toBe(directoryContract);
    expect(resolver.getFactoryContract(factory)).toBe(factoryContract);
    expect(() => resolver.getRuntimeContract(runtime)).toThrow(ProductCdmRuntimeUnsupportedOperationError);
  });

  it('fails closed when a configured package address does not match the requested address', () => {
    const resolver = createProductCdmRuntimeContractResolver({
      manager: {
        getContract: vi.fn(() => ({})),
        getAddress: vi.fn(() => factory)
      },
      packages: {
        directory: '@dotify/directory',
        factory: '@dotify/factory',
        runtime: '@dotify/runtime'
      }
    });

    expect(() => resolver.getDirectoryContract(directory)).toThrow(ProductCdmRuntimeError);
  });
});

describe('createProductCdmRuntimeReader', () => {
  it.each([undefined, 100n])('reads the complete Product directory with page size %s', async directoryPageSize => {
    const entries = Array.from({ length: 207 }, (_, i) => ({
      artist: `0x${(1000 + i).toString(16).padStart(40, '0')}` as const,
      runtime: `0x${(2000 + i).toString(16).padStart(40, '0')}` as const
    }));
    const pages: bigint[][] = [];
    const artistsPage = {
      query: vi.fn(async (...args: unknown[]) => {
        const [offset, limit] = args as [bigint, bigint];
        expect(limit > 0n && limit <= 100n).toBe(true);
        pages.push([offset, limit]);
        const page = entries.slice(Number(offset), Number(offset + limit));
        return { success: true as const, value: [page.map(entry => entry.artist), page.map(entry => entry.runtime)] };
      })
    };
    const reader = createProductCdmRuntimeReader({
      directoryPageSize,
      contracts: {
        getDirectoryContract: () => ({ artistsPage }),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({})
      }
    });
    await expect(reader.listArtistRuntimes(directory, 207n)).resolves.toEqual(entries);
    expect(pages).toEqual(
      directoryPageSize === 100n
        ? [
            [0n, 100n],
            [100n, 100n],
            [200n, 7n]
          ]
        : [
            [0n, 50n],
            [50n, 50n],
            [100n, 50n],
            [150n, 50n],
            [200n, 7n]
          ]
    );
  });

  it.each([0n, -1n, 101n, (1n << 256n) - 1n])('rejects unsupported directory page size %s before querying', directoryPageSize => {
    const getDirectoryContract = vi.fn(() => ({}));
    expect(() =>
      createProductCdmRuntimeReader({
        directoryPageSize,
        contracts: {
          getDirectoryContract,
          getFactoryContract: () => ({}),
          getRuntimeContract: () => ({})
        }
      })
    ).toThrow('Directory page size must be between 1 and 100.');
    expect(getDirectoryContract).not.toHaveBeenCalled();
  });

  it('paginates directory runtimes and filters zero-address entries', async () => {
    const artistsPage = {
      query: vi.fn(async (offset: unknown) => {
        if (offset === 0n) {
          return { success: true as const, value: [[artist], [runtime]] };
        }
        return { success: true as const, value: [[listener], ['0x0000000000000000000000000000000000000000']] };
      })
    };
    const reader = createProductCdmRuntimeReader({
      directoryPageSize: 50n,
      contracts: {
        getDirectoryContract: () => ({ artistsPage }),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({})
      }
    });

    await expect(reader.listArtistRuntimes(directory, 51n)).resolves.toEqual([{ artist, runtime }]);
    expect(artistsPage.query).toHaveBeenCalledTimes(2);
  });

  it('reads named Product directory responses', async () => {
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({ artistsPage: queryMethod({ artists: [artist], runtimes: [runtime] }) }),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({})
      }
    });

    await expect(reader.listArtistRuntimes(directory, 1n)).resolves.toEqual([{ artist, runtime }]);
  });

  it('returns runtime track snapshots with royalty splits and skips unreadable splits', async () => {
    const record = baseTrackRecord();
    const musicRoySplitAt = {
      query: vi.fn(async (_contentHash: unknown, splitIndex: unknown) => {
        if (splitIndex === 1n) {
          return { success: false as const, value: 'missing split' };
        }
        return { success: true as const, value: [splitRecipient, 2500n] };
      })
    };
    const runtimeContract: ProductCdmContractHandle = {
      musicRegTrackCount: queryMethod(1n),
      musicRegTrackHashesPage: queryMethod([hash]),
      musicRegGetTrack: queryMethod(record),
      musicRoySplitCount: queryMethod(2n),
      musicRoySplitAt
    };
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => runtimeContract
      }
    });

    await expect(reader.readTrack(runtime, hash)).resolves.toEqual(record);
    await expect(reader.listRuntimeTracks(runtime)).resolves.toEqual([
      {
        hash,
        record,
        royaltySplits: [{ recipient: splitRecipient, bps: 2500 }]
      }
    ]);
  });

  it('rejects an incomplete Product hash page before reading track data', async () => {
    const page = queryMethod([hash]);
    const record = queryMethod(baseTrackRecord());
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({ musicRegTrackCount: queryMethod(2n), musicRegTrackHashesPage: page, musicRegGetTrack: record })
      }
    });
    await expect(reader.listRuntimeTracks(runtime)).rejects.toThrow('incomplete page');
    expect(page.query).toHaveBeenCalledWith(0n, 2n);
    expect(record.query).not.toHaveBeenCalled();
  });

  it('verifies a gift recipient from named Product runtime responses', async () => {
    const record = baseTrackRecord();
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({
          musicRegTrackCount: queryMethod(1n),
          musicRegTrackHashesPage: queryMethod([hash]),
          musicRegGetTrack: queryMethod({ track: record }),
          musicRoySplitCount: queryMethod(1n),
          musicRoySplitAt: queryMethod({ recipient: splitRecipient, bps: 2500 })
        })
      }
    });

    await expect(reader.listRuntimeTracks(runtime)).resolves.toEqual([{ hash, record, royaltySplits: [{ recipient: splitRecipient, bps: 2500 }] }]);
    await expect(resolveDonationArtist({ id: `${runtime}:${hash}`, hash } as CatalogTrack, reader)).resolves.toEqual({
      name: record.artistName,
      recipient: artist,
      releaseTitle: record.title
    });
  });

  it('normalizes zero-address runtime lookups and rejects failed queries', async () => {
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({
          runtimeOf: queryMethod('0x0000000000000000000000000000000000000000'),
          artistCount: {
            query: vi.fn(async () => ({ success: false as const, value: 'registry unavailable' }))
          }
        }),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({})
      }
    });

    await expect(reader.resolveArtistRuntime(directory, artist)).resolves.toBeNull();
    await expect(reader.getArtistCount(directory)).rejects.toThrow(ProductCdmRuntimeError);
  });

  it('marks royalty payment history unsupported until Product events are indexed', async () => {
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({})
      }
    });

    await expect(reader.listRoyaltyPaymentLogs(runtime)).rejects.toThrow(ProductCdmRuntimeUnsupportedOperationError);
  });

  it('reads the Product runtime claimable royalty balance', async () => {
    const musicRoyClaimable = queryMethod(25n);
    const reader = createProductCdmRuntimeReader({
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({ musicRoyClaimable })
      }
    });

    await expect(reader.getRoyaltyClaimable(runtime, splitRecipient)).resolves.toBe(25n);
    expect(musicRoyClaimable.query).toHaveBeenCalledWith(splitRecipient);
  });
});

describe('createProductCdmRuntimeWriter', () => {
  it('reports SDK lifecycle separately from access and converts the spendable balance to contract units', async () => {
    const onStatus = vi.fn();
    const musicRoyPayAccess = {
      tx: vi.fn(async (...args: unknown[]) => {
        const options = args[1] as { onStatus: (status: string) => void };
        for (const status of ['signing', 'broadcasting', 'in-block', 'finalized']) options.onStatus(status);
        return { ok: true as const, value: { ok: true, txHash } };
      })
    };
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      readAvailableBalance: async () => 12_000_000_000n,
      contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicRoyPayAccess }) }
    });
    const intent = createNativeRuntimeAccessPaymentIntent({
      runtimeAddress: runtime,
      contentHash: hash,
      amountPlanck: 1_000_000_000_000_000_000n,
      asset: DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
    });
    await expect(writer.inspectPayment!(intent)).resolves.toEqual({ availableBalance: 1_200_000_000_000_000_000n });
    await expect(writer.payForAccess(intent, onStatus)).resolves.toBe(txHash);
    expect(onStatus.mock.calls.map(call => call[0])).toEqual(['signing', 'broadcasting', 'in-block', 'finalized']);
    expect(() => writer.payForAccess({ ...intent, rail: 'product-cash' } as never)).toThrow(/CASH settlement is not executable/);
    expect(musicRoyPayAccess.tx).toHaveBeenCalledTimes(1);
  });

  it('rechecks the Room after Product setup and before any progress or signature', async () => {
    const tx = vi.fn(async () => ({ ok: true as const, value: { ok: true, txHash } }));
    const onStatus = vi.fn();
    const beforeSubmit = vi.fn(async () => {
      throw new Error('Review this Room again.');
    });
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicGiftContribute: { tx } }) }
    });
    await expect(
      writer.contributionCall!(runtime, 'musicGiftContribute', [hash], 1_000_000_000_000_000_000n, undefined, onStatus, beforeSubmit)
    ).rejects.toThrow('Review this Room again.');
    expect(beforeSubmit).toHaveBeenCalledOnce();
    expect(tx).not.toHaveBeenCalled();
    expect(onStatus).not.toHaveBeenCalled();
  });

  it('retains the finalized native contribution block for receipt recovery', async () => {
    const block = { hash: txHash, number: 123, index: 2 };
    const musicGiftContribute = {
      tx: vi.fn(async (...args: unknown[]) => {
        const options = args[1] as { onStatus: (status: string) => void };
        for (const status of ['signing', 'broadcasting', 'in-block', 'finalized']) options.onStatus(status);
        return { ok: true as const, value: { ok: true, txHash, block } };
      })
    };
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicGiftContribute }) }
    });
    const onFinalized = vi.fn();
    const onStatus = vi.fn();
    await expect(writer.contributionCall!(runtime, 'musicGiftContribute', [hash], 1_000_000_000_000_000_000n, onFinalized, onStatus)).resolves.toBe(txHash);
    expect(onFinalized).toHaveBeenCalledExactlyOnceWith({ hash: txHash, number: 123, index: 2 });
    expect(onStatus.mock.calls).toEqual([['signing'], ['broadcasting'], ['in-block'], ['finalized']]);
    expect(musicGiftContribute.tx).toHaveBeenCalledWith(hash, { value: 10_000_000_000n, waitFor: 'finalized', onStatus });
  });
  it('routes runtime writes through Product CDM contract tx methods', async () => {
    const createRuntime = txMethod();
    const installRuntimeStep = txMethod();
    const musicRegRegister = txMethod();
    const musicRoyPayAccess = txMethod();
    const musicRoyClaim = txMethod();
    const musicGiftContribute = txMethod();
    const musicRegSetAccessMode = txMethod();
    const musicRegDeactivate = txMethod();
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({ createRuntime, installRuntimeStep }),
        getRuntimeContract: () => ({
          musicRegNativeDecimals: queryMethod(10),
          musicRegRegister,
          musicRoyPayAccess,
          musicRoyClaim,
          musicGiftContribute,
          musicRegSetAccessMode,
          musicRegDeactivate
        })
      }
    });

    await expect(writer.createRuntime(factory)).resolves.toBe(txHash);
    await expect(writer.installRuntimeStep(factory)).resolves.toBe(txHash);
    await expect(
      writer.registerTrack(runtime, {
        contentHash: hash,
        title: 'Product song',
        artistName: 'Product artist',
        description: 'Published through CDM',
        imageRef: 'ipfs://cover',
        audioRef: 'dotify.audio.v2:audio',
        metadataRef: 'ipfs://metadata',
        artistContractRef: 'dotify:self-certified',
        accessMode: 1,
        pricePlanck: 100_000_000n,
        requiredPersonhood: 0,
        royaltyRecipients: [artist],
        royaltyShares: [10_000]
      })
    ).resolves.toBe(txHash);
    await expect(
      writer.payForAccess(
        createNativeRuntimeAccessPaymentIntent({
          runtimeAddress: runtime,
          contentHash: hash,
          amountPlanck: 3_000_000_000_000_000_000n,
          asset: DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
        })
      )
    ).resolves.toBe(txHash);
    await expect(writer.claimRoyalty(runtime, splitRecipient)).resolves.toBe(txHash);
    await expect(writer.contributionCall!(runtime, 'musicGiftContribute', [hash], 4_200_000_000_000_000_000n)).resolves.toBe(txHash);
    await expect(
      writer.setAccessMode(runtime, {
        contentHash: hash,
        accessMode: 2,
        pricePlanck: 0n,
        requiredPersonhood: 1
      })
    ).resolves.toBe(txHash);
    await expect(writer.setReleaseActive(runtime, hash, false)).resolves.toBe(txHash);
    await expect(writer.waitForTransaction(txHash)).resolves.toBeUndefined();

    expect(createRuntime.tx).toHaveBeenCalledWith({ waitFor: 'finalized' });
    expect(installRuntimeStep.tx).toHaveBeenCalledWith({ waitFor: 'finalized' });
    expect(musicRoyPayAccess.tx).toHaveBeenCalledWith(hash, { value: 30_000_000_000n, waitFor: 'finalized' });
    expect(musicRoyClaim.tx).toHaveBeenCalledWith(splitRecipient, { waitFor: 'finalized' });
    expect(musicGiftContribute.tx).toHaveBeenCalledWith(hash, { value: 42_000_000_000n, waitFor: 'finalized' });
    expect(writer.contributionConfirmationMode).toBe('finalized-event');
    expect(musicRegSetAccessMode.tx).toHaveBeenCalledWith(hash, 2, 0n, 1);
    expect(musicRegDeactivate.tx).toHaveBeenCalledWith(hash);
  });

  it('converts 18-decimal EVM value to the native Paseo balance without rounding', () => {
    expect(evmValueToNativeUnits(4_200_000_000_000_000_000n, 10)).toBe(42_000_000_000n);
    expect(evmValueToNativeUnits(4_200_000_000_000_000_000n, 18)).toBe(4_200_000_000_000_000_000n);
    expect(() => evmValueToNativeUnits(4_200_000_000_000_000_001n, 10)).toThrow(/cannot be represented exactly/);
    expect(() => evmValueToNativeUnits(1n, 19)).toThrow(/invalid native token precision/);
  });

  it('recognizes only documented Product pre-submission failures as safe to retry', () => {
    const dryRun = Object.assign(new Error('insufficient balance'), { name: 'ContractDryRunFailedError' });
    const wrapped = new ProductCdmRuntimeError('Product transaction failed', { cause: dryRun });

    expect(productCdmPaymentWasNotSubmitted(wrapped)).toBe(true);
    expect(productCdmPaymentWasNotSubmitted(Object.assign(new Error('status unknown'), { name: 'TxTimeoutError' }))).toBe(false);
  });

  it.each(['createRuntime', 'installRuntimeStep'] as const)('reports an unfunded deposit only from the %s dry-run', async method => {
    const dispatch = { type: 'Module', value: { type: 'Revive', value: { type: 'StorageDepositNotEnoughFunds' } } };
    const cause = new ContractDryRunFailedError(method, dispatch);
    const tx = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: cause })
      .mockResolvedValueOnce({ ok: true, value: { ok: false, txHash, dispatchError: dispatch } })
      .mockResolvedValueOnce({ ok: false, error: new ContractDryRunFailedError(method, 'Revive.StorageDepositLimitExhausted') });
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({ [method]: { tx } }),
        getRuntimeContract: () => ({})
      }
    });

    await expect(writer[method](factory)).rejects.toMatchObject({ name: ArtistRuntimeStorageFundsError.name, cause });
    await expect(writer[method](factory)).rejects.not.toBeInstanceOf(ArtistRuntimeStorageFundsError);
    await expect(writer[method](factory)).rejects.not.toBeInstanceOf(ArtistRuntimeStorageFundsError);
  });

  it('throws when Product tx submission returns an error or invalid hash', async () => {
    const failedTx = {
      tx: vi.fn(async () => ({ ok: false as const, error: 'no signer' }))
    };
    const badHashTx = {
      tx: vi.fn(async () => ({
        ok: true as const,
        value: {
          txHash: '0x123',
          ok: true
        }
      }))
    };

    const failedWriter = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({ createRuntime: failedTx }),
        getRuntimeContract: () => ({})
      }
    });
    const badHashWriter = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({ createRuntime: badHashTx }),
        getRuntimeContract: () => ({})
      }
    });

    await expect(failedWriter.createRuntime(factory)).rejects.toThrow(ProductCdmRuntimeError);
    await expect(badHashWriter.createRuntime(factory)).rejects.toThrow(ProductCdmRuntimeError);
  });
});

it('does not publish a claim receipt before finalized tx resolution and preserves the verified block', async () => {
  let finish!: (value: { ok: true; value: { ok: true; txHash: string; block: { number: number; index: number; hash: string } } }) => void;
  const tx = vi.fn(
    () =>
      new Promise<{ ok: true; value: { ok: true; txHash: string; block: { number: number; index: number; hash: string } } }>(resolve => {
        finish = resolve;
      })
  );
  const onRoyaltyFinalized = vi.fn();
  const writer = createProductCdmRuntimeWriter({
    nativeTokenDecimals: 10,
    onRoyaltyFinalized,
    contracts: { getDirectoryContract: () => ({}), getFactoryContract: () => ({}), getRuntimeContract: () => ({ musicRoyClaim: { tx } }) }
  });
  const claim = writer.claimRoyalty(runtime, splitRecipient);
  expect(onRoyaltyFinalized).not.toHaveBeenCalled();
  expect(tx).toHaveBeenCalledWith(splitRecipient, { waitFor: 'finalized' });
  finish({ ok: true, value: { ok: true, txHash, block: { number: 123, index: 2, hash } } });
  await expect(claim).resolves.toBe(txHash);
  expect(onRoyaltyFinalized).toHaveBeenCalledExactlyOnceWith(runtime, txHash, { number: 123, index: 2, hash });
});

for (const kind of ['payment', 'claim'] as const) {
  it(`preserves a finalized ${kind} hash/block when its history callback rejects`, async () => {
    const block = { number: 123, index: 2, hash };
    const tx = vi.fn(async () => ({ ok: true as const, value: { ok: true, txHash, block } }));
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      onRoyaltyFinalized: vi.fn().mockRejectedValue(new Error('quota')),
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({ musicRoyClaim: { tx }, musicRoyPayAccess: { tx } })
      }
    });
    const result =
      kind === 'claim'
        ? writer.claimRoyalty(runtime, splitRecipient)
        : writer.payForAccess(
            createNativeRuntimeAccessPaymentIntent({
              runtimeAddress: runtime,
              contentHash: hash,
              amountPlanck: 100000000n,
              asset: DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
            })
          );
    await expect(result).resolves.toBe(txHash);
    expect(writer.getRoyaltyReceiptWarning?.(txHash)).toMatchObject({ block, message: expect.stringContaining('finalized') });
    expect(tx).toHaveBeenCalledOnce();
  });
  it(`does not submit a ${kind} when receipt preflight fails`, async () => {
    const tx = vi.fn();
    const writer = createProductCdmRuntimeWriter({
      nativeTokenDecimals: 10,
      beforeRoyaltySubmit: vi.fn().mockRejectedValue(new Error('queue full')),
      contracts: {
        getDirectoryContract: () => ({}),
        getFactoryContract: () => ({}),
        getRuntimeContract: () => ({ musicRoyClaim: { tx }, musicRoyPayAccess: { tx } })
      }
    });
    const result =
      kind === 'claim'
        ? writer.claimRoyalty(runtime, splitRecipient)
        : writer.payForAccess(
            createNativeRuntimeAccessPaymentIntent({
              runtimeAddress: runtime,
              contentHash: hash,
              amountPlanck: 100000000n,
              asset: DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
            })
          );
    await expect(result).rejects.toMatchObject({ name: 'SupportNotSubmittedError', message: 'queue full' });
    expect(tx).not.toHaveBeenCalled();
  });
}
