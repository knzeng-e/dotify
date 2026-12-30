import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { RuntimeReadPort } from '../features/runtime/runtimePorts';
import type { CatalogApiRelease } from '../services/catalog';
import { useCatalog, type UseCatalogDeps } from './useCatalog';

const ports = vi.hoisted(() => ({
  canAccess: vi.fn(),
  readTrack: vi.fn(),
  requestKey: vi.fn(),
  createSource: vi.fn(),
  pay: vi.fn(),
  cache: vi.fn()
}));

vi.mock('../services/catalog', () => ({
  isCatalogApiConfigured: () => true,
  readCachedCatalog: ports.cache,
  fetchCatalog: async () => ({ ...ports.cache(), meta: { state: 'fresh', cacheAvailable: true } }),
  isAuthoritativeCatalogResponse: () => true
}));
vi.mock('../features/runtime/runtimeReaderProvider', () => ({ createRuntimeReader: () => ({ canAccess: ports.canAccess, readTrack: ports.readTrack }) }));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({ createRuntimeWriter: () => ({ payForAccess: ports.pay }) }));
vi.mock('../shared/config/contracts', () => ({ resolveEvmChain: async () => ({ id: 420420417, nativeCurrency: { symbol: 'PAS', decimals: 18 } }) }));
vi.mock('../features/catalog/streamingPlayback', () => ({ createStreamingPlayback: ports.createSource }));
vi.mock('../services/keyService', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/keyService')>()),
  isKeyServiceConfigured: () => true,
  requestContentKey: ports.requestKey,
  readPreparedContentKey: () => null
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
const deps = {
  ethRpcUrl: 'https://rpc.invalid',
  directoryAddress: undefined,
  activeView: 'player',
  openSupportWalletModal: vi.fn(),
  getActiveWalletClient: vi.fn(),
  navigateToView: vi.fn(),
  setTransactionFeedback: vi.fn()
} satisfies Omit<UseCatalogDeps, 'listenerEvmAddress' | 'connectedWallet'>;

function Probe({ account }: { account: UseCatalogDeps['listenerEvmAddress'] }) {
  const current = useCatalog({
    ...deps,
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
  });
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
  ports.canAccess.mockResolvedValue(true);
  ports.readTrack.mockResolvedValue({ artist, active: true, requiredPersonhood: 0, accessMode: 1, pricePlanck: BigInt(release.priceWei) });
  ports.requestKey.mockResolvedValue({ access: 'allowed', contentKey: '07'.repeat(32) });
  ports.createSource.mockResolvedValue({ url: 'blob:test', progressive: false, gainDb: 0 });
});

afterEach(() => {
  act(() => {
    catalog?.clearObjectUrls();
    root.unmount();
  });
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
    await catalog.openTrack(track, undefined, undefined, undefined, forRoomCapture, { forRoomCapture });
  });
  expect(ports.canAccess).toHaveBeenCalledWith(runtime, hash, artist);
  expect(ports.requestKey).toHaveBeenCalledWith(
    expect.objectContaining({
      signer: expect.objectContaining({ address: artist }),
      contentHash: hash,
      purpose: forRoomCapture ? 'room_host' : 'individual',
      release: { releaseId: track.id, runtimeAddress: runtime, artistAddress: artist, audioRef: release.audioRef, keyVersion: 'dotify-content-key-v2' }
    })
  );
  expect(ports.createSource).toHaveBeenCalledWith(expect.objectContaining({ forRoomCapture }));
  expect(catalog.audioSource).toBe('blob:test');
  await connect(null);
  expect(catalog.audioSource).toBeNull();
  expect(catalog.artistReleaseIds.size).toBe(0);
  expect(ports.requestKey).toHaveBeenCalledTimes(1);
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
