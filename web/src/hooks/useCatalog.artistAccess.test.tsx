import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearAudioStartupTelemetry, getAudioStartupTelemetrySnapshot, installAudioStartupTelemetry } from '../features/catalog/audioStartupTelemetry';
import { StandbyAudio } from '../features/player/standbyAudio';
import type { RuntimeReadPort } from '../features/runtime/runtimePorts';
import type { CatalogApiRelease } from '../services/catalog';
import { useCatalog, type UseCatalogDeps } from './useCatalog';

const ports = vi.hoisted(() => ({
  canAccess: vi.fn(),
  readTrack: vi.fn(),
  requestKey: vi.fn(),
  requestFreeKey: vi.fn(),
  preparedKey: vi.fn(),
  createSource: vi.fn(),
  pay: vi.fn(),
  prepareKeys: vi.fn(),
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
  ports.requestFreeKey.mockResolvedValue({ access: 'allowed', contentKey: '08'.repeat(32) });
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

it.each([false, true])('sends track information to signaling only while explicitly hosting, including after a denial (hosting %s)', async forRoomCapture => {
  const emit = vi.fn();
  const close = vi.fn();
  await connect(null);
  await act(async () => {
    await catalog.selectTrack(catalog.catalogTracks[0], emit, vi.fn(), close, true, { forRoomCapture });
  });
  expect(ports.requestKey).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(forRoomCapture ? 1 : 0);
  expect(emit.mock.calls.map(call => call[0])).toEqual(forRoomCapture ? ['room:track', 'room:playback-mode'] : []);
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
