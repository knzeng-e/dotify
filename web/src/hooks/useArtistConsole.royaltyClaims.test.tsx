import { act, useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { TransactionFeedback } from '../shared/types';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { useArtistConsole, type UseArtistConsoleDeps } from './useArtistConsole';
import { createEmptyReleaseMetadata } from '../features/catalog/releaseMetadata';

const address = '0x0000000000000000000000000000000000000001' as const;
const runtime = '0x2222222222222222222222222222222222222222' as const;
const trackHash = `0x${'33'.repeat(32)}` as const;
const txHash = `0x${'44'.repeat(32)}` as const;
const other = '0x0000000000000000000000000000000000000002' as const;
const secondRuntime = '0x5555555555555555555555555555555555555555' as const;
const { claim, wait, readback, balance, writer } = vi.hoisted(() => ({
  claim: vi.fn(),
  wait: vi.fn(),
  readback: vi.fn(),
  balance: vi.fn(),
  writer: vi.fn()
}));
vi.mock('../features/runtime/runtimeReaderProvider', () => ({ createRuntimeReader: () => ({ getRoyaltyClaimable: balance }) }));
vi.mock('../features/runtime/viemRuntimeAdapter', () => ({
  createViemRuntimeReader: () => ({ getRoyaltyClaimable: readback, listRoyaltyPaymentLogs: async () => [] })
}));
vi.mock('../shared/config/contracts', async importOriginal => ({
  ...(await importOriginal<typeof import('../shared/config/contracts')>()),
  getPublicClient: () => ({ getChainId: async () => 420420417 })
}));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({
  createRuntimeWriter: () => {
    writer();
    return {
      claimRoyalty: claim,
      waitForTransaction: wait,
      getRoyaltyReceiptWarning: () => ({ message: 'Finalized; history not saved', block: { number: 123 } })
    };
  }
}));

beforeEach(() => {
  vi.resetAllMocks();
  claim.mockResolvedValue(txHash);
  wait.mockResolvedValue(undefined);
  balance.mockResolvedValue(100n);
  readback.mockResolvedValue(0n);
});

function royaltyDeps(): UseArtistConsoleDeps {
  return {
    activeEvmAddress: address,
    connectedWallet: { method: 'product-host', label: 'Artist', evmAddress: address },
    ethRpcUrl: 'https://eth-rpc-testnet.polkadot.io/',
    currentChainId: 420420417,
    factoryAddress: '0x824ea33000e5e2ca9ddad030befa7331b38c41ce',
    directoryAddress: '0x7f90d15b5ec5f3a668e4dc14def3fe1c876dde0c',
    draftAudio: null,
    draftBlocked: false,
    title: 'Guarded release',
    artistName: 'Guarded artist',
    description: '',
    releaseMetadata: createEmptyReleaseMetadata(),
    durationSeconds: null,
    accessMode: 'free',
    priceDot: '0',
    personhoodLevel: 'DIM1',
    royaltyBps: 10_000,
    additionalRoyaltySplits: [],
    coverFile: null,
    artistTracks: [
      {
        id: `${runtime}:${trackHash}`,
        source: 'artist',
        zone: 'Studio',
        audioRef: 'dotify:local:test',
        imageRef: '',
        priceDot: '1',
        description: '',
        bulletinRef: '',
        metadataRef: '',
        royaltyBps: 10000,
        durationLabel: '1:00',
        accessMode: 'classic',
        personhoodLevel: 'DIM1',
        encrypted: true,
        hash: trackHash,
        artistAddress: address,
        artist: 'Artist',
        title: 'Track',
        royaltySplits: [{ label: 'Artist', recipient: address, bps: 10000 }]
      }
    ],
    setTransactionFeedback: vi.fn(),
    refreshCatalogFromRegistry: vi.fn(async () => []),
    setAudioCID: vi.fn(),
    setCoverCID: vi.fn(),
    audioUploadRef: { current: null },
    coverUploadRef: { current: null }
  };
}

it('still reads the finalized claim balance and displays its hash/block when history persistence fails', async () => {
  const setTransactionFeedback = vi.fn<UseArtistConsoleDeps['setTransactionFeedback']>();
  const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
  const deps = { ...royaltyDeps(), setTransactionFeedback };
  function Harness() {
    captured.current = useArtistConsole(deps);
    return null;
  }
  renderToStaticMarkup(<Harness />);
  await captured.current!.claimRoyalties();
  expect(claim).toHaveBeenCalledExactlyOnceWith(runtime, address);
  expect(wait).toHaveBeenCalledWith(txHash);
  expect(readback).toHaveBeenCalledWith(runtime, address);
  expect(setTransactionFeedback.mock.calls[setTransactionFeedback.mock.calls.length - 1]?.[0]).toMatchObject({
    tone: 'success',
    title: 'Royalties claimed; history needs attention',
    txHash,
    technicalFacts: [{ label: 'Finalized receipt · block 123', value: txHash }]
  });
});

function deferred<T>() {
  let finish!: (value: T) => void;
  const pending = new Promise<T>(resolve => {
    finish = resolve;
  });
  return { pending, finish };
}

function otherAccount(): UseArtistConsoleDeps {
  return {
    ...royaltyDeps(),
    activeEvmAddress: other,
    connectedWallet: { method: 'product-host', label: 'Other', evmAddress: other },
    artistTracks: []
  };
}

type Mounted = {
  studio: ReturnType<typeof useArtistConsole>;
  feedback: TransactionFeedback | null;
  show: (value: TransactionFeedback) => void;
};

async function mountedClaims(test: (visit: (deps: UseArtistConsoleDeps) => Promise<void>, current: () => Mounted) => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, location: { search: '' } }));
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  let current!: Mounted;
  function Probe({ deps }: { deps: UseArtistConsoleDeps }) {
    const [feedback, show] = useState<TransactionFeedback | null>(null);
    const studio = useArtistConsole({ ...deps, transactionFeedback: feedback, setTransactionFeedback: show });
    useLayoutEffect(() => {
      current = { studio, feedback, show };
    }, [studio, feedback]);
    return null;
  }
  try {
    await test(
      async deps => {
        await act(async () => root.render(<Probe deps={deps} />));
      },
      () => current
    );
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
}

it.each(['account', 'wallet-network', 'return-to-A'])('ignores a positive balance read after changing %s, without opening a writer', async change => {
  const first = royaltyDeps();
  const held = deferred<bigint>();
  balance.mockReturnValueOnce(held.pending);
  await mountedClaims(async (visit, current) => {
    await visit(first);
    const oldClaim = current().studio.claimRoyalties;
    let collecting!: Promise<void>;
    act(() => {
      collecting = oldClaim();
    });
    expect(balance).toHaveBeenCalledExactlyOnceWith(runtime, address);
    expect(current().studio.isClaimingRoyalties).toBe(true);
    const next = change === 'wallet-network' ? { ...first, connectedWallet: { ...first.connectedWallet!, chainId: 42 } } : otherAccount();
    await visit(next);
    expect(current().studio.isClaimingRoyalties).toBe(false);
    if (change === 'return-to-A') await visit(first);
    const unrelated: TransactionFeedback = { title: 'Another task', tone: 'pending', message: 'Other operation' };
    act(() => current().show(unrelated));
    await act(async () => {
      held.finish(250n);
      await collecting;
      await oldClaim();
    });
    expect(current().feedback).toBe(unrelated);
    expect(current().studio.claimableRoyaltyWei).toBe(0n);
    expect(current().studio.royaltyRuntimeSummaries).toEqual([]);
    expect(current().studio.isClaimingRoyalties).toBe(false);
    expect(balance).toHaveBeenCalledTimes(1);
    expect(writer).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });
});

it('collects both balances for the same account and clears its receipts on a network change', async () => {
  const first = royaltyDeps();
  first.artistTracks.push({ ...first.artistTracks[0], id: `${secondRuntime}:${trackHash}` });
  const nextHash = `0x${'66'.repeat(32)}` as const;
  claim.mockResolvedValueOnce(txHash).mockResolvedValueOnce(nextHash);
  await mountedClaims(async (visit, current) => {
    await visit(first);
    await act(async () => current().studio.claimRoyalties());
    expect(claim.mock.calls).toEqual([
      [runtime, address],
      [secondRuntime, address]
    ]);
    expect(wait.mock.calls).toEqual([[txHash], [nextHash]]);
    expect(current().studio.isClaimingRoyalties).toBe(false);
    expect(current().feedback).toMatchObject({ tone: 'success', txHash: nextHash });
    await visit({ ...first, currentChainId: 42 });
    expect(current().feedback).toBeNull();
    expect(current().studio.royaltyRuntimeSummaries).toEqual([]);
    expect(current().studio.claimableRoyaltyWei).toBe(0n);
  });
});

it.each(['signing', 'confirming', 'readback'])('finishes only the submitted transaction when switching accounts during %s of two claims', async phase => {
  const first = royaltyDeps();
  first.artistTracks.push({ ...first.artistTracks[0], id: `${secondRuntime}:${trackHash}` });
  const held = deferred<void>();
  if (phase === 'signing') claim.mockReturnValueOnce(held.pending.then(() => txHash));
  if (phase === 'confirming') wait.mockReturnValueOnce(held.pending);
  if (phase === 'readback') readback.mockReturnValueOnce(held.pending.then(() => 0n));
  await mountedClaims(async (visit, current) => {
    await visit(first);
    let collecting!: Promise<void>;
    await act(async () => {
      collecting = current().studio.claimRoyalties();
    });
    expect(claim).toHaveBeenCalledExactlyOnceWith(runtime, address);
    expect(current().studio.claimableRoyaltyWei).toBe(200n);
    expect(current().studio.royaltyRuntimeSummaries).toHaveLength(2);
    expect(current().feedback?.title).toBe(phase === 'signing' ? 'Claiming royalties' : 'Royalty claim submitted');
    expect(wait).toHaveBeenCalledTimes(phase === 'signing' ? 0 : 1);
    await visit(otherAccount());
    expect(current().studio.claimableRoyaltyWei).toBe(0n);
    expect(current().studio.royaltyRuntimeSummaries).toEqual([]);
    expect(current().studio.isClaimingRoyalties).toBe(false);
    expect(current().feedback).toBeNull();
    await visit(first);
    // A rapid return cannot revive the old sequence or double-submit while
    // the first transaction is still being observed.
    await act(async () => current().studio.claimRoyalties());
    expect(claim).toHaveBeenCalledTimes(1);
    await act(async () => {
      held.finish();
      await collecting;
    });
    expect(wait).toHaveBeenCalledExactlyOnceWith(txHash);
    expect(claim).toHaveBeenCalledExactlyOnceWith(runtime, address);
    expect(readback).toHaveBeenCalledTimes(phase === 'readback' ? 1 : 0);
    expect(current().studio.claimableRoyaltyWei).toBe(0n);
    expect(current().studio.royaltyRuntimeSummaries).toEqual([]);
    expect(current().studio.isClaimingRoyalties).toBe(false);
    expect(current().feedback).toBeNull();
  });
});

it('preserves B’s busy state and unrelated dialog while A’s submitted claim settles', async () => {
  const first = royaltyDeps();
  const second = otherAccount();
  second.artistTracks = [{ ...first.artistTracks[0], royaltySplits: [{ recipient: other, bps: 10000, label: 'Other' }] }];
  const observingA = deferred<void>();
  const readingB = deferred<bigint>();
  wait.mockReturnValueOnce(observingA.pending);
  await mountedClaims(async (visit, current) => {
    await visit(first);
    let collectingA!: Promise<void>;
    await act(async () => {
      collectingA = current().studio.claimRoyalties();
    });
    expect(current().feedback?.txHash).toBe(txHash);
    const unrelated: TransactionFeedback = { title: 'Another task', tone: 'pending', message: 'Other operation' };
    act(() => current().show(unrelated));
    await visit(second);
    expect(current().feedback).toBe(unrelated);
    balance.mockReturnValueOnce(readingB.pending);
    let collectingB!: Promise<void>;
    act(() => {
      collectingB = current().studio.claimRoyalties();
    });
    await act(async () => {
      observingA.finish();
      await collectingA;
    });
    expect(current().studio.isClaimingRoyalties).toBe(true);
    expect(current().feedback).toBe(unrelated);
    expect(current().studio.claimableRoyaltyWei).toBe(0n);
    await act(async () => {
      readingB.finish(0n);
      await collectingB;
    });
    expect(current().studio.isClaimingRoyalties).toBe(false);
    expect(current().feedback?.title).toBe('No pending royalties');
    expect(claim).toHaveBeenCalledExactlyOnceWith(runtime, address);
  });
});
