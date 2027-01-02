import { act, useLayoutEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAudioStartupTelemetry, getAudioStartupTelemetrySnapshot, installAudioStartupTelemetry } from '../features/catalog/audioStartupTelemetry';
import { StandbyAudio } from '../features/player/standbyAudio';
import type { RuntimeReadPort } from '../features/runtime/runtimePorts';
import { localizedPaymentFeedback } from '../i18n/transactions';
import type { CatalogApiRelease } from '../services/catalog';
import type { CatalogTrack, TransactionFeedback } from '../shared/types';
import { useCatalog, type UseCatalogDeps } from './useCatalog';

const ports = vi.hoisted(() => ({
  apiConfigured: vi.fn(() => true),
  fetchCatalog: vi.fn(),
  getArtistCount: vi.fn(async () => 1n),
  listArtistRuntimes: vi.fn(),
  listRuntimeTracks: vi.fn(),
  canAccess: vi.fn(),
  hasPaid: vi.fn(),
  readTrack: vi.fn(),
  chain: vi.fn(),
  requestKey: vi.fn(),
  requestFreeKey: vi.fn(),
  preparedKey: vi.fn(),
  createSource: vi.fn(),
  pay: vi.fn(),
  prepareKeys: vi.fn(),
  cache: vi.fn()
}));

vi.mock('../services/catalog', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/catalog')>()),
  isCatalogApiConfigured: ports.apiConfigured,
  readCachedCatalog: ports.cache,
  fetchCatalog: ports.fetchCatalog
}));
vi.mock('../features/runtime/runtimeReaderProvider', () => ({
  createRuntimeReader: () => ({
    canAccess: ports.canAccess,
    hasPaid: ports.hasPaid,
    readTrack: ports.readTrack,
    ensureContract: async () => true,
    getArtistCount: ports.getArtistCount,
    listArtistRuntimes: ports.listArtistRuntimes,
    listRuntimeTracks: ports.listRuntimeTracks
  })
}));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({ createRuntimeWriter: () => ({ payForAccess: ports.pay, waitForTransaction: async () => {} }) }));
vi.mock('../shared/config/contracts', () => ({ resolveEvmChain: ports.chain }));
vi.mock('../features/catalog/streamingPlayback', () => ({ createStreamingPlayback: ports.createSource }));
vi.mock('../services/keyService', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/keyService')>()),
  isKeyServiceConfigured: () => true,
  prepareContentKeys: ports.prepareKeys,
  requestContentKey: ports.requestKey,
  requestFreeContentKey: ports.requestFreeKey,
  readPreparedContentKey: ports.preparedKey
}));

const artist = `0x${'ab'.repeat(20)}` as const;
const listener = `0x${'cd'.repeat(20)}` as const;
const runtime = `0x${'09'.repeat(20)}` as const;
const hash = `0x${'12'.repeat(32)}` as const;
const release: CatalogApiRelease = {
  id: `${runtime}:${hash}`,
  hash,
  artistAddress: artist,
  runtimeAddress: runtime,
  title: 'Test release',
  artist: 'Test artist',
  description: '',
  imageRef: '',
  coverVariants: [],
  audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm5xzsjUGVDnGMtfq5NAwBBGxVEJnkiYjMtHPTtv9qz855',
  metadataRef: '',
  bulletinRef: '',
  artistContractRef: '',
  accessMode: 'classic',
  priceWei: '500000000000000000',
  priceDot: '0.5',
  personhoodLevel: 'DIM1',
  active: true,
  encrypted: true,
  royaltyBps: 10000,
  royaltySplits: [{ recipient: listener, bps: 10000, label: 'Artist' }],
  registeredAtBlock: 1,
  sourceBlock: 1
};

let root: Root;
let catalog: ReturnType<typeof useCatalog>;
let receipt: TransactionFeedback | null;
let showReceipt: UseCatalogDeps['setTransactionFeedback'];
const deps = {
  ethRpcUrl: 'https://rpc.invalid',
  directoryAddress: runtime,
  activeView: 'player',
  openSupportWalletModal: vi.fn(),
  getActiveWalletClient: vi.fn(),
  navigateToView: vi.fn(),
  setTransactionFeedback: vi.fn()
} satisfies Omit<UseCatalogDeps, 'listenerEvmAddress' | 'connectedWallet'>;

function Probe({ account }: { account: UseCatalogDeps['listenerEvmAddress'] }) {
  const [feedback, show] = useState<TransactionFeedback | null>(null);
  const current = useCatalog({
    ...deps,
    setTransactionFeedback(value) {
      deps.setTransactionFeedback(value);
      show(value);
    },
    listenerEvmAddress: account,
    connectedWallet: account && {
      method: 'product-host',
      evmAddress: account,
      label: release.artist,
      keyRequestSigner: { signatureScheme: 'product-sr25519-v1', address: account, productPublicKey: hash, signMessage: vi.fn() }
    }
  });
  useLayoutEffect(() => {
    catalog = current;
    receipt = feedback;
    showReceipt = show;
  }, [current, feedback]);
  return null;
}

async function connect(account: UseCatalogDeps['listenerEvmAddress']) {
  await act(async () => root.render(<Probe account={account} />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, location: { search: '' }, setTimeout }));
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  ports.cache.mockReturnValue({ items: [release] });
  ports.apiConfigured.mockReturnValue(true);
  ports.listArtistRuntimes.mockResolvedValue([{ artist, runtime }]);
  ports.listRuntimeTracks.mockReset();
  ports.fetchCatalog.mockImplementation(async () => ({
    ...ports.cache(),
    meta: { state: 'fresh', cacheAvailable: true },
    pagination: { nextCursor: null, total: ports.cache().items.length }
  }));
  ports.canAccess.mockResolvedValue(true);
  ports.readTrack.mockResolvedValue({ artist, active: true, requiredPersonhood: 0, accessMode: 1, pricePlanck: BigInt(release.priceWei) });
  ports.requestKey.mockResolvedValue({ access: 'allowed', contentKey: '07'.repeat(32) });
  ports.requestFreeKey.mockResolvedValue({ access: 'allowed', contentKey: '08'.repeat(32) });
  ports.chain.mockResolvedValue({ id: 420420417, nativeCurrency: { symbol: 'PAS', decimals: 18 } });
  ports.preparedKey.mockReturnValue(null);
  ports.createSource.mockResolvedValue({ url: 'blob:test', progressive: false, gainDb: 0 });
  return installAudioStartupTelemetry();
});

afterEach(() => {
  act(() => {
    catalog?.clearObjectUrls();
    root.unmount();
  });
  clearAudioStartupTelemetry();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([false, true])('keeps the API artist marker separate from authorization and requests the right signed source (hosting %s)', async forRoomCapture => {
  await connect(listener);
  const track = catalog.catalogTracks[0];
  const stalePay = catalog.payForTrackAccess;
  expect(catalog.artistReleaseIds.size).toBe(0);
  act(() => catalog.setAccessGate(catalog.buildAccessGateInfo(track)));
  expect(catalog.accessGate?.actionType).toBe('payment');
  await connect(artist);
  expect(catalog.artistReleaseIds.has(track.id)).toBe(true);
  expect(catalog.accessGate).toBeNull();
  expect(catalog.catalogAccessByTrackId[track.id]).toBeUndefined();
  await act(async () => {
    await stalePay(track);
    await catalog.payForTrackAccess(track);
  });
  expect(deps.setTransactionFeedback).not.toHaveBeenCalled();
  expect(ports.pay).not.toHaveBeenCalled();
  expect(ports.canAccess).not.toHaveBeenCalled();
  expect(ports.requestKey).not.toHaveBeenCalled();
  await act(async () => {
    await catalog.openTrack(track, forRoomCapture ? undefined : vi.fn(), undefined, undefined, forRoomCapture, { forRoomCapture });
  });
  expect(ports.canAccess).toHaveBeenCalledWith(runtime, hash, artist);
  expect(ports.requestKey).toHaveBeenCalledWith(
    expect.objectContaining({
      signer: expect.objectContaining({ address: artist }),
      contentHash: hash,
      purpose: forRoomCapture ? 'room_host' : 'individual',
      release: { releaseId: track.id, runtimeAddress: runtime, artistAddress: artist, audioRef: release.audioRef, keyVersion: 'dotify-content-key-v2' }
    }),
    null,
    expect.any(Function)
  );
  expect(ports.createSource).toHaveBeenCalledWith(expect.objectContaining({ forRoomCapture }));
  expect(getAudioStartupTelemetrySnapshot().host.find(metric => metric.phase === 'playback-intent')?.accessClass).toBe(
    forRoomCapture ? undefined : 'protected'
  );
  expect(catalog.audioSource).toBe('blob:test');
  await connect(null);
  expect(catalog.audioSource).toBeNull();
  expect(catalog.artistReleaseIds.size).toBe(0);
  expect(ports.requestKey).toHaveBeenCalledTimes(1);
});

it('marks encrypted Free playback as Free without a wallet, signed key or preliminary access read', async () => {
  ports.cache.mockReturnValue({ items: [{ ...release, accessMode: 'free', priceWei: '0', priceDot: '0' }] });
  await connect(null);
  await act(async () => {
    // PlaybackProvider always supplies the session emitter, including when there is no Room.
    await catalog.openTrack(catalog.catalogTracks[0], vi.fn(), undefined, undefined, false, { forRoomCapture: false });
  });
  const { host, streaming } = getAudioStartupTelemetrySnapshot();
  expect(host[0]).toMatchObject({ phase: 'playback-intent', accessClass: 'free' });
  expect(streaming).toContainEqual(expect.objectContaining({ phase: 'key-authorized', attemptId: host[0].attemptId }));
  expect(ports.requestFreeKey).toHaveBeenCalledTimes(1);
  expect(ports.requestFreeKey.mock.calls[0][2]).toBe('individual');
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(ports.canAccess).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBe('blob:test');
});

it.each(['key', 'chain'])('stops after late %s resolution before reading media for a retired host visit', async step => {
  ports.cache.mockReturnValue({ items: [{ ...release, accessMode: 'free', priceWei: '0', priceDot: '0' }] });
  await connect(null);
  act(() => catalog.setAudioSource('blob:outgoing'));
  let current = true;
  let finish!: () => void;
  const delayed = step === 'key' ? ports.requestFreeKey : ports.chain;
  delayed.mockClear();
  delayed.mockReturnValueOnce(
    new Promise(resolve => {
      finish = () => resolve(step === 'key' ? { access: 'allowed', contentKey: '08'.repeat(32) } : { id: 420420417 });
    })
  );
  const emit = vi.fn();
  const close = vi.fn();
  let selection!: ReturnType<typeof catalog.selectTrack>;
  await act(async () => {
    selection = catalog.selectTrack(catalog.catalogTracks[0], emit, undefined, close, true, { forRoomCapture: true, currentAudience: () => current });
  });
  expect(ports.requestFreeKey.mock.calls[0][2]).toBe('room_host');
  expect(delayed).toHaveBeenCalledOnce();
  current = false;
  await act(async () => {
    finish();
    await selection;
  });
  expect(ports.createSource).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBeNull();
  expect(catalog.trackSelectionPending).toBe(false);
  await act(async () => {
    await catalog.selectTrack(catalog.catalogTracks[0]);
  });
  expect(catalog.audioSource).toBe('blob:test');
  expect(ports.requestFreeKey.mock.lastCall?.[2]).toBe('individual');
});

it.each([false, true])('clears a stalled selection only for the host visit that still owns it (current %s)', async active => {
  ports.cache.mockReturnValue({ items: [{ ...release, accessMode: 'free', priceWei: '0', priceDot: '0' }] });
  await connect(null);
  act(() => catalog.setAudioSource('blob:outgoing'));
  vi.useFakeTimers();
  try {
    let finish!: () => void;
    ports.chain.mockReturnValueOnce(
      new Promise(resolve => {
        finish = () => resolve({ id: 420420417 });
      })
    );
    const emit = vi.fn();
    const close = vi.fn();
    const failed = vi.fn();
    let current = true;
    let selection!: ReturnType<typeof catalog.selectTrack>;
    await act(async () => {
      selection = catalog.selectTrack(catalog.catalogTracks[0], emit, undefined, close, true, {
        forRoomCapture: true,
        currentAudience: () => current,
        onPreparationFailure: failed
      });
    });
    expect(ports.requestFreeKey).toHaveBeenCalledOnce();
    current = active;
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(catalog.trackSelectionPending).toBe(false);
    expect(catalog.audioSource).toBeNull();
    expect(catalog.playbackFailure?.kind).toBe(active ? 'audio-unavailable' : undefined);
    expect(close).toHaveBeenCalledTimes(active ? 1 : 0);
    expect(failed).toHaveBeenCalledTimes(active ? 1 : 0);
    expect(emit.mock.calls).toEqual(active ? [['room:track', null]] : []);
    await act(async () => {
      await catalog.selectTrack(catalog.catalogTracks[0]);
      finish();
      await selection;
    });
    expect(catalog.audioSource).toBe('blob:test');
    expect(ports.createSource).toHaveBeenCalledOnce();
    expect(emit.mock.calls).toEqual(active ? [['room:track', null]] : []);
  } finally {
    vi.useRealTimers();
  }
});

it.each([false, true])('clears only the hosting room after denial without advertising a locked track (hosting %s)', async forRoomCapture => {
  const emit = vi.fn();
  const close = vi.fn();
  await connect(null);
  await act(async () => {
    await catalog.selectTrack(catalog.catalogTracks[0], emit, vi.fn(), close, true, { forRoomCapture });
  });
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(forRoomCapture ? 1 : 0);
  expect(emit.mock.calls).toEqual(
    forRoomCapture
      ? [
          ['room:track', null],
          ['room:playback-mode', { playbackMode: 'full' }]
        ]
      : []
  );
});

it('prepares the current audience even if the previous source keeps playing after a Room transition', async () => {
  await connect(artist);
  const track = catalog.catalogTracks[0];
  const signal = new AbortController().signal;
  await act(async () => {
    await catalog.openTrack(track, vi.fn(), undefined, undefined, false, { forRoomCapture: true });
  });
  await catalog.prepareQueuedContentKeys([track], signal, 'individual');
  expect(ports.prepareKeys).toHaveBeenLastCalledWith(expect.objectContaining({ purpose: 'individual' }));
  await act(async () => {
    await catalog.openTrack(track, undefined, undefined, undefined, false, { forRoomCapture: false });
  });
  await catalog.prepareQueuedContentKeys([track], signal, 'room_host');
  expect(ports.prepareKeys).toHaveBeenLastCalledWith(expect.objectContaining({ purpose: 'room_host' }));
});

it('marks a prepared Classic playback as protected without another key or access request', async () => {
  await connect(listener);
  ports.preparedKey.mockReturnValue({ access: 'allowed', contentKey: '07'.repeat(32) });
  vi.spyOn(StandbyAudio.prototype, 'take').mockReturnValueOnce('blob:prepared');
  await act(async () => {
    await catalog.openTrack(catalog.catalogTracks[0]);
  });
  const { host, streaming } = getAudioStartupTelemetrySnapshot();
  expect(host[0]).toMatchObject({ phase: 'playback-intent', accessClass: 'protected' });
  expect(streaming).toMatchObject([{ phase: 'prepared-source-adopted', attemptId: host[0].attemptId }]);
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(ports.canAccess).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBe('blob:prepared');
});

it.each(['classic', 'human-free', 'subscription'] as const)('classifies only a Classic denial for the protected pilot flow (%s)', async accessMode => {
  await connect(listener);
  ports.canAccess.mockResolvedValueOnce(false);
  await act(async () => {
    await catalog.selectTrack({ ...catalog.catalogTracks[0], accessMode });
  });
  const { host } = getAudioStartupTelemetrySnapshot();
  expect(host[0].accessClass).toBe(accessMode === 'classic' ? 'protected' : undefined);
  expect(host[1]).toMatchObject({ phase: 'error', attemptId: host[0].attemptId, terminalReason: 'access-denied' });
  expect(ports.requestKey).not.toHaveBeenCalled();
});

it('sends the artist to a retry instead of opening a receipt when the host check fails', async () => {
  await connect(artist);
  ports.canAccess.mockRejectedValueOnce(new Error('offline'));
  const track = catalog.catalogTracks[0];
  await act(async () => {
    const selection = await catalog.selectTrack(track, undefined, undefined, undefined, true, { forRoomCapture: true });
    expect(selection.preparationFailed).toBe(true);
  });
  expect(catalog.playbackFailure).toEqual({ trackId: track.id, kind: 'access-not-confirmed' });
  expect(catalog.catalogAccessByTrackId[track.id]).toBe(false);
  expect(catalog.accessGate).toBeNull();
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBeNull();
});

it('keeps the host access gate for a recipient who has neither released nor paid for the track', async () => {
  await connect(listener);
  ports.canAccess.mockResolvedValueOnce(false);
  await act(async () => {
    const selection = await catalog.selectTrack(catalog.catalogTracks[0], undefined, undefined, undefined, true, { forRoomCapture: true });
    expect(selection.preparationFailed).toBe(false);
  });
  expect(catalog.accessGate?.actionType).toBe('payment');
  expect(catalog.audioSource).toBeNull();
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(ports.pay).not.toHaveBeenCalled();
});

it('retires unresolved solo access on admission before a key or solo metadata can reach the room', async () => {
  await connect(artist);
  let complete!: (allowed: boolean) => void;
  ports.canAccess.mockReturnValueOnce(
    new Promise<boolean>(resolve => {
      complete = resolve;
    })
  );
  const track = catalog.catalogTracks[0];
  const emit = vi.fn();
  let pending!: ReturnType<typeof catalog.selectTrack>;
  act(() => {
    pending = catalog.selectTrack(track, emit);
  });
  expect(ports.canAccess).toHaveBeenCalledOnce();
  act(() => catalog.clearPlayback());
  expect(catalog.audioSourcePending).toBe(false);
  expect(catalog.trackSelectionPending).toBe(false);
  await act(async () => {
    complete(true);
    await pending;
  });
  expect(catalog.audioSource).toBeNull();
  expect(catalog.accessGate).toBeNull();
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
});
it('ignores a delayed positive access response after switching to the payout recipient', async () => {
  await connect(artist);
  let complete!: (allowed: boolean) => void;
  ports.canAccess.mockReturnValueOnce(
    new Promise<boolean>(resolve => {
      complete = resolve;
    })
  );
  const track = catalog.catalogTracks[0];
  const staleSelection = catalog.selectTrack;
  let pending!: ReturnType<typeof catalog.selectTrack>;
  act(() => {
    pending = catalog.selectTrack(track);
  });
  await connect(listener);
  await act(async () => {
    complete(true);
    await pending;
  });
  await act(async () => {
    await staleSelection(track);
  });
  expect(ports.canAccess).toHaveBeenCalledTimes(1);
  expect(catalog.artistReleaseIds.size).toBe(0);
  expect(catalog.catalogAccessByTrackId[track.id]).toBeUndefined();
  expect(catalog.audioSource).toBeNull();
  expect(ports.requestKey).not.toHaveBeenCalled();
});

it('ignores an artist key delivered after a disconnect', async () => {
  await connect(artist);
  let grant!: () => void;
  ports.requestKey.mockReturnValueOnce(
    new Promise(resolve => {
      grant = () => resolve({ access: 'allowed', contentKey: '07'.repeat(32) });
    })
  );
  let pending!: ReturnType<typeof catalog.selectTrack>;
  await act(async () => {
    pending = catalog.selectTrack(catalog.catalogTracks[0]);
  });
  expect(ports.requestKey).toHaveBeenCalledTimes(1);
  await connect(null);
  await act(async () => {
    grant();
    await pending;
  });
  expect(ports.createSource).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBeNull();
  expect(catalog.playbackFailure?.kind).toBe('account-required');
});

it('does not mark an API row whose runtime disagrees with the canonical release id', async () => {
  ports.cache.mockReturnValue({ items: [{ ...release, runtimeAddress: listener }] });
  await connect(artist);
  expect(catalog.artistReleaseIds.size).toBe(0);
  expect(catalog.catalogTracks).toHaveLength(0);
});

it('refuses a runtime whose release artist does not match the artist directory', async () => {
  await connect(artist);
  const reader = { listRuntimeTracks: vi.fn().mockResolvedValue([{ hash, record: { artist: listener } }]) } as unknown as RuntimeReadPort;
  await expect(catalog.fetchRuntimeCatalog(reader, artist, runtime)).rejects.toThrow('registered account');
});

describe('Studio catalog evidence', () => {
  const options = { fresh: true, confirmPublication: { runtime, account: artist } } as const;
  const record = { ...release, title: 'After  rain', imageRef: `dotify:cover:${hash}`, artistContractRef: `dotify:self-certified:${hash}` };
  const fresh = { items: [record], meta: { state: 'fresh', cacheAvailable: true }, pagination: { nextCursor: null, total: 1 } };
  function snapshot(item: CatalogApiRelease) {
    return {
      hash: item.hash,
      record: {
        ...item,
        artist,
        artistName: item.artist,
        accessMode: 1,
        requiredPersonhood: 0,
        pricePlanck: BigInt(item.priceWei),
        registeredAtBlock: 1n
      },
      royaltySplits: item.royaltySplits
    };
  }
  async function check() {
    let rows!: CatalogTrack[];
    await act(async () => {
      rows = await catalog.refreshCatalogFromRegistry(undefined, options);
    });
    return rows;
  }

  it('keeps the original marker, artist text and inactive rows separate from browsing', async () => {
    await connect(artist);
    const otherHash = `0x${'ba'.repeat(32)}` as const;
    ports.cache.mockReturnValue({ items: [record, { ...record, hash: otherHash, id: `${runtime}:${otherHash}`, active: false }] });
    const rows = await check();
    expect(ports.fetchCatalog).toHaveBeenCalledWith({ includeInactive: true, fresh: true, allPages: true, storage: null, limit: 100 });
    expect(rows.map(row => row.active)).toEqual([true, false]);
    expect(rows[0]).toMatchObject({
      title: record.title,
      imageRef: record.imageRef,
      pricePlanck: BigInt(record.priceWei),
      artistContractRef: record.artistContractRef,
      encrypted: true
    });
    expect(catalog.catalogTracks).toHaveLength(1);
    expect(catalog.catalogTracks[0]).toMatchObject({ title: 'After rain', imageRef: expect.stringMatching(/^data:image/) });
    expect(ports.requestKey).not.toHaveBeenCalled();
  });

  it.each([
    { ...fresh, meta: { state: 'stale-cache', cacheAvailable: true } },
    { ...fresh, meta: { state: 'rpc-outage', cacheAvailable: true } },
    { ...fresh, meta: { state: 'indexer-outage', cacheAvailable: false } },
    { ...fresh, meta: { state: 'fresh', cacheAvailable: false } },
    { ...fresh, meta: { ...fresh.meta, excludedRuntimeCount: 1 } },
    { ...fresh, meta: { ...fresh.meta, excludedReleaseCount: 1 } },
    { ...fresh, items: [record, { ...record, active: false }], pagination: { nextCursor: null, total: 2 } },
    { ...fresh, items: [{ ...record, priceWei: '' }] },
    { ...fresh, pagination: { nextCursor: 'more', total: 1 } },
    { ...fresh, pagination: { nextCursor: null, total: 2 } }
  ])('never confirms a saved or incomplete API page (%o)', async response => {
    await connect(artist);
    ports.fetchCatalog.mockResolvedValueOnce(response);
    expect(await check()).toEqual([]);
    expect(catalog.catalogTracks[0]).toMatchObject({ id: release.id, title: release.title });
    expect(catalog.catalogIsAuthoritative).toBe(false);
  });

  it('retains the saved catalog for browsing on failure without returning it as evidence', async () => {
    await connect(artist);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      ports.fetchCatalog.mockRejectedValueOnce(new Error('offline'));
      expect(await check()).toEqual([]);
      expect(catalog.catalogTracks[0].id).toBe(release.id);
    } finally {
      warn.mockRestore();
    }
  });

  it('discards an earlier positive read after a more recent intentional update', async () => {
    await connect(artist);
    let resolve!: (value: typeof fresh) => void;
    ports.fetchCatalog.mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    );
    let first!: Promise<CatalogTrack[]>;
    await act(async () => {
      first = catalog.refreshCatalogFromRegistry(undefined, options);
      ports.cache.mockReturnValue({ items: [{ ...record, title: 'Updated' }] });
      await catalog.refreshCatalogFromRegistry(hash, { fresh: true });
      resolve(fresh);
      expect(await first).toEqual([]);
    });
    expect(catalog.catalogTracks[0].title).toBe('Updated');
  });

  it('does not present a retained policy as a fresh registration when the index disagrees', async () => {
    await connect(artist);
    ports.readTrack.mockResolvedValue({ artist, active: true, requiredPersonhood: 0, accessMode: 2, pricePlanck: 0n });
    await act(async () => {
      await catalog.refreshCatalogFromRegistry(undefined, { fresh: true, confirmRelease: catalog.catalogTracks[0] });
    });
    expect(catalog.catalogTracks[0].accessMode).toBe('free');
    expect(await check()).toEqual([]);
    expect(catalog.catalogTracks[0].accessMode).toBe('free');
    ports.readTrack.mockRejectedValueOnce(new Error('unavailable'));
    expect(await check()).toEqual([]);
  });

  it('keeps the exact generated cover on direct registry reads too', async () => {
    ports.apiConfigured.mockReturnValue(false);
    ports.listRuntimeTracks.mockResolvedValueOnce([snapshot(record)]);
    await connect(artist);
    const rows = await check();
    expect(rows[0]).toMatchObject({
      title: record.title,
      imageRef: record.imageRef,
      active: true,
      id: record.id,
      artist: record.artist,
      artistContractRef: record.artistContractRef,
      encrypted: true
    });
    expect(catalog.catalogTracks[0].imageRef).toMatch(/^data:image/);
  });

  it.each([
    [0, 0, 0n],
    [0, 3, 0n],
    [0, 1, 1n],
    [4, 1, 0n],
    [1, 1, 1n],
    [1, 0, 0n],
    [2, 1, 0n],
    [2, 0, 1n],
    [3, 2, 0n]
  ] as const)('rejects invalid raw registration terms before display defaults (%i, %i, %s)', async (accessMode, requiredPersonhood, pricePlanck) => {
    ports.apiConfigured.mockReturnValue(false);
    const raw = snapshot(record);
    ports.listRuntimeTracks.mockResolvedValueOnce([{ ...raw, record: { ...raw.record, accessMode, requiredPersonhood, pricePlanck } }]);
    await connect(artist);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(await check()).toEqual([]);
      expect(catalog.catalogTracks).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    [1, 'DIM1'],
    [2, 'DIM2']
  ] as const)('retains the explicit raw verification level %i', async (requiredPersonhood, personhoodLevel) => {
    ports.apiConfigured.mockReturnValue(false);
    const raw = snapshot(record);
    ports.listRuntimeTracks.mockResolvedValueOnce([{ ...raw, record: { ...raw.record, accessMode: 0, requiredPersonhood, pricePlanck: 0n } }]);
    await connect(artist);
    expect((await check())[0]).toMatchObject({ accessMode: 'human-free', personhoodLevel });
  });

  it.each(['target offline', 'other artist offline'])('requires the complete approved artist but isolates an unrelated outage (%s)', async failure => {
    ports.apiConfigured.mockReturnValue(false);
    const otherRuntime = `0x${'d4'.repeat(20)}` as const;
    const playing = { ...release, artistAddress: listener, runtimeAddress: otherRuntime, id: `${otherRuntime}:${hash}` };
    const stored = snapshot(playing);
    ports.listArtistRuntimes.mockResolvedValueOnce([{ artist: listener, runtime: otherRuntime }]);
    ports.listRuntimeTracks.mockResolvedValueOnce([{ ...stored, record: { ...stored.record, artist: listener } }]);
    await connect(artist);
    await act(async () => {
      await catalog.refreshCatalogFromRegistry();
    });
    const previous = catalog.catalogTracks;
    expect(catalog.catalogIsAuthoritative).toBe(true);
    ports.getArtistCount.mockResolvedValueOnce(2n);
    ports.listArtistRuntimes.mockResolvedValueOnce([
      { artist: listener, runtime: otherRuntime },
      { artist, runtime }
    ]);
    ports.listRuntimeTracks.mockImplementation(async requested => {
      if ((requested === runtime) === (failure === 'target offline')) throw new Error('offline');
      const raw = snapshot(record);
      return [{ ...raw, record: { ...raw.record, artist: requested === runtime ? artist : listener } }];
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const records = await check();
      expect(records.map(row => row.id)).toEqual(failure === 'target offline' ? [] : [record.id]);
      expect(catalog.catalogTracks.map(t => t.id)).toEqual(failure === 'target offline' ? [playing.id] : [record.id, playing.id]);
      expect(catalog.catalogTracks.find(t => t.id === playing.id)).toBe(previous[0]);
      expect(catalog.selectedTrackId).toBe(playing.id);
      if (failure === 'other artist offline') {
        expect(catalog.catalogTracks[0].title).toBe('After rain');
        expect(catalog.catalogTracks[0].imageRef).toMatch(/^data:image/);
      }
      expect(catalog.catalogIsAuthoritative).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });

  it.each([
    [{ artist: listener, runtime }],
    [
      { artist, runtime },
      { artist: listener, runtime }
    ],
    [
      { artist, runtime },
      { artist, runtime: listener }
    ],
    [
      { artist, runtime },
      { artist, runtime }
    ]
  ])('requires an unambiguous owner and runtime before reading records (%o)', async (...entries) => {
    ports.apiConfigured.mockReturnValue(false);
    ports.getArtistCount.mockResolvedValueOnce(BigInt(entries.length));
    ports.listArtistRuntimes.mockResolvedValueOnce(entries);
    await connect(artist);
    expect(await check()).toEqual([]);
    expect(ports.listRuntimeTracks).not.toHaveBeenCalled();
  });

  it.each(['stale API', 'fresh API', 'failed directory', 'partial directory', 'failed runtime', 'fresh directory'])(
    'keeps the song already playing when a publication read omits it (%s)',
    async scenario => {
      const currentHash = `0x${'73'.repeat(32)}` as const;
      const playing = { ...release, hash: currentHash, id: `${runtime}:${currentHash}`, title: 'Already playing' };
      const api = scenario.endsWith('API');
      ports.apiConfigured.mockReturnValue(api);
      if (api) ports.cache.mockReturnValue({ items: [playing] });
      else ports.listRuntimeTracks.mockResolvedValueOnce([snapshot(playing)]);
      await connect(artist);
      if (!api)
        await act(async () => {
          await catalog.refreshCatalogFromRegistry();
        });
      await act(async () => {
        await catalog.openTrack(catalog.catalogTracks[0]);
      });
      expect(catalog.audioSource).toBe('blob:test');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        if (api) ports.fetchCatalog.mockResolvedValueOnce({ ...fresh, meta: { ...fresh.meta, state: scenario === 'stale API' ? 'stale-cache' : 'fresh' } });
        else if (scenario === 'failed directory') ports.getArtistCount.mockRejectedValueOnce(new Error('offline'));
        else if (scenario === 'failed runtime') ports.listRuntimeTracks.mockRejectedValueOnce(new Error('offline'));
        else if (scenario === 'partial directory') ports.getArtistCount.mockResolvedValueOnce(2n);
        else ports.listRuntimeTracks.mockResolvedValueOnce([snapshot(record)]);
        const complete = scenario.startsWith('fresh');
        expect((await check()).map(row => row.id)).toEqual(complete ? [record.id] : []);
        expect(catalog.catalogTracks.map(row => row.id)).toEqual([complete ? record.id : playing.id]);
        expect(catalog.selectedTrackId).toBe(playing.id);
        expect(catalog.trackInfo?.hash).toBe(playing.hash);
        expect(catalog.audioSource).toBe('blob:test');
        expect(ports.requestKey).toHaveBeenCalledOnce();
      } finally {
        warn.mockRestore();
      }
    }
  );
});

it('never treats a legacy Studio upload as a playable catalog selection', async () => {
  await connect(artist);
  act(() => catalog.setSelectedTrackId('draft-upload'));
  await act(async () => {
    await catalog.refreshCatalogFromRegistry(undefined, { fresh: true });
  });
  expect(catalog.selectedTrackId).toBe(release.id);
  expect(catalog.audioSource).toBeNull();
  expect(catalog).not.toHaveProperty('audioUploadRef');
  expect(catalog).not.toHaveProperty('coverUploadRef');
  await act(async () => {
    await catalog.refreshCatalogFromRegistry(hash);
  });
  expect(catalog.selectedTrackId).toBe(release.id);
  expect(ports.requestKey).not.toHaveBeenCalled();
});

describe('Classic listening receipts during protected playback', () => {
  const proof = `0x${'ef'.repeat(32)}` as const;

  beforeEach(async () => {
    vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
    const storage = { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() };
    Object.assign(window, { localStorage: storage, sessionStorage: storage });
    ports.pay.mockResolvedValue(proof);
    ports.hasPaid.mockResolvedValue(true);
    await connect(listener);
    act(() => catalog.setSelectedTrackId(release.id));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  async function startPurchase() {
    ports.canAccess.mockResolvedValueOnce(false);
    ports.hasPaid.mockResolvedValueOnce(false);
    let pending!: Promise<void>;
    await act(async () => {
      pending = catalog.payForTrackAccess(catalog.catalogTracks[0]);
    });
    expect(ports.pay).toHaveBeenCalledTimes(1);
    expect(receipt).toMatchObject({ title: 'Access verified', txHash: proof, proofKind: 'substrate-extrinsic' });
    return { pending };
  }

  it('updates the same verified receipt only after the last refusal, preserving the proof and localized amount', async () => {
    vi.useFakeTimers();
    window.setTimeout = setTimeout;
    ports.requestKey.mockResolvedValue({ access: 'denied', message: 'Unavailable' });
    const { pending } = await startPurchase();
    const verified = receipt!;
    await act(async () => vi.advanceTimersByTimeAsync(900));
    expect(ports.requestKey).toHaveBeenCalledTimes(2);
    expect(receipt).toBe(verified);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2200);
      await pending;
    });
    expect(ports.requestKey).toHaveBeenCalledTimes(3);
    expect(catalog.playbackFailure?.kind).toBe('access-not-confirmed');
    expect(catalog.audioSource).toBeNull();
    expect(ports.createSource).not.toHaveBeenCalled();
    expect(receipt).toEqual({
      ...verified,
      tone: 'error',
      title: 'Playback unavailable',
      message: 'Payment confirmed. Playback couldn’t start. You won’t need to pay again.'
    });
    const translated = localizedPaymentFeedback(receipt!, 'fr');
    expect(translated).toMatchObject({
      title: 'Lecture indisponible',
      message: 'Paiement confirmé. La lecture n’a pas démarré. Inutile de payer à nouveau.',
      txHash: proof,
      proofKind: 'substrate-extrinsic'
    });
    expect(translated.facts).toContainEqual({ label: 'Montant', value: '0,5 PAS' });
    expect(ports.pay).toHaveBeenCalledTimes(1);
  });

  it('does not claim a payment for existing access when the key fails', async () => {
    ports.requestKey.mockRejectedValueOnce(new Error('User rejected the request'));
    await act(async () => catalog.payForTrackAccess(catalog.catalogTracks[0]));
    expect(receipt?.message).toBe('Playback couldn’t start. No payment was sent.');
    expect(localizedPaymentFeedback(receipt!, 'fr').message).toBe('La lecture n’a pas démarré. Aucun paiement n’a été envoyé.');
    expect(receipt?.txHash).toBeUndefined();
    expect(catalog.playbackFailure?.kind).toBe('signature-declined');
    expect(ports.pay).not.toHaveBeenCalled();
    expect(ports.createSource).not.toHaveBeenCalled();
  });

  it.each([true, false])('distinguishes a startup timeout from successful playback (ready %s)', async ready => {
    vi.useFakeTimers();
    const { pending } = await startPurchase();
    await pending;
    expect(catalog.audioSource).toBe('blob:test');
    const verified = receipt;
    if (ready) act(() => catalog.settleTrackSelectionMedia(catalog.audioSource, true, catalog.audioStartupAttemptId));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    if (ready) {
      expect(receipt).toBe(verified);
      expect(catalog.audioSource).toBe('blob:test');
      expect(catalog.playbackFailure).toBeNull();
    } else {
      expect(receipt).toMatchObject({ title: 'Playback unavailable', txHash: proof });
      expect(catalog.audioSource).toBeNull();
      expect(catalog.playbackFailure?.kind).toBe('audio-unavailable');
    }
    expect(ports.pay).toHaveBeenCalledTimes(1);
  });

  it('keeps the original proof when a verified read-only recovery loses its playback access check', async () => {
    ports.canAccess.mockResolvedValueOnce(false);
    ports.hasPaid.mockResolvedValueOnce(false);
    ports.requestKey.mockRejectedValueOnce(new Error('User rejected the request'));
    await act(async () => catalog.payForTrackAccess(catalog.catalogTracks[0]));
    expect(ports.pay).toHaveBeenCalledOnce();
    expect(receipt?.txHash).toBe(proof);
    const first = receipt;
    ports.requestKey.mockClear();
    ports.canAccess.mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('disconnected'));
    await act(async () => catalog.payForTrackAccess(catalog.catalogTracks[0], undefined, undefined, undefined, true));

    expect(receipt).not.toBe(first);
    expect(receipt).toMatchObject({
      tone: 'error',
      title: 'Playback unavailable',
      message: 'Payment confirmed. Playback couldn’t start. You won’t need to pay again.',
      txHash: proof,
      proofKind: 'substrate-extrinsic'
    });
    expect(ports.pay).toHaveBeenCalledOnce();
    expect(ports.requestKey).not.toHaveBeenCalled();
    expect(ports.createSource).not.toHaveBeenCalled();
    expect(catalog.playbackFailure).toMatchObject({ kind: 'access-not-confirmed', trackId: release.id });
    expect(catalog.audioSource).toBeNull();
    expect(catalog.accessGate).toBeNull();
  });

  it('keeps the original proof and exposes retry when preparation throws', async () => {
    ports.canAccess.mockResolvedValueOnce(false);
    ports.hasPaid.mockResolvedValueOnce(false);
    catalog.localAudioRef.current = {
      pause(): void {
        throw new Error('Audio unavailable');
      }
    } as HTMLAudioElement;
    await act(async () => catalog.payForTrackAccess(catalog.catalogTracks[0]));
    catalog.localAudioRef.current = null;
    expect(receipt).toMatchObject({ title: 'Playback unavailable', txHash: proof, proofKind: 'substrate-extrinsic' });
    expect(catalog.playbackFailure?.trackId).toBe(release.id);
    expect(catalog.audioSource).toBeNull();
    expect(ports.pay).toHaveBeenCalledTimes(1);
  });

  it.each(['close', 'replace', 'earlier error', 'disconnect', 'change track', 'select again', 'stop'])('ignores a late refusal after %s', async change => {
    let refuse!: () => void;
    ports.requestKey.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = () => reject(new Error('User rejected the request'));
      })
    );
    const { pending } = await startPurchase();
    expect(ports.requestKey).toHaveBeenCalledTimes(1);
    if (change === 'close') act(() => showReceipt(null));
    if (change === 'replace') act(() => showReceipt({ ...receipt!, operationId: 'other' }));
    if (change === 'earlier error') act(() => showReceipt({ ...receipt!, tone: 'error', title: 'Another error' }));
    if (change === 'disconnect') await connect(null);
    if (change === 'change track') act(() => catalog.setSelectedTrackId('another-release'));
    if (change === 'select again') {
      await act(async () => {
        await catalog.selectTrack(catalog.catalogTracks[0]);
      });
    }
    if (change === 'stop') act(() => catalog.clearPlayback());
    const before = receipt;
    await act(async () => {
      refuse();
      await pending;
    });
    expect(receipt).toBe(before);
    expect(catalog.audioSource).toBe(change === 'select again' ? 'blob:test' : null);
    expect(ports.pay).toHaveBeenCalledTimes(1);
  });
});
