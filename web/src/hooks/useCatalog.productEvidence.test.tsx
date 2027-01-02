import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  bindProductCdmHostSmokeCandidate,
  clearProductCdmHostSmokeEvents,
  readProductCdmHostSmokeEvents,
  summarizeProductCdmHostSmokeChecks,
  type ProductCdmHostSmokeContext
} from '../features/productHost/productCdmHostSmokeEvidence';
import type { CatalogApiRelease } from '../services/catalog';
import { useCatalog, type UseCatalogDeps } from './useCatalog';

const ports = vi.hoisted(() => {
  vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.test');
  return {
    cache: vi.fn(),
    hasPaid: vi.fn(),
    canAccess: vi.fn(),
    readTrack: vi.fn(),
    pay: vi.fn(),
    confirm: vi.fn(),
    key: vi.fn()
  };
});

vi.mock('../services/catalog', () => ({ isCatalogApiConfigured: () => true, readCachedCatalog: ports.cache }));
vi.mock('../features/runtime/runtimeReaderProvider', () => ({
  createRuntimeReader: () => ({ hasPaid: ports.hasPaid, canAccess: ports.canAccess, readTrack: ports.readTrack })
}));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({
  createRuntimeWriter: () => ({ payForAccess: ports.pay, waitForTransaction: ports.confirm })
}));
vi.mock('../features/catalog/streamingPlayback', () => ({
  createStreamingPlayback: async () => ({ url: 'blob:synthetic', progressive: false, gainDb: 0 })
}));

const listener = `0x${'ab'.repeat(20)}` as const;
const artist = `0x${'cd'.repeat(20)}` as const;
const runtime = `0x${'09'.repeat(20)}` as const;
const hash = `0x${'12'.repeat(32)}` as const;
const proof = `0x${'ef'.repeat(32)}` as const;
const buildSha = 'a'.repeat(40);
const productAppVersion = '[0, 1, 29]';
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
  royaltySplits: [{ recipient: artist, bps: 10000, label: 'Artist' }],
  registeredAtBlock: 1,
  sourceBlock: 1
};

function memoryStorage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key)
  };
}

const smokeContext: ProductCdmHostSmokeContext = {
  buildSha,
  productAppVersion,
  deployedCid: 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e',
  productId: 'dotify-test01.dot',
  publicAppUrl: null,
  cdmRegistry: null,
  productHostMode: 'required',
  productHostStatus: 'available',
  runtimeAdapterKind: 'product-cdm',
  walletMethod: 'product-host',
  listenerAddress: listener,
  substrateAddress: null,
  productPublicKey: hash,
  expectedChainId: 420420417,
  apiConfigured: true
};

function bind() {
  const host = { status: 'reported', platform: 'Desktop', version: '1.2.3', name: 'Test Host' } as const;
  expect(bindProductCdmHostSmokeCandidate(smokeContext, undefined, host)).not.toBeNull();
}

function backendKeyStatus() {
  return summarizeProductCdmHostSmokeChecks(smokeContext, readProductCdmHostSmokeEvents()).find(check => check.id === 'backend-key')?.tone;
}

const feedback = vi.fn();
const signMessage = vi.fn();
const deps: UseCatalogDeps = {
  ethRpcUrl: 'https://rpc.invalid',
  directoryAddress: undefined,
  activeView: 'player',
  openSupportWalletModal: vi.fn(),
  getActiveWalletClient: vi.fn(),
  navigateToView: vi.fn(),
  setTransactionFeedback: feedback,
  listenerEvmAddress: listener,
  connectedWallet: {
    method: 'product-host',
    evmAddress: listener,
    label: 'Test listener',
    keyRequestSigner: { signatureScheme: 'product-sr25519-v1', address: listener, productPublicKey: hash, signMessage }
  }
};

let root: Root;
let catalog: ReturnType<typeof useCatalog>;
function Probe({ disconnected = false }: { disconnected?: boolean }) {
  const current = useCatalog(disconnected ? { ...deps, connectedWallet: null, listenerEvmAddress: null } : deps);
  useLayoutEffect(() => {
    catalog = current;
  });
  return null;
}

beforeEach(async () => {
  vi.stubEnv('VITE_DOTIFY_RUNTIME_ADAPTER', 'product-cdm');
  vi.stubEnv('VITE_DOTIFY_BUILD_SHA', buildSha);
  vi.stubEnv('VITE_DOTIFY_PRODUCT_APP_VERSION', productAppVersion);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  const localStorage = memoryStorage();
  localStorage.setItem(
    `dotify:session:v2:${encodeURIComponent('https://api.test')}:${listener}:420420417:product-sr25519-v1:${hash}`,
    JSON.stringify({ token: 'synthetic-session', expiresAt: new Date(Date.now() + 3_600_000).toISOString() })
  );
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), {
      document: ownerDocument,
      HTMLIFrameElement: class {},
      location: { search: '' },
      setTimeout,
      localStorage,
      sessionStorage: memoryStorage()
    })
  );
  vi.stubGlobal('fetch', ports.key);
  ports.key.mockImplementation(async () => allowedKey());
  ports.cache.mockReturnValue({ items: [release] });
  ports.canAccess.mockResolvedValue(true);
  ports.hasPaid.mockResolvedValue(true);
  ports.readTrack.mockResolvedValue({ artist, active: true, requiredPersonhood: 0, accessMode: 1, pricePlanck: BigInt(release.priceWei) });
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  await act(async () => root.render(<Probe />));
  act(() => catalog.setSelectedTrackId(release.id));
});

afterEach(() => {
  act(() => {
    catalog.clearObjectUrls();
    root.unmount();
  });
  clearProductCdmHostSmokeEvents();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function beginPayment(emit = vi.fn(), playback?: { forRoomCapture: boolean; current: () => boolean }) {
  ports.canAccess.mockResolvedValueOnce(false);
  ports.hasPaid.mockResolvedValueOnce(false);
  let approve!: (value: string) => void;
  ports.pay.mockReturnValueOnce(
    new Promise(resolve => {
      approve = resolve;
    })
  );
  let pending!: Promise<void>;
  await act(async () => {
    pending = catalog.payForTrackAccess(catalog.catalogTracks[0], emit, undefined, undefined, false, playback);
  });
  expect(ports.pay).toHaveBeenCalledTimes(1);
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ title: 'Confirm in Polkadot App' }));
  return { approve, pending };
}

function allowedKey() {
  return Response.json({ access: 'allowed', playbackMode: 'full', runtime, contentKey: `0x${'07'.repeat(32)}` });
}

function holdNextKey() {
  let releaseKey!: (response: Response) => void;
  ports.key.mockReturnValueOnce(
    new Promise<Response>(resolve => {
      releaseKey = resolve;
    })
  );
  return releaseKey;
}

it('keeps the latest denial after an older selection of the same paid track returns a grant', async () => {
  vi.useFakeTimers();
  window.setTimeout = setTimeout;
  bind();
  const { approve, pending } = await beginPayment();
  await act(async () => {
    approve(proof);
    await pending;
  });
  const track = catalog.catalogTracks[0];
  const releaseKey = holdNextKey();
  let older!: ReturnType<typeof catalog.selectTrack>;
  await act(async () => {
    older = catalog.selectTrack(track);
  });
  expect(ports.key).toHaveBeenCalledTimes(2);
  ports.key.mockImplementation(async () => Response.json({ access: 'denied', reason: 'LISTENER_ACCESS_REQUIRED', message: 'Listening denied' }));
  await act(async () => {
    const current = catalog.selectTrack(track);
    await vi.advanceTimersByTimeAsync(3_200);
    await current;
  });
  const denied = readProductCdmHostSmokeEvents();
  expect(denied[0]).toMatchObject({ kind: 'payment', ok: true });
  expect(denied.filter(event => event.kind === 'access-readback')).toHaveLength(3);
  expect(denied[denied.length - 1]).toMatchObject({ phase: 'key-denied', contentHash: hash });
  await act(async () => {
    releaseKey(allowedKey());
    await older;
  });
  expect(readProductCdmHostSmokeEvents()).toEqual(denied);
  expect(backendKeyStatus()).toBe('error');
  expect(catalog.audioSource).toBeNull();
  expect(catalog.playbackFailure?.kind).toBe('access-not-confirmed');

  ports.key.mockResolvedValueOnce(allowedKey());
  await act(async () => {
    await catalog.selectTrack(track);
  });
  expect(readProductCdmHostSmokeEvents().slice(denied.length)).toEqual([
    expect.objectContaining({ kind: 'access-readback', contentHash: hash }),
    expect.objectContaining({ phase: 'key-allowed', contentHash: hash })
  ]);
  expect(backendKeyStatus()).toBe('ok');
  expect(catalog.audioSource).toBe('blob:synthetic');
  expect(ports.pay).toHaveBeenCalledTimes(1);
});

it.each(['cancel', 'skip', 'disconnect'])('ignores a late key after %s without discarding earlier reads', async action => {
  bind();
  const track = catalog.catalogTracks[0];
  const releaseKey = holdNextKey();
  let pending!: ReturnType<typeof catalog.selectTrack>;
  await act(async () => {
    pending = catalog.selectTrack(track);
  });
  expect(ports.key).toHaveBeenCalledTimes(1);
  const nextHash = `0x${'34'.repeat(32)}` as const;
  await act(async () => {
    if (action === 'cancel') catalog.cancelPlaybackPreparation();
    else if (action === 'disconnect') root.render(<Probe disconnected />);
    else await catalog.selectTrack({ ...track, id: `${runtime}:${nextHash}`, hash: nextHash });
  });
  await act(async () => {
    releaseKey(allowedKey());
    await pending;
  });
  expect(readProductCdmHostSmokeEvents()).toEqual([
    expect.objectContaining({ kind: 'access-readback', contentHash: hash }),
    ...(action === 'skip'
      ? [expect.objectContaining({ kind: 'access-readback', contentHash: nextHash }), expect.objectContaining({ phase: 'key-allowed', contentHash: nextHash })]
      : [])
  ]);
  expect(catalog.audioSource).toBe(action === 'skip' ? 'blob:synthetic' : null);
});

it('isolates a canceled Room preparation from the solo source and the next host request', async () => {
  vi.stubGlobal('ManagedMediaSource', { isTypeSupported: () => true });
  bind();
  const track = catalog.catalogTracks[0];
  await act(async () => {
    await catalog.selectTrack(track);
  });
  const releaseKey = holdNextKey();
  const owner = new AbortController();
  let pending!: ReturnType<typeof catalog.prepareCurrentTrackForRoom>;
  await act(async () => {
    pending = catalog.prepareCurrentTrackForRoom(track, owner.signal);
  });
  expect(ports.key).toHaveBeenCalledTimes(2);
  await act(async () => {
    owner.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await catalog.prepareCurrentTrackForRoom(track, new AbortController().signal);
    releaseKey(Response.json({ code: 'UNAVAILABLE' }, { status: 503 }));
  });
  expect(readProductCdmHostSmokeEvents()).toEqual([
    expect.objectContaining({ kind: 'access-readback' }),
    expect.objectContaining({ phase: 'key-allowed', purpose: 'individual' }),
    expect.objectContaining({ phase: 'key-allowed', purpose: 'room_host' })
  ]);
  expect(catalog.audioSource).toBe('blob:synthetic');
});

it.each([true, false])('keeps the receipt but cancels playback when the audience changes during a late read (was host %s)', async wasHosting => {
  bind();
  let active = true;
  const emit = vi.fn();
  const { approve, pending } = await beginPayment(emit, { forRoomCapture: wasHosting, current: () => active });
  let answer!: (allowed: boolean) => void;
  const read = new Promise<boolean>(resolve => {
    answer = resolve;
  });
  // The transaction's receipt is verified. Now delay only the follow-up
  // selection's entitlement read until this player has changed its audience.
  ports.canAccess.mockResolvedValueOnce(true).mockReturnValueOnce(read);
  await act(async () => {
    approve(proof);
  });
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
  expect(ports.canAccess).toHaveBeenCalledTimes(3);
  active = false;
  await act(async () => {
    answer(true);
    await pending;
  });
  expect(ports.pay).toHaveBeenCalledOnce();
  expect(ports.key).not.toHaveBeenCalled();
  expect(emit).not.toHaveBeenCalled();
  expect(catalog.audioSource).toBeNull();
  expect(catalog.audioSourcePending).toBe(false);
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
});

it.each(['solo', 'room', 'guest', 'another selection'] as const)('keeps the paid receipt in the intended audience (%s)', async destination => {
  bind();
  const emit = vi.fn();
  let active = true;
  const { approve, pending } = await beginPayment(emit, { forRoomCapture: destination === 'room', current: () => active });
  if (destination === 'guest') active = false;
  if (destination === 'another selection') {
    ports.canAccess.mockResolvedValueOnce(false);
    await act(async () => {
      await catalog.selectTrack(catalog.catalogTracks[0]);
    });
  }
  await act(async () => {
    approve(proof);
    await pending;
  });
  expect(ports.pay).toHaveBeenCalledOnce();
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
  const keys = readProductCdmHostSmokeEvents().filter(e => e.kind === 'key');
  if (destination === 'guest' || destination === 'another selection') {
    expect(ports.key).not.toHaveBeenCalled();
    expect(keys).toEqual([]);
    expect(catalog.audioSource).toBeNull();
  } else expect(keys).toEqual([expect.objectContaining({ purpose: destination === 'room' ? 'room_host' : 'individual' })]);
  expect(emit).toHaveBeenCalledTimes(destination === 'room' ? 2 : 0);
});

it.each(['same', 'reset', 'rebind', 'unbound'])('preserves a delayed payment receipt and automatic listening with a %s capture', async change => {
  if (change !== 'unbound') bind();
  const { approve, pending } = await beginPayment();
  if (change === 'reset') clearProductCdmHostSmokeEvents();
  if (change !== 'same') bind();
  await act(async () => {
    approve(proof);
    await pending;
  });
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
  expect(catalog.audioSource).toBe('blob:synthetic');
  expect(ports.key).toHaveBeenCalledTimes(1);
  expect(signMessage).not.toHaveBeenCalled();
  expect(readProductCdmHostSmokeEvents().map(event => event.kind)).toEqual(change === 'same' ? ['payment', 'access-readback', 'key'] : []);
});

it('retains the original capture across the preflight before the wallet is asked for approval', async () => {
  bind();
  let finish!: (value: boolean) => void;
  ports.hasPaid.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    })
  );
  ports.canAccess.mockResolvedValueOnce(false);
  ports.pay.mockResolvedValueOnce(proof);
  let pending!: Promise<void>;
  await act(async () => {
    pending = catalog.payForTrackAccess(catalog.catalogTracks[0]);
  });
  expect(ports.hasPaid).toHaveBeenCalledTimes(1);
  expect(ports.pay).not.toHaveBeenCalled();
  bind();
  await act(async () => {
    finish(false);
    await pending;
  });
  expect(ports.pay).toHaveBeenCalledTimes(1);
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
  expect(readProductCdmHostSmokeEvents()).toEqual([]);

  // A deliberate replay belongs to the new capture and only proves access.
  await act(async () => {
    await catalog.selectTrack(catalog.catalogTracks[0]);
  });
  expect(readProductCdmHostSmokeEvents().map(event => event.kind)).toEqual(['access-readback', 'key']);
  expect(ports.pay).toHaveBeenCalledTimes(1);
});

it.each([false, true])('keeps the failed verification receipt without moving it into a new capture (rebind %s)', async rebind => {
  vi.useFakeTimers();
  bind();
  const { approve, pending } = await beginPayment();
  ports.canAccess.mockResolvedValue(false);
  if (rebind) bind();
  await act(async () => {
    approve(proof);
    await vi.advanceTimersByTimeAsync(6_100);
    await pending;
  });
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'error', title: 'Listening access not verified', txHash: proof }));
  expect(ports.key).not.toHaveBeenCalled();
  expect(readProductCdmHostSmokeEvents()).toEqual(rebind ? [] : [expect.objectContaining({ kind: 'payment', ok: false })]);
});

it.each([false, true])('keeps the original failed read and credits only an explicit recovery for the same payment (rebind %s)', async rebind => {
  vi.useFakeTimers();
  window.setTimeout = setTimeout;
  bind();
  const { approve, pending } = await beginPayment();
  ports.canAccess.mockResolvedValue(false);
  await act(async () => {
    approve(proof);
    await vi.advanceTimersByTimeAsync(6100);
    await pending;
  });
  expect(readProductCdmHostSmokeEvents()).toEqual([expect.objectContaining({ kind: 'payment', ok: false })]);
  const check = feedback.mock.calls[feedback.mock.calls.length - 1]?.[0].recoveryAction;
  expect(check.label).toBe('Check access again');
  if (rebind) {
    clearProductCdmHostSmokeEvents();
    bind();
  }
  ports.canAccess.mockResolvedValue(true);
  await act(async () => {
    check.run();
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(ports.pay).toHaveBeenCalledTimes(1);
  expect(ports.confirm).toHaveBeenCalledTimes(1);
  const events = readProductCdmHostSmokeEvents();
  expect(backendKeyStatus()).toBe('ok');
  expect(events.filter(event => event.kind === 'payment')).toHaveLength(rebind ? 0 : 1);
  const checks = summarizeProductCdmHostSmokeChecks(smokeContext, events);
  expect(checks.find(check => check.id === 'payment-readback')?.tone).toBe(rebind ? 'unknown' : 'ok');
  expect(checks.find(check => check.id === 'host-approval')?.tone).not.toBe('ok');
  if (rebind) expect(JSON.stringify(events)).not.toContain(proof);
  else {
    expect(events[0]).toMatchObject({ kind: 'payment', ok: false });
    expect(events[1]).toMatchObject({ kind: 'access-readback', recoveredTxHash: proof });
  }
});

it.each([true, false])('keeps saved transaction recovery separate from a new payment (read only %s)', async readOnly => {
  const key = `dotify.support.v1:product-cdm:${deps.ethRpcUrl}:${listener}:${runtime}:${hash}`;
  window.localStorage.setItem(key, JSON.stringify({ version: 1, amountPlanck: release.priceWei, symbol: 'PAS', txHash: proof }));
  bind();
  ports.hasPaid.mockResolvedValueOnce(false);
  ports.canAccess.mockResolvedValueOnce(false);
  await act(async () => catalog.payForTrackAccess(catalog.catalogTracks[0], undefined, undefined, undefined, readOnly));
  expect(ports.pay).not.toHaveBeenCalled();
  expect(ports.confirm).toHaveBeenCalledTimes(readOnly ? 0 : 1);
  expect(feedback).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success', txHash: proof }));
  expect(readProductCdmHostSmokeEvents().map(event => event.kind)).toEqual(['access-readback', 'key']);
});

it.each(['policy', 'readback', 'key'])('does not reassign the selection when a capture changes during the %s request', async stage => {
  bind();
  let finish!: (value: unknown) => void;
  const delayed = new Promise(resolve => {
    finish = resolve;
  });
  const pendingRequest = stage === 'policy' ? ports.canAccess : stage === 'readback' ? ports.hasPaid : ports.key;
  pendingRequest.mockReturnValueOnce(delayed);
  let pending!: ReturnType<typeof catalog.selectTrack>;
  await act(async () => {
    pending = catalog.selectTrack(catalog.catalogTracks[0]);
  });
  expect(pendingRequest).toHaveBeenCalled();
  clearProductCdmHostSmokeEvents();
  bind();
  await act(async () => {
    finish(stage === 'key' ? allowedKey() : true);
    await pending;
  });
  expect(readProductCdmHostSmokeEvents()).toEqual([]);
  expect(catalog.audioSource).toBe('blob:synthetic');
});
