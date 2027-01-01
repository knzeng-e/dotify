import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiFeedbackProvider } from '../../app/providers/UiFeedbackProvider';
import { ProductCdmHostSmokeEvidencePanel } from '../../components/ProductCdmHostSmokeEvidencePanel';
import {
  PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY,
  appendProductCdmHostSmokeEvent,
  bindProductCdmHostSmokeCandidate,
  buildProductCdmHostSmokeEvidence,
  captureProductCdmHostSmokeCandidate,
  clearProductCdmHostSmokeEvents,
  getProductCdmHostSmokeSession,
  getProductCdmHostSmokeSessionCandidate,
  isCurrentProductCdmObservation,
  normalizeProductHostKeySmokeDetail,
  productCdmHostApprovalObserved,
  readProductCdmHostSmokeEvents,
  recordProductCdmHostSmokeEvent,
  serializeProductCdmHostSmokeEvidence,
  startProductCdmObservation,
  type ProductCdmHostSmokeContext,
  type ProductCdmHostSmokeEvent
} from './productCdmHostSmokeEvidence';
import type { HostSoftwareObservation } from './productHostInfo';

const ADDRESS = '0x1111111111111111111111111111111111111111' as const;
const RUNTIME = '0x2222222222222222222222222222222222222222' as const;
const PRODUCT_PUBLIC_KEY = `0x${'33'.repeat(32)}` as const;
const CONTENT_HASH = `0x${'ab'.repeat(32)}` as const;
const TX_HASH = `0x${'cd'.repeat(32)}` as const;
const CONTENT_KEY = `0x${'ef'.repeat(32)}` as const;
const PRODUCT_SIGNATURE = `0x${'44'.repeat(64)}` as const;
const BUILD_SHA = '1234567890abcdef1234567890abcdef12345678';
const DEPLOYED_CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';
const OTHER_DEPLOYED_CID = 'QmYwAPJzv5CZsnAzt8auVZRnGi2C19Rhdm9zYgC5xA7a7H';
const desktop = { status: 'reported', platform: 'Desktop', name: 'Test Host', version: '1.2.3', runtimeVersion: '0.31.0' } as const;
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function memoryStorage(entries: Array<[string, string]> = []) {
  const store = new Map(entries);
  return {
    store,
    storage: {
      getItem: vi.fn((key: string) => store.get(key) ?? null),
      setItem: vi.fn((key: string, value: string) => {
        store.set(key, value);
      }),
      removeItem: vi.fn((key: string) => {
        store.delete(key);
      })
    }
  };
}

function smokeContext(overrides: Partial<ProductCdmHostSmokeContext> = {}): ProductCdmHostSmokeContext {
  return {
    buildSha: BUILD_SHA,
    productAppVersion: '[0, 1, 20]',
    deployedCid: DEPLOYED_CID,
    productId: 'dotify-test01.dot',
    publicAppUrl: 'https://dotify-test01.dev-dot.li',
    cdmRegistry: '0x05662b3dbd5dd9f2ff92d67630477e84b0b37c1f',
    productHostMode: 'required',
    productHostStatus: 'available',
    runtimeAdapterKind: 'product-cdm',
    walletMethod: 'product-host',
    listenerAddress: ADDRESS,
    substrateAddress: '5ProductAccount',
    productPublicKey: PRODUCT_PUBLIC_KEY,
    expectedChainId: 420420417,
    apiConfigured: true,
    ...overrides
  };
}

function completeEvents(): ProductCdmHostSmokeEvent[] {
  return [
    {
      kind: 'payment',
      txHash: TX_HASH,
      runtimeAddress: RUNTIME,
      contentHash: CONTENT_HASH,
      listenerAddress: ADDRESS,
      amountPlanck: '250000000000',
      hasPaid: true,
      canAccess: true,
      attempts: 2,
      ok: true,
      error: null,
      timestamp: 2_000
    },
    { kind: 'operator-observation', observation: 'host-approval-explicit', ok: true, timestamp: 2_100 },
    {
      kind: 'key',
      phase: 'session-created',
      path: 'session',
      signatureScheme: 'product-sr25519-v1',
      address: ADDRESS,
      productPublicKey: PRODUCT_PUBLIC_KEY,
      chainId: 420420417,
      timestamp: 2_500
    },
    {
      kind: 'key',
      phase: 'key-allowed',
      path: 'session',
      signatureScheme: 'product-sr25519-v1',
      address: ADDRESS,
      productPublicKey: PRODUCT_PUBLIC_KEY,
      chainId: 420420417,
      purpose: 'individual',
      contentHash: CONTENT_HASH,
      access: 'allowed',
      playbackMode: 'full',
      runtime: RUNTIME,
      timestamp: 3_000
    }
  ];
}

describe('product CDM host smoke evidence', () => {
  it('summarizes a complete Product host payment and key-release smoke', () => {
    const { storage } = memoryStorage();
    const session = bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), completeEvents(), new Date('2026-09-03T10:00:00.000Z'), session?.candidate);

    expect(evidence.summary).toEqual({ tone: 'ok', label: 'Evidence complete', problemCount: 0 });
    expect(evidence.schemaVersion).toBe(2);
    expect(evidence.candidate).toEqual({ gitSha: BUILD_SHA, productAppVersion: '[0, 1, 20]', deployedCid: DEPLOYED_CID });
    expect(evidence.checks.map(check => [check.id, check.tone])).toEqual([
      ['candidate-identity', 'ok'],
      ['product-account', 'ok'],
      ['product-cdm-adapter', 'ok'],
      ['host-approval', 'ok'],
      ['native-value', 'ok'],
      ['payment-readback', 'ok'],
      ['access-readback', 'ok'],
      ['backend-key', 'ok'],
      ['same-identity', 'ok'],
      ['host-software', 'ok']
    ]);
    expect(evidence.events).toHaveLength(4);
  });

  it.each([
    ['Desktop', 'product-desktop'],
    ['Web', 'product-web-gateway']
  ] as const)('binds only the public surface and version reported by %s before capture', async (platform, surface) => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', 'true');
    const { storage, store } = memoryStorage();
    const read = vi.fn(async () => ({ ...desktop, platform, name: 'PRIVATE', extraField: 'PRIVATE' }));
    const controller = new AbortController();
    await captureProductCdmHostSmokeCandidate(smokeContext(), controller.signal, storage, read);
    expect(read).toHaveBeenCalledExactlyOnceWith(controller.signal);
    const candidate = getProductCdmHostSmokeSessionCandidate(storage);
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), completeEvents(), new Date(), candidate);
    expect(evidence).toMatchObject({ hostSurface: surface, hostVersion: '1.2.3', summary: { tone: 'ok' } });
    expect(serializeProductCdmHostSmokeEvidence(evidence)).not.toContain('PRIVATE');
    expect(store.get(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY)).not.toContain('PRIVATE');
    for (const context of [smokeContext({ productHostStatus: 'unavailable' }), smokeContext({ deployedCid: OTHER_DEPLOYED_CID })]) {
      expect(buildProductCdmHostSmokeEvidence(context, completeEvents(), new Date(), candidate).hostSurface).toBeNull();
    }
  });

  it('keeps unavailable, unrecognized, mobile and legacy captures unattributed', () => {
    const reports: (HostSoftwareObservation | null)[] = [
      null,
      { status: 'timeout' },
      { status: 'unavailable' },
      { ...desktop, platform: 'Ios' },
      { ...desktop, platform: 'Android' },
      { ...desktop, platform: 'Unknown' },
      { ...desktop, platform: 'Cli' },
      { ...desktop, version: 'unknown' }
    ];
    for (const report of reports) {
      const { storage } = memoryStorage();
      const session = bindProductCdmHostSmokeCandidate(smokeContext(), storage, report);
      const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), completeEvents(), new Date(), session?.candidate);
      expect(evidence).toMatchObject({ hostSurface: null, hostVersion: null, summary: { tone: 'warning' } });
    }
  });

  it('shows the bound Host version in the panel and withdraws it when the Host disconnects', () => {
    const { storage } = memoryStorage();
    vi.stubGlobal('window', { sessionStorage: storage });
    bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    const render = (productHostStatus: string) => {
      const context = smokeContext({ deployedCid: null, productHostStatus });
      return renderToStaticMarkup(createElement(UiFeedbackProvider, { children: createElement(ProductCdmHostSmokeEvidencePanel, { context }) }));
    };
    expect(render('available')).toContain('Use Product Desktop and version 1.2.3 for the Room check.');
    expect(render('unavailable')).toContain('This capture cannot verify a Product Desktop or Web journey.');
  });

  it('only accepts the last explicit mark after the latest payment, allowing equal clock readings', () => {
    const [payment, mark] = completeEvents();
    if (payment.kind !== 'payment' || mark.kind !== 'operator-observation') throw new Error('Expected payment and approval fixtures');
    const withdrawn = { ...mark, ok: false };
    const second = { ...payment, timestamp: 2_500 };
    for (const events of [
      [mark],
      [mark, payment],
      [payment, { ...mark, timestamp: 1_999 }],
      [payment, { ...mark, timestamp: Number.POSITIVE_INFINITY }],
      [payment, mark, withdrawn],
      [payment, mark, second]
    ]) {
      expect(productCdmHostApprovalObserved(events)).toBe(false);
      expect(buildProductCdmHostSmokeEvidence(smokeContext(), events).checks.find(check => check.id === 'host-approval')?.tone).toBe('unknown');
    }
    expect(productCdmHostApprovalObserved([payment, mark, withdrawn, mark])).toBe(true);
    expect(productCdmHostApprovalObserved([payment, mark, second, { ...mark, timestamp: second.timestamp }])).toBe(true);
  });

  it('requires a new Host check after reload with the same storage and only restores matching events', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', 'true');
    const { storage, store } = memoryStorage();
    const [payment, mark] = completeEvents();
    const first = bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop)!;
    recordProductCdmHostSmokeEvent(payment, storage);
    const saved = store.get(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY);
    const read = vi.fn(async (): Promise<HostSoftwareObservation> => desktop);
    vi.resetModules();
    const fresh = await import('./productCdmHostSmokeEvidence');
    expect(fresh.getSavedProductCdmDeploymentCid(storage)).toBe(DEPLOYED_CID);
    expect(fresh.getProductCdmHostSmokeSession(storage)).toBeNull();
    expect(fresh.getProductCdmHostSmokeSessionCandidate(storage)).toBeNull();
    expect(fresh.readProductCdmHostSmokeEvents(storage)).toEqual([]);
    expect(fresh.recordProductCdmHostSmokeEvent(mark, storage)).toEqual([]);
    expect(fresh.startProductCdmObservation(storage)).toBeNull();
    expect(fresh.buildProductCdmHostSmokeEvidence(smokeContext(), [payment], new Date(), first.candidate).hostSurface).toBeNull();
    expect(read).not.toHaveBeenCalled();
    const bind = () => fresh.captureProductCdmHostSmokeCandidate(smokeContext(), new AbortController().signal, storage, read);
    read.mockResolvedValueOnce({ status: 'unavailable' });
    expect(await bind()).toBeNull();
    expect(fresh.recordProductCdmHostSmokeEvent(mark, storage)).toEqual([]);
    expect(store.get(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY)).toBe(saved);
    expect(await bind()).toMatchObject({ startedAt: first.startedAt, events: [payment] });
    expect(fresh.recordProductCdmHostSmokeEvent(mark, storage)).toEqual([payment, mark]);
    read.mockResolvedValueOnce({ ...desktop, platform: 'Web' });
    expect(await bind()).toMatchObject({ candidate: { host: { surface: 'product-web-gateway' } }, events: [] });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('suspends on browser Back and keeps the saved CID as a prefill without enabling exports', () => {
    const { storage } = memoryStorage();
    const page = Object.assign(new EventTarget(), { sessionStorage: storage });
    vi.stubGlobal('window', page);
    const context = smokeContext({ deployedCid: null });
    const render = () => renderToStaticMarkup(createElement(UiFeedbackProvider, { children: createElement(ProductCdmHostSmokeEvidencePanel, { context }) }));
    bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    const token = startProductCdmObservation();
    const [payment, mark] = completeEvents();
    recordProductCdmHostSmokeEvent(payment);
    recordProductCdmHostSmokeEvent(mark);
    expect(render()).toMatch(/type="checkbox" checked=""/);
    recordProductCdmHostSmokeEvent(payment);
    expect(render()).not.toContain('checked=""');
    page.dispatchEvent(new Event('pagehide'));
    page.dispatchEvent(new Event('pageshow'));
    expect(isCurrentProductCdmObservation(token)).toBe(false);
    expect(recordProductCdmHostSmokeEvent(mark)).toEqual([]);
    const html = render();
    expect(html).toContain(DEPLOYED_CID);
    expect(html).toContain('Start capture');
    expect(html).toContain('Stop and clear this tab’s capture');
    expect(html).toContain(
      'This tab keeps the last 40 events linking accounts and tracks. A different deployment, Host or version replaces saved events. Keep exports private.'
    );
    expect(html.indexOf('last 40 events')).toBeLessThan(html.indexOf('Start capture'));
    expect(html).toContain('Check existing access first. Any new payment needs separate approval. Never pay again to fill a gap in the report.');
    expect(html).toContain('I saw the Host request approval for the latest payment');
    expect(html).not.toContain('version 1.2.3');
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
    expect(bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop)?.events).toEqual([payment, mark, payment]);
  });

  it('expires outstanding observations on bind, reset, and lost storage, with no writes during a pending bind', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', 'true');
    const { storage, store } = memoryStorage();
    const [payment] = completeEvents();
    const bind = () => bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    bind();
    const first = startProductCdmObservation(storage);
    expect(isCurrentProductCdmObservation(null, storage)).toBe(false);
    recordProductCdmHostSmokeEvent(payment, storage);
    expect(isCurrentProductCdmObservation(first, storage)).toBe(true);
    const pending = captureProductCdmHostSmokeCandidate(smokeContext(), new AbortController().signal, storage, async () => desktop);
    expect(isCurrentProductCdmObservation(first, storage)).toBe(false);
    expect(recordProductCdmHostSmokeEvent(payment, storage)).toEqual([]);
    expect((await pending)?.events).toEqual([payment]);
    expect(isCurrentProductCdmObservation(first, storage)).toBe(false);
    const second = startProductCdmObservation(storage);
    const saved = store.get(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY)!;
    store.clear();
    expect(isCurrentProductCdmObservation(second, storage)).toBe(false);
    store.set(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY, saved);
    expect(startProductCdmObservation(storage)).toBeNull();
    bind();
    const next = startProductCdmObservation(storage);
    expect(clearProductCdmHostSmokeEvents(storage)).toBe(true);
    expect(isCurrentProductCdmObservation(next, storage)).toBe(false);
    const stale = captureProductCdmHostSmokeCandidate(smokeContext(), new AbortController().signal, storage, async () => desktop);
    clearProductCdmHostSmokeEvents(storage);
    expect(await stale).toBeNull();
    expect(store.size).toBe(0);
  });

  it('stops collecting when persistence or reset fails and cannot restore a stale approval', () => {
    const { storage } = memoryStorage();
    const bind = () => bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    const [payment, mark] = completeEvents();
    const denied = () => {
      throw new Error('storage denied');
    };
    storage.setItem.mockImplementationOnce(denied);
    expect(bind()).toBeNull();
    expect(startProductCdmObservation(storage)).toBeNull();
    bind();
    recordProductCdmHostSmokeEvent(payment, storage);
    recordProductCdmHostSmokeEvent(mark, storage);
    storage.getItem.mockImplementationOnce(denied);
    expect(bind()).toBeNull();
    expect(startProductCdmObservation(storage)).toBeNull();
    expect(bind()?.events).toEqual([payment, mark]);
    storage.setItem.mockImplementationOnce(denied);
    expect(recordProductCdmHostSmokeEvent(payment, storage)).toEqual([]);
    expect(getProductCdmHostSmokeSession(storage)).toBeNull();
    expect(bind()?.events).toEqual([]);
    recordProductCdmHostSmokeEvent(payment, storage);
    storage.removeItem.mockImplementationOnce(denied);
    expect(clearProductCdmHostSmokeEvents(storage)).toBe(false);
    expect(getProductCdmHostSmokeSession(storage)).toBeNull();
    expect(bind()?.events).toEqual([]);
  });

  it('does not query or attribute a non-Product, unverified or simulated build', async () => {
    const read = vi.fn(async () => desktop);
    for (const [prod, clean, context] of [
      [false, 'true', smokeContext()],
      [true, 'false', smokeContext()],
      [true, 'true', smokeContext({ productHostMode: 'off' })],
      [true, 'true', smokeContext({ productHostStatus: 'unavailable' })],
      [true, 'true', smokeContext({ runtimeAdapterKind: 'viem' })]
    ] as const) {
      vi.stubEnv('PROD', prod);
      vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', clean);
      const session = await captureProductCdmHostSmokeCandidate(context, new AbortController().signal, memoryStorage().storage, read);
      expect(session?.candidate.host).toBeUndefined();
    }
    vi.stubEnv('VITE_E2E_READINESS_PANEL', 'true');
    const simulated = await captureProductCdmHostSmokeCandidate(smokeContext(), new AbortController().signal, memoryStorage().storage, read);
    expect(simulated?.candidate.host).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('cannot attach a new software report to an earlier payment when binding the same deployment', () => {
    const { storage } = memoryStorage();
    const context = smokeContext();
    const event = completeEvents()[0];
    bindProductCdmHostSmokeCandidate(context, storage);
    recordProductCdmHostSmokeEvent(event, storage);
    expect(bindProductCdmHostSmokeCandidate(context, storage, desktop)?.events).toEqual([]);
    recordProductCdmHostSmokeEvent(event, storage);
    expect(bindProductCdmHostSmokeCandidate(context, storage, desktop)?.events).toEqual([event]);
    expect(bindProductCdmHostSmokeCandidate(context, storage, { ...desktop, version: '1.2.4' })?.events).toEqual([]);
    recordProductCdmHostSmokeEvent(event, storage);
    expect(bindProductCdmHostSmokeCandidate(context, storage, { ...desktop, version: '1.2.4', platform: 'Web' })?.events).toEqual([]);
  });

  it('discards a late Host reply after cancellation without overwriting a newer bind', async () => {
    vi.stubEnv('PROD', true);
    vi.stubEnv('VITE_DOTIFY_BUILD_CLEAN', 'true');
    const { storage } = memoryStorage();
    const controller = new AbortController();
    let reply!: (report: HostSoftwareObservation) => void;
    const delayed = new Promise<HostSoftwareObservation>(resolve => {
      reply = resolve;
    });
    const old = captureProductCdmHostSmokeCandidate(smokeContext(), controller.signal, storage, () => delayed);
    controller.abort();
    const next = bindProductCdmHostSmokeCandidate(smokeContext({ deployedCid: OTHER_DEPLOYED_CID }), storage, { ...desktop, platform: 'Web' });
    reply(desktop);
    expect(await old).toBeNull();
    expect(getProductCdmHostSmokeSessionCandidate(storage)).toEqual(next?.candidate);
  });

  it('keeps candidate evidence pending until a valid deployment CID is supplied', () => {
    const missing = buildProductCdmHostSmokeEvidence(smokeContext({ deployedCid: null }), completeEvents());
    const invalid = buildProductCdmHostSmokeEvidence(smokeContext({ deployedCid: 'bafy0000000000000000' }), completeEvents());

    expect(missing.checks.find(check => check.id === 'candidate-identity')?.tone).toBe('unknown');
    expect(invalid.checks.find(check => check.id === 'candidate-identity')?.tone).toBe('error');
  });

  it('exports existing paid access without claiming a new payment or approval', () => {
    const events: ProductCdmHostSmokeEvent[] = [
      {
        kind: 'access-readback',
        runtimeAddress: RUNTIME,
        contentHash: CONTENT_HASH,
        listenerAddress: ADDRESS,
        chainId: 420420417,
        hasPaid: true,
        canAccess: true,
        timestamp: 2_000
      },
      completeEvents()[3]
    ];
    const { storage } = memoryStorage();
    bindProductCdmHostSmokeCandidate(smokeContext(), storage);
    for (const event of events) recordProductCdmHostSmokeEvent(event, storage);
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), readProductCdmHostSmokeEvents(storage));
    expect(evidence.summary.tone).toBe('warning');
    for (const id of ['access-readback', 'backend-key', 'same-identity']) {
      expect(evidence.checks.find(check => check.id === id)?.tone).toBe('ok');
    }
    for (const id of ['host-approval', 'native-value', 'payment-readback']) {
      expect(evidence.checks.find(check => check.id === id)?.tone).toBe('unknown');
    }
    expect(serializeProductCdmHostSmokeEvidence(evidence)).not.toContain('txHash');
  });

  it('does not pair a captured payment with access and a key for another release', () => {
    const events = completeEvents();
    events.splice(3, 0, {
      kind: 'access-readback',
      runtimeAddress: RUNTIME,
      contentHash: TX_HASH,
      listenerAddress: ADDRESS,
      chainId: 420420417,
      hasPaid: true,
      canAccess: true,
      timestamp: 2_800
    });
    const key = events[4];
    if (key.kind !== 'key') throw new Error('Expected key fixture');
    key.contentHash = TX_HASH;
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), events);
    expect(evidence.checks.find(check => check.id === 'backend-key')?.tone).toBe('warning');
  });

  it('rejects a matching key delivered before the payment in the capture sequence', () => {
    const [payment, mark, session, key] = completeEvents();
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), [session, key, payment, mark]);
    expect(evidence.checks.find(item => item.id === 'backend-key')?.tone).not.toBe('ok');
  });

  it.each(['key-denied', 'key-error'] as const)('keeps %s visible until the paid track gets another valid key', phase => {
    const events = completeEvents();
    const [, , session, allowed] = events;
    if (session.kind !== 'key' || allowed.kind !== 'key') throw new Error('Expected key fixtures');
    const candidate = bindProductCdmHostSmokeCandidate(smokeContext(), memoryStorage().storage, desktop)?.candidate;
    // Neither a denial nor an HTTP error includes a runtime.
    const failed = { ...session, phase, contentHash: `0x${'AB'.repeat(32)}` as const, timestamp: 3_100 };
    const renewed = { ...session, timestamp: 3_200 };
    const otherTrack = { ...allowed, contentHash: TX_HASH, timestamp: 3_200 };
    for (const next of [renewed, otherTrack]) {
      const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), [...events, failed, next], new Date(), candidate);
      expect(evidence.checks.find(check => check.id === 'backend-key')).toMatchObject({ tone: 'error', detail: phase });
      expect(evidence.summary.tone).toBe('error');
    }
    const recovered = [...events, failed, renewed, { ...allowed, timestamp: 3_300 }, { ...failed, contentHash: TX_HASH, timestamp: 3_400 }];
    expect(buildProductCdmHostSmokeEvidence(smokeContext(), recovered, new Date(), candidate).summary.tone).toBe('ok');
  });

  it('does not fall back to an older success when the latest allowance has a stale time or wrong runtime', () => {
    const events = completeEvents();
    const allowed = events[3];
    if (allowed.kind !== 'key') throw new Error('Expected key fixture');
    for (const next of [
      { ...allowed, timestamp: 1_999 },
      { ...allowed, runtime: ADDRESS, timestamp: 3_100 }
    ]) {
      const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), [...events, next]);
      expect(evidence.checks.find(check => check.id === 'backend-key')?.tone).toBe('warning');
    }
  });

  it.each([
    { runtime: ADDRESS },
    { contentHash: TX_HASH },
    { address: RUNTIME },
    { productPublicKey: TX_HASH },
    { chainId: 1 },
    { timestamp: 1_000 },
    { access: 'denied' as const },
    { playbackMode: undefined }
  ])('does not accept an unrelated or earlier key release: %j', patch => {
    const events = completeEvents();
    events[3] = { ...events[3], ...patch } as ProductCdmHostSmokeEvent;
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), events);
    expect(evidence.checks.find(check => check.id === 'backend-key')?.tone).not.toBe('ok');
    expect(evidence.summary.tone).not.toBe('ok');
  });

  it.each([
    [false, true],
    [true, false],
    [null, null]
  ] as const)('does not turn an unpaid, denied or failed read into paid access (%s, %s)', (hasPaid, canAccess) => {
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), [
      {
        kind: 'access-readback',
        runtimeAddress: RUNTIME,
        contentHash: CONTENT_HASH,
        listenerAddress: ADDRESS,
        chainId: 420420417,
        hasPaid,
        canAccess,
        timestamp: 2_000
      }
    ]);
    expect(evidence.checks.find(check => check.id === 'access-readback')?.tone).toBe('warning');
  });

  it('rejects a stored key path outside the session and per-request enum before export', () => {
    const { storage } = memoryStorage();
    const bind = () => bindProductCdmHostSmokeCandidate(smokeContext(), storage, desktop);
    const events = completeEvents();
    expect(normalizeProductHostKeySmokeDetail({ ...events[3], path: 'per-request' })?.path).toBe('per-request');
    const malformed = { ...events[3], path: 'private-token' };
    expect(normalizeProductHostKeySmokeDetail(malformed)).toBeNull();
    storage.setItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY, JSON.stringify({ ...bind(), events: [...events, malformed] }));
    const rebound = bind();
    expect(rebound?.events).toEqual([]);
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), readProductCdmHostSmokeEvents(storage), new Date(), rebound?.candidate);
    expect(serializeProductCdmHostSmokeEvidence(evidence)).not.toContain('private-token');
  });

  it('normalizes Product key events by allowlist so secrets are not persisted', () => {
    const detail = normalizeProductHostKeySmokeDetail({
      phase: 'key-allowed',
      path: 'session',
      signatureScheme: 'product-sr25519-v1',
      address: ADDRESS,
      productPublicKey: PRODUCT_PUBLIC_KEY,
      chainId: 420420417,
      purpose: 'individual',
      contentHash: CONTENT_HASH,
      access: 'allowed',
      playbackMode: 'full',
      runtime: RUNTIME,
      signature: PRODUCT_SIGNATURE,
      sessionToken: 'product-session-token',
      contentKey: CONTENT_KEY,
      nonce: 'n'.repeat(64),
      timestamp: 3_000
    });

    expect(detail).toEqual({
      phase: 'key-allowed',
      path: 'session',
      signatureScheme: 'product-sr25519-v1',
      address: ADDRESS,
      productPublicKey: PRODUCT_PUBLIC_KEY,
      chainId: 420420417,
      purpose: 'individual',
      contentHash: CONTENT_HASH,
      access: 'allowed',
      playbackMode: 'full',
      runtime: RUNTIME,
      status: undefined,
      code: undefined,
      error: null,
      timestamp: 3_000
    });

    const serialized = JSON.stringify(detail);
    expect(serialized).not.toContain(PRODUCT_SIGNATURE);
    expect(serialized).not.toContain('product-session-token');
    expect(serialized).not.toContain(CONTENT_KEY);
    expect(serialized).not.toContain('n'.repeat(64));
  });

  it('serializes evidence without content keys, signatures, nonces, or session tokens', () => {
    const evidence = buildProductCdmHostSmokeEvidence(smokeContext(), completeEvents(), new Date('2026-09-03T10:00:00.000Z'));
    const serialized = serializeProductCdmHostSmokeEvidence(evidence);

    expect(serialized).toContain('"amountPlanck": "250000000000"');
    expect(serialized).toContain(PRODUCT_PUBLIC_KEY);
    expect(serialized).not.toContain(PRODUCT_SIGNATURE);
    expect(serialized).not.toContain(CONTENT_KEY);
    expect(serialized).not.toContain('product-session-token');
    expect(serialized).not.toContain('"nonce"');
  });

  it('keeps only the most recent stored events', () => {
    const event = completeEvents()[0];
    const events = Array.from({ length: 5 }, (_, index) => ({ ...event, timestamp: index }));

    expect(appendProductCdmHostSmokeEvent(events, { ...event, timestamp: 5 }, 3).map(item => item.timestamp)).toEqual([3, 4, 5]);
  });

  it('records events only inside a candidate-bound smoke session', () => {
    const { storage, store } = memoryStorage();
    const [event] = completeEvents();

    expect(recordProductCdmHostSmokeEvent(event, storage)).toEqual([]);
    const session = bindProductCdmHostSmokeCandidate(smokeContext(), storage);
    expect(session?.events).toEqual([]);
    expect(recordProductCdmHostSmokeEvent(event, storage)).toEqual([event]);
    expect(readProductCdmHostSmokeEvents(storage)).toEqual([event]);
    expect(JSON.parse(store.get(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY) ?? '{}')).toEqual({
      schemaVersion: 2,
      startedAt: expect.any(String),
      candidate: { gitSha: BUILD_SHA, productAppVersion: '[0, 1, 20]', deployedCid: DEPLOYED_CID },
      events: [event]
    });
  });

  it('clears captured events when the deployment CID changes and ignores legacy storage', () => {
    const legacy = JSON.stringify(completeEvents());
    const { storage } = memoryStorage([[PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY, legacy]]);
    expect(readProductCdmHostSmokeEvents(storage)).toEqual([]);

    bindProductCdmHostSmokeCandidate(smokeContext(), storage);
    recordProductCdmHostSmokeEvent(completeEvents()[0], storage);
    const rebound = bindProductCdmHostSmokeCandidate(smokeContext({ deployedCid: OTHER_DEPLOYED_CID }), storage);

    expect(rebound?.events).toEqual([]);
    expect(getProductCdmHostSmokeSessionCandidate(storage)?.deployedCid).toBe(OTHER_DEPLOYED_CID);
    expect(readProductCdmHostSmokeEvents(storage)).toEqual([]);
  });
});
