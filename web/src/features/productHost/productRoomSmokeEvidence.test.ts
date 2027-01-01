import { act, Children, createElement, isValidElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiFeedbackProvider, useUiFeedback } from '../../app/providers/UiFeedbackProvider';
import { ProductRoomSmokeEvidencePanel } from '../../components/ProductRoomSmokeEvidencePanel';
import {
  clearRoomQualityTelemetry,
  installRoomQualityTelemetry,
  publishRoomQualityMetric,
  type RoomQualityMetric,
  type RoomQualityTelemetrySnapshot
} from '../rooms/roomQualityTelemetry';
import {
  bindCurrentProductRoom,
  bindProductRoomSmokeCandidate,
  buildProductRoomSmokeEvidence,
  captureProductRoomSmoke,
  clearProductRoomSmokeDraft,
  PRODUCT_ROOM_SMOKE_STORAGE_KEY,
  productRoomSmokeComplete,
  readProductRoomSmokeDraft,
  updateProductRoomSmokeDraft,
  type ProductRoomSmokeContext,
  type ProductRoomSmokeDraft
} from './productRoomSmokeEvidence';

const SHA = '1234567890abcdef1234567890abcdef12345678';
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';
const OTHER_CID = 'QmYwAPJzv5CZsnAzt8auVZRnGi2C19Rhdm9zYgC5xA7a7H';
const guestA = { peerId: 'synthetic-peer-A', connection: { active: true } };
const guestB = { peerId: 'synthetic-peer-B', connection: { active: true } };

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key)
  };
}

function context(patch: Partial<ProductRoomSmokeContext> = {}): ProductRoomSmokeContext {
  return {
    buildSha: SHA,
    productAppVersion: '[0, 1, 25]',
    productId: 'dotify-test01.dot',
    publicAppUrl: 'https://dotify-test01.dev-dot.li',
    productHostStatus: 'available',
    hostOrigin: 'polkadot://dotify-test01.dot',
    mode: 'host',
    roomId: 'BAND42',
    sessionLink: 'https://dotify-test01.dev-dot.li/#/rooms/BAND42',
    listenerCount: 1,
    liveGuest: guestA,
    localStreamReady: true,
    ...patch
  };
}

function snapshot(): RoomQualityTelemetrySnapshot {
  return {
    latestJoinToConnectedMs: null,
    latestRemoteAudioMs: null,
    relayConnectionCount: 0,
    events: [
      { phase: 'room-created', role: 'host', roomId: 'BAND42', timestamp: 1_100 },
      { phase: 'stream-ready', role: 'host', roomId: 'BAND42', timestamp: 1_200 },
      { phase: 'peer-connected', role: 'host', roomId: 'BAND42', timestamp: 1_300, listenerCount: 1, peerId: guestA.peerId }
    ]
  };
}

function observedRoom(storage = memoryStorage(), startedAt = 1_000) {
  bindProductRoomSmokeCandidate(context(), CID, storage, new Date(startedAt));
  bindCurrentProductRoom('BAND42', storage);
  updateProductRoomSmokeDraft({ hostSurface: 'product-desktop', hostVersion: '0.1.0', guestOrigin: 'https://muzinga.netlify.app' }, storage);
  return updateProductRoomSmokeDraft({ hostSharedCanonicalUrl: true }, storage)!;
}

function confirmGuest(host: ProductRoomSmokeContext, draft: ProductRoomSmokeDraft, telemetry: RoomQualityTelemetrySnapshot) {
  const { guest } = captureProductRoomSmoke(host, draft, telemetry, null);
  if (!guest) throw new Error('Expected one live guest');
  return { ...guest, guestWalletlessObserved: true, guestHeardAudio: true, guestInSync: true };
}

// Exercise the real panel and its handlers in the Node test environment.
function roomPanel() {
  const storage = memoryStorage();
  observedRoom(storage);
  const writeText = vi.fn(async (_text: string) => {});
  const ownerDocument = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { sessionStorage: storage, document: ownerDocument, HTMLIFrameElement: class {} }));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  const detachTelemetry = installRoomQualityTelemetry();
  type Input = {
    type: string;
    checked: boolean;
    disabled: boolean;
    onChange: (event: { currentTarget: { value?: string; checked?: boolean } }) => void;
  };
  let field: Input;
  let notice: string | undefined;
  let complete = false;
  const checks: Input[] = [];
  const consentBefore: number[] = [];
  const buttons = new Map<string, () => void>();

  function inspect(children: ReactNode) {
    Children.forEach(children, child => {
      if (child === 'Evidence complete') complete = true;
      if (typeof child === 'string' && child.includes('With the guest’s consent')) consentBefore.push(checks.length);
      if (!isValidElement<Input & { id?: string; children?: ReactNode; onClick: () => void }>(child)) return;
      if (child.props.id === 'product-room-guest-origin') field = child.props;
      if (child.props.type === 'checkbox') checks.push(child.props);
      if (child.type === 'button') {
        for (const text of Children.toArray(child.props.children)) if (typeof text === 'string') buttons.set(text, child.props.onClick);
      }
      inspect(child.props.children);
    });
  }
  function Probe({ host }: { host: ProductRoomSmokeContext }) {
    const { notices } = useUiFeedback();
    notice = notices[notices.length - 1]?.message;
    complete = false;
    checks.length = 0;
    consentBefore.length = 0;
    buttons.clear();
    inspect(ProductRoomSmokeEvidencePanel({ context: host }));
    return null;
  }

  const toggle = (index: number, checked = true) => act(() => checks[index].onChange({ currentTarget: { checked } }));
  const click = (button: string) => act(async () => buttons.get(button)!());
  return {
    storage,
    writeText,
    ownerDocument,
    consentBefore,
    get field() {
      return field;
    },
    get notice() {
      return notice;
    },
    get complete() {
      return complete;
    },
    get guestChecks() {
      return checks.slice(1).map(({ checked, disabled }) => ({ checked, disabled }));
    },
    render: (host = context()) => act(() => root.render(createElement(UiFeedbackProvider, { children: createElement(Probe, { host }) }))),
    hide: () => act(() => root.render(null)),
    emit: (...events: RoomQualityMetric[]) =>
      act(() => {
        for (const event of events) publishRoomQualityMetric(event);
      }),
    edit: (value: string) => act(() => field.onChange({ currentTarget: { value } })),
    toggle,
    click,
    confirm: () => {
      for (const index of [1, 2, 3]) toggle(index);
    },
    copy: async () => {
      await click('Copy JSON');
      const json = writeText.mock.calls[writeText.mock.calls.length - 1][0];
      expect(json).not.toMatch(/peerId|synthetic-peer|connectedEvent|private/);
      return JSON.parse(json);
    },
    close: () => {
      act(() => root.unmount());
      detachTelemetry();
    }
  };
}

afterEach(() => {
  clearRoomQualityTelemetry();
  vi.unstubAllGlobals();
});

describe('Product room smoke evidence', () => {
  it('cannot count A after A leaves B alone with a failed offer', () => {
    const telemetry = snapshot();
    const draft = observedRoom();
    const confirmation = confirmGuest(context(), draft, telemetry);
    const pending = { role: 'host', roomId: 'BAND42', peerId: guestB.peerId, listenerCount: 2 } as const;
    telemetry.events.push({ ...pending, phase: 'listener-ready', timestamp: 1_400 }, { ...pending, phase: 'peer-failed', timestamp: 1_500 });
    const evidence = buildProductRoomSmokeEvidence(context({ liveGuest: null }), draft, telemetry, undefined, confirmation);
    expect(evidence).toMatchObject({ hostListenerCount: 1, hostPeerConnected: false, guestJoined: false, guestHeardAudio: false, guestInSync: false });
    expect(productRoomSmokeComplete(evidence)).toBe(false);
    expect(buildProductRoomSmokeEvidence(context({ liveGuest: guestB }), draft, telemetry).hostPeerConnected).toBe(false);
  });

  it('does not restore guest confirmations from an older capture with the same room and deployment', () => {
    const storage = memoryStorage();
    const legacy = { ...observedRoom(), guestHeardAudio: true, guestWalletlessObserved: true, guestInSync: true, peerId: guestA.peerId };
    storage.setItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY, JSON.stringify(legacy));
    const draft = bindProductRoomSmokeCandidate(context(), CID, storage)!;
    expect(draft).toMatchObject({ roomId: 'BAND42', hostSharedCanonicalUrl: true });
    expect(buildProductRoomSmokeEvidence(context(), draft, snapshot())).toMatchObject({
      guestJoined: true,
      guestAccountConnected: null,
      guestHeardAudio: false,
      guestInSync: false
    });
    expect(storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).not.toMatch(/guestHeardAudio|guestInSync|guestWalletlessObserved|peerId|synthetic-peer/);
  });

  it('refuses ambiguous or conflicting media evidence even when signaling has one listener', () => {
    const telemetry = snapshot();
    const draft = observedRoom();
    for (const [peerId, listenerCount] of [
      [undefined, undefined],
      [undefined, 2],
      [undefined, 0],
      ['', 1],
      [guestB.peerId, 1]
    ] as const) {
      telemetry.events[2] = { ...telemetry.events[2], peerId, listenerCount };
      const capture = captureProductRoomSmoke(context(), draft, telemetry, null);
      expect(capture.guest).toBeNull();
      expect(capture.evidence).toMatchObject({ hostListenerCount: 1, hostPeerConnected: false, guestJoined: false });
    }
  });

  it('builds candidate-bound evidence from actual host telemetry and explicit guest observations', () => {
    const draft = observedRoom();
    expect(draft.startedAt).toBe(new Date(1_000).toISOString());
    const telemetry = snapshot();
    const guest = confirmGuest(context(), draft, telemetry);
    const evidence = buildProductRoomSmokeEvidence(context(), draft, telemetry, new Date('2026-09-18T04:00:00.000Z'), guest);

    expect(evidence).toMatchObject({
      schemaVersion: 2,
      hostSurface: 'product-desktop',
      hostVersion: '0.1.0',
      candidate: { gitSha: SHA, productAppVersion: '[0, 1, 25]', deployedCid: CID },
      canonicalRoomUrl: 'https://dotify-test01.dev-dot.li/#/rooms/BAND42',
      guestAccountConnected: false,
      guestJoined: true,
      guestHeardAudio: true,
      guestInSync: true,
      hostRoomCreated: true,
      hostStreamReady: true,
      hostPeerConnected: true,
      hostListenerCount: 1
    });
    expect(productRoomSmokeComplete(evidence)).toBe(true);
    const exportedKeys: string[] = [];
    JSON.stringify(evidence, (key, value) => {
      if (key) exportedKeys.push(key);
      return value;
    });
    for (const key of ['walletAddress', 'candidateId', 'peerId', 'ipAddress', 'signature', 'connection', 'connectedEvent']) {
      expect(exportedKeys).not.toContain(key);
    }
    expect(JSON.stringify(evidence)).not.toContain('synthetic-peer');
  });

  it('can confirm and export after the quality probe removes peer IDs and returns new objects on every read', async () => {
    const telemetry = snapshot();
    delete telemetry.events[2].peerId;
    const draft = observedRoom();
    expect(buildProductRoomSmokeEvidence(context({ liveGuest: null }), draft, telemetry).guestJoined).toBe(false);
    const marks = confirmGuest(context(), draft, structuredClone(telemetry));
    const passed = buildProductRoomSmokeEvidence(context(), draft, structuredClone(telemetry), undefined, marks);
    expect(productRoomSmokeComplete(passed)).toBe(true);
    expect(JSON.stringify(passed)).not.toContain(guestA.peerId);
    const replaced = buildProductRoomSmokeEvidence(context({ liveGuest: guestB }), draft, structuredClone(telemetry), undefined, marks);
    expect(replaced).toMatchObject({ guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
    const old = structuredClone(telemetry.events[2]);
    telemetry.events.push({ ...old, phase: 'peer-failed' }, old);
    const reconnected = buildProductRoomSmokeEvidence(context(), draft, structuredClone(telemetry), undefined, marks);
    expect(productRoomSmokeComplete(reconnected)).toBe(false);
    const panel = roomPanel();
    try {
      panel.render();
      panel.emit(...telemetry.events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      expect(await panel.copy()).toMatchObject({ guestJoined: true, guestHeardAudio: true, guestInSync: true });
    } finally {
      panel.close();
    }
  });

  it('keeps confirmations on a fresh snapshot of the same transport', () => {
    const draft = observedRoom();
    const first = snapshot();
    const marks = confirmGuest(context(), draft, first);
    expect(productRoomSmokeComplete(buildProductRoomSmokeEvidence(context(), draft, structuredClone(first), undefined, marks))).toBe(true);
  });

  it('requires observed transport after the candidate bind, even when every manual mark is checked', () => {
    const draft = observedRoom(memoryStorage(), 1_100);
    const telemetry = snapshot();
    const guest = confirmGuest(context(), draft, telemetry);
    const evidence = buildProductRoomSmokeEvidence(context(), observedRoom(memoryStorage(), 1_301), telemetry, undefined, guest);
    expect(evidence).toMatchObject({ hostRoomCreated: false, hostPeerConnected: false, hostStreamReady: false, guestJoined: false });
    expect(productRoomSmokeComplete(evidence)).toBe(false);
    expect(productRoomSmokeComplete(buildProductRoomSmokeEvidence(context(), draft, telemetry, undefined, guest))).toBe(true);
  });

  it.each(['peer-disconnected', 'peer-failed', 'connection-timeout'] as const)('requires fresh media evidence after %s despite a signaling listener', phase => {
    const draft = observedRoom();
    const telemetry = snapshot();
    const peer = telemetry.events[2];
    const guest = confirmGuest(context(), draft, telemetry);
    telemetry.events.push({ ...peer, phase, timestamp: 1_400 });
    const evidence = buildProductRoomSmokeEvidence(context(), draft, telemetry, undefined, guest);
    expect(evidence).toMatchObject({ hostRoomCreated: true, hostListenerCount: 1, hostPeerConnected: false, guestJoined: false });
    expect(productRoomSmokeComplete(evidence)).toBe(false);
    telemetry.events.push({ ...peer, phase: 'peer-connected', timestamp: 1_400 });
    const reconnected = buildProductRoomSmokeEvidence(context(), draft, telemetry, undefined, guest);
    expect(reconnected).toMatchObject({ guestJoined: true, guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
    expect(productRoomSmokeComplete(reconnected)).toBe(false);
    const fresh = confirmGuest(context(), draft, telemetry);
    expect(productRoomSmokeComplete(buildProductRoomSmokeEvidence(context(), draft, telemetry, undefined, fresh))).toBe(true);
  });

  it('orders transitions by observation time and counts only the current guest, including on equal timestamps', () => {
    const telemetry = snapshot();
    const peer = { role: 'host', roomId: 'BAND42', peerId: 'synthetic-peer-A' } as const;
    telemetry.events = [telemetry.events[0], { ...peer, phase: 'peer-failed', timestamp: 1_500 }, { ...peer, phase: 'peer-connected', timestamp: 1_400 }];
    const capture = (liveGuest = guestA) => buildProductRoomSmokeEvidence(context({ liveGuest }), observedRoom(), telemetry, new Date(2_000));
    expect(capture().guestJoined).toBe(false);
    telemetry.events.push({ ...peer, peerId: 'synthetic-peer-B', phase: 'peer-connected', timestamp: 1_300 });
    expect(capture().guestJoined).toBe(false);
    expect(capture(guestB).guestJoined).toBe(true);
    expect(JSON.stringify(capture())).not.toContain('synthetic-peer');
    telemetry.events.push({ ...peer, peerId: 'synthetic-peer-B', phase: 'peer-disconnected', timestamp: 1_300 });
    expect(capture(guestB).guestJoined).toBe(false);
    telemetry.events.push({ ...peer, phase: 'peer-connected', timestamp: 2_001 });
    expect(capture().guestJoined).toBe(false);
  });

  it.each(['peer-disconnected', 'peer-failed', 'host-reconnecting', 'room-closed', 'room-created'] as const)(
    'invalidates earlier transport on unattributed %s and ignores events for other roles and rooms',
    phase => {
      const telemetry = snapshot();
      const event = { phase, role: 'host', roomId: 'BAND42', timestamp: 1_400 } as const;
      telemetry.events.push({ ...event, role: 'listener' }, { ...event, roomId: 'ZZZZ22' });
      expect(buildProductRoomSmokeEvidence(context(), observedRoom(), telemetry).guestJoined).toBe(true);
      telemetry.events.push(event);
      expect(buildProductRoomSmokeEvidence(context(), observedRoom(), telemetry).guestJoined).toBe(false);
    }
  );

  it('requires a new media connection after a replacement offer or a sole new guest', () => {
    const telemetry = snapshot();
    const current = () => buildProductRoomSmokeEvidence(context(), observedRoom(), telemetry);
    const peer = telemetry.events[2];
    telemetry.events.push({ ...peer, phase: 'offer-sent', timestamp: 1_400 });
    expect(current().guestJoined).toBe(false);
    telemetry.events.push({ ...peer, phase: 'peer-connected', timestamp: 1_500 });
    expect(current().guestJoined).toBe(true);
    telemetry.events.push({ ...peer, peerId: guestB.peerId, phase: 'listener-ready', listenerCount: 1, detail: 'joined', timestamp: 1_600 });
    expect(current().guestJoined).toBe(false);
    telemetry.events.push({ ...peer, peerId: guestB.peerId, phase: 'peer-connected', connectionState: 'closed', timestamp: 1_700 });
    expect(buildProductRoomSmokeEvidence(context({ liveGuest: guestB }), observedRoom(), telemetry).guestJoined).toBe(false);
  });

  it('keeps diagnostic transport after a disconnect but removes Desktop or Web attribution', () => {
    for (const hostSurface of ['product-desktop', 'product-web-gateway'] as const) {
      const hostOrigin = hostSurface === 'product-desktop' ? 'polkadot://dotify-test01.dot' : 'https://dotify-test01.dev-dot.li';
      const draft = { ...observedRoom(), hostSurface };
      const telemetry = snapshot();
      const guest = confirmGuest(context({ hostOrigin }), draft, telemetry);
      expect(productRoomSmokeComplete(buildProductRoomSmokeEvidence(context({ hostOrigin }), draft, telemetry, undefined, guest))).toBe(true);
      const disconnected = buildProductRoomSmokeEvidence(context({ hostOrigin, productHostStatus: 'unavailable' }), draft, telemetry, undefined, guest);
      expect(disconnected).toMatchObject({ hostSurface: null, hostVersion: null, hostPeerConnected: true, guestJoined: true, guestHeardAudio: false });
      expect(productRoomSmokeComplete(disconnected)).toBe(false);
      const elsewhere = buildProductRoomSmokeEvidence(context({ hostOrigin: 'https://elsewhere.test' }), draft, snapshot());
      expect(elsewhere.hostSurface).toBeNull();
    }
    expect(buildProductRoomSmokeEvidence(context(), { ...observedRoom(), hostSurface: 'product-web-gateway' }, snapshot()).hostSurface).toBeNull();
  });

  it.each(['Product Desktop 0.1.0', '0.1.0-preview', '0', '0.1.0.2.3', '0.12345', ''])('rejects a legacy or invalid Host version (%s)', hostVersion => {
    const evidence = buildProductRoomSmokeEvidence(context(), { ...observedRoom(), hostVersion }, snapshot());
    expect(productRoomSmokeComplete(evidence)).toBe(false);
    expect(evidence).toMatchObject({ hostSurface: null, hostVersion: null });
  });

  it('reports an invalid stored version as pending in the panel without preventing diagnostic export', () => {
    const storage = memoryStorage();
    observedRoom(storage);
    updateProductRoomSmokeDraft({ hostVersion: 'Product Desktop 0.1.0' }, storage);
    vi.stubGlobal('window', { sessionStorage: storage });
    const html = renderToStaticMarkup(createElement(UiFeedbackProvider, { children: createElement(ProductRoomSmokeEvidencePanel, { context: context() }) }));
    expect(html).toContain('Capture pending');
    expect(html).toContain('enter the numeric Host version');
    expect(html).toContain('aria-invalid="true"');
    expect(html).not.toMatch(/<button[^>]*disabled=""/);
  });

  it.each([
    { hostSurface: 'product-web-gateway' as const },
    { hostSurface: null },
    { hostVersion: '0.1.1' },
    { guestOrigin: 'https://dotify-test01.dev-dot.li' }
  ])('drops the shared-link mark on a change to the tested setup (%j)', patch => {
    const storage = memoryStorage();
    observedRoom(storage);
    expect(updateProductRoomSmokeDraft({ hostVersion: '0.1.0' }, storage)?.hostSharedCanonicalUrl).toBe(true);
    const next = updateProductRoomSmokeDraft(patch, storage);
    expect(next).toMatchObject({ hostSharedCanonicalUrl: false });
    expect(readProductRoomSmokeDraft(storage)).toEqual(next);
  });

  it.each([
    'https://203.0.113.42',
    'https://203.0.113.42.nip.io',
    'https://127.0.0.1',
    'https://127.1',
    'https://[::1]',
    'https://[2001:db8::1]',
    'https://localhost',
    'https://guest.localhost',
    'https://guest.local',
    'https://router.home.arpa',
    'https://guest.internal',
    'https://guest.lan',
    'https://guest.test',
    'https://guest.invalid',
    'https://guest.example',
    'https://intranet',
    'https://-guest.netlify.app',
    'https://guest..netlify.app',
    'https://guest.netlify.app.',
    'https://guest.netlify.app/',
    'https://guest.netlify.app:443',
    'https://guest.netlify.app:8443',
    'https://GUEST.netlify.app',
    'https://guest.netlify.app?token=private',
    'https://guest:private@guest.netlify.app',
    'http://guest.netlify.app',
    'https://guest.netlify.app/path',
    'https://guest.netlify.app#private',
    'https://guest.netlify.app:99999',
    `https://${'a'.repeat(64)}.netlify.app`,
    `https://${'a'.repeat(54)}.${'b'.repeat(54)}.${'c'.repeat(54)}.${'d'.repeat(54)}.netlify.app/private`,
    'https://'
  ])('omits unsafe origins from guest and canonical link evidence (%s)', guestOrigin => {
    const evidence = buildProductRoomSmokeEvidence(context(), { ...observedRoom(), guestOrigin }, snapshot());
    expect(evidence.guestOrigin).toBe('');
    expect(productRoomSmokeComplete(evidence)).toBe(false);
    expect(JSON.stringify(evidence)).not.toContain('private');
    const origin = context({ publicAppUrl: guestOrigin, sessionLink: `${guestOrigin.replace(/\/$/, '')}/#/rooms/BAND42` });
    expect(buildProductRoomSmokeEvidence(origin, observedRoom(), snapshot()).canonicalRoomUrl).toBe('');
  });

  it('erases a previously saved origin and its observations at the first invalid keystroke without ever writing the unsafe value', () => {
    const storage = memoryStorage();
    observedRoom(storage);
    const write = vi.spyOn(storage, 'setItem');
    for (const guestOrigin of ['https://guest:private@guest.netlify.app', 'https://[2001:db8::1]', 'https://guest.netlify.app/private']) {
      const next = updateProductRoomSmokeDraft({ guestOrigin }, storage);
      expect(next).toMatchObject({ guestOrigin: '', hostSharedCanonicalUrl: false });
      expect(readProductRoomSmokeDraft(storage)).toEqual(next);
      expect(JSON.stringify(write.mock.calls)).not.toContain(guestOrigin);
    }
    const restored = updateProductRoomSmokeDraft({ guestOrigin: 'https://muzinga.netlify.app' }, storage);
    expect(restored).toMatchObject({ guestOrigin: 'https://muzinga.netlify.app', hostSharedCanonicalUrl: false });
  });

  it('scrubs unsafe origins left by older captures before restoring them', () => {
    const storage = memoryStorage();
    const legacy = { ...observedRoom(), guestOrigin: 'https://guest:private@guest.netlify.app' };
    storage.setItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY, JSON.stringify(legacy));
    expect(readProductRoomSmokeDraft(storage)).toMatchObject({ guestOrigin: '', hostSharedCanonicalUrl: false });
    expect(storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).not.toContain('private');
  });

  it.each([true, false])('stops restoring the previous origin if editing cannot be saved (removal allowed: %s)', canRemove => {
    const storage = memoryStorage();
    observedRoom(storage);
    const denied = () => {
      throw new Error('Storage unavailable');
    };
    vi.spyOn(storage, 'setItem').mockImplementationOnce(denied);
    if (!canRemove) vi.spyOn(storage, 'removeItem').mockImplementationOnce(denied);
    expect(updateProductRoomSmokeDraft({ guestOrigin: 'https://guest:private@guest.netlify.app' }, storage)).toBeNull();
    if (canRemove) expect(storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).toBeNull();
    expect(readProductRoomSmokeDraft(storage)).toBeNull();
    expect(bindProductRoomSmokeCandidate(context(), CID, storage)).toMatchObject({ guestOrigin: '', hostSharedCanonicalUrl: false });
  });

  it('discards the previous origin if a browser silently ignores a write or removal', () => {
    const storage = memoryStorage();
    observedRoom(storage);
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => undefined);
    vi.spyOn(storage, 'removeItem').mockImplementationOnce(() => undefined);
    expect(updateProductRoomSmokeDraft({ guestOrigin: '' }, storage)).toBeNull();
    expect(readProductRoomSmokeDraft(storage)).toBeNull();
    expect(clearProductRoomSmokeDraft(storage)).toBe(true);
    expect(storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).toBeNull();
    expect(clearProductRoomSmokeDraft(null)).toBe(false);
  });

  it('keeps a mistyped guest origin editable in the panel while removing it from storage and clipboard evidence', async () => {
    const panel = roomPanel();
    try {
      panel.render();
      const mistyped = 'https://guest:private@guest.netlify.app';
      panel.edit(mistyped);
      expect(panel.field).toMatchObject({ value: mistyped, 'aria-invalid': true });
      expect(panel.storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).not.toContain('private');
      expect(await panel.copy()).toMatchObject({ guestOrigin: '', guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
      panel.edit('https://guest.netlify.app');
      expect(panel.field).toMatchObject({ value: 'https://guest.netlify.app', 'aria-invalid': false });
      expect(readProductRoomSmokeDraft(panel.storage)).toMatchObject({ guestOrigin: 'https://guest.netlify.app', hostSharedCanonicalUrl: false });
      vi.spyOn(panel.storage, 'removeItem').mockImplementationOnce(() => {
        throw new Error('Storage unavailable');
      });
      await panel.click('Reset');
      expect(panel.field).toMatchObject({ value: '', disabled: true });
      expect(panel.notice).toContain('Close this tab');
      expect(readProductRoomSmokeDraft(panel.storage)).toBeNull();
      await panel.click('Copy JSON');
      expect(panel.writeText).toHaveBeenCalledTimes(1);
    } finally {
      panel.close();
    }
  });

  it('requires three fresh guest confirmations after connection, permits declining, and keeps marks out of storage', async () => {
    const panel = roomPanel();
    const [opened, stream, connected] = snapshot().events;
    try {
      panel.render();
      panel.emit(opened, stream);
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: true }));
      expect(panel.consentBefore).toEqual([]);
      panel.confirm();
      panel.emit(connected);
      expect(panel.consentBefore).toEqual([0]);
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      expect(panel.complete).toBe(false);
      panel.toggle(1);
      panel.toggle(2);
      expect(productRoomSmokeComplete(await panel.copy())).toBe(false);
      panel.toggle(3);
      expect(panel.complete).toBe(true);
      expect(panel.consentBefore).toEqual([]);
      const exported = await panel.copy();
      expect(exported).toMatchObject({ guestJoined: true, guestAccountConnected: false, guestHeardAudio: true, guestInSync: true });
      expect(productRoomSmokeComplete(exported)).toBe(true);
      expect(panel.storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY)).not.toMatch(/guestHeardAudio|guestInSync|guestWalletlessObserved|peerId|synthetic-peer/);
      panel.toggle(1, false);
      expect(panel.complete).toBe(false);
      expect(panel.consentBefore).toEqual([0]);
      expect(await panel.copy()).toMatchObject({ guestJoined: true, guestAccountConnected: null });
    } finally {
      panel.close();
    }
  });

  it('rechecks the actual peer at export before a disconnect reaches the next panel render', async () => {
    const panel = roomPanel();
    const connection = { active: true };
    try {
      panel.render(context({ liveGuest: { peerId: guestA.peerId, connection } }));
      panel.emit(...snapshot().events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      connection.active = false;
      const evidence = await panel.copy();
      expect(evidence).toMatchObject({ hostPeerConnected: false, guestJoined: false, guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
      expect(productRoomSmokeComplete(evidence)).toBe(false);
    } finally {
      panel.close();
    }
  });

  it('clears A’s observations as B arrives, cannot claim sound after A leaves, and can qualify B with new confirmations', async () => {
    const panel = roomPanel();
    const b = { role: 'host', roomId: 'BAND42', peerId: guestB.peerId } as const;
    try {
      panel.render();
      panel.emit(...snapshot().events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      panel.emit({ ...b, phase: 'listener-ready', listenerCount: 2, timestamp: 1_400 });
      panel.render(context({ listenerCount: 2, liveGuest: null }));
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: true }));
      panel.emit({ ...b, phase: 'peer-failed', listenerCount: 2, timestamp: 1_500 });
      panel.render(context({ liveGuest: null }));
      expect(panel.complete).toBe(false);
      expect(await panel.copy()).toMatchObject({ hostListenerCount: 1, guestJoined: false, hostPeerConnected: false, guestHeardAudio: false });
      panel.emit({ ...b, phase: 'peer-connected', listenerCount: 1, timestamp: 1_600 });
      panel.render(context({ liveGuest: guestB }));
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      expect(await panel.copy()).toMatchObject({ guestJoined: true, guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
      panel.confirm();
      expect(productRoomSmokeComplete(await panel.copy())).toBe(true);
    } finally {
      panel.close();
    }
  });

  it('never restores marks when the panel reopens, the tab becomes visible or the same room is rebound', async () => {
    const panel = roomPanel();
    try {
      panel.render();
      panel.emit(...snapshot().events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      panel.hide();
      panel.render();
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      panel.confirm();
      expect(panel.complete).toBe(true);
      for (const hidden of [true, false]) {
        panel.ownerDocument.hidden = hidden;
        act(() => {
          panel.ownerDocument.dispatchEvent(new Event('visibilitychange'));
        });
      }
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      panel.confirm();
      expect(panel.complete).toBe(true);
      await panel.click('Room BAND42 bound');
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      expect(await panel.copy()).toMatchObject({ hostSharedCanonicalUrl: false, guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
    } finally {
      panel.close();
    }
  });

  it.each([
    { listenerCount: 0 },
    { listenerCount: 2 },
    { liveGuest: null },
    { localStreamReady: false },
    { mode: 'listener' as const },
    { productHostStatus: 'unavailable' as const }
  ])('discards all confirmations across interruption and recovery (%j)', interruption => {
    const panel = roomPanel();
    try {
      panel.render();
      panel.emit(...snapshot().events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      panel.render(context(interruption));
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: true }));
      panel.render();
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      expect(panel.complete).toBe(false);
    } finally {
      panel.close();
    }
  });

  it('requires fresh confirmations across a batched reconnect, direct replacement, and same-code room restart', async () => {
    const panel = roomPanel();
    const [opened, , connected] = snapshot().events;
    try {
      panel.render();
      panel.emit(...snapshot().events);
      panel.confirm();
      expect(panel.complete).toBe(true);
      panel.render(context({ liveGuest: { peerId: guestA.peerId, connection: { active: true } } }));
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      panel.confirm();
      expect(panel.complete).toBe(true);
      const replacement = { ...connected, peerId: guestB.peerId, timestamp: 1_400 };
      panel.emit(replacement);
      panel.render(context({ liveGuest: guestB }));
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      panel.confirm();
      expect(panel.complete).toBe(true);
      panel.emit({ ...opened, timestamp: 1_500 }, { ...replacement, timestamp: 1_500 });
      expect(panel.guestChecks).toEqual(Array(3).fill({ checked: false, disabled: false }));
      expect(await panel.copy()).toMatchObject({ guestJoined: true, guestAccountConnected: null, guestHeardAudio: false, guestInSync: false });
    } finally {
      panel.close();
    }
  });

  it.each(['band42', 'BAND4', 'BAND422', 'BAND41', 'LIVE42', 'BOND42', 'BAN-D2', 'BAND42?private', 'BAND42/extra'])(
    'accepts only canonical links with the exact server code alphabet (%s)',
    code => {
      const storage = memoryStorage();
      const draft = observedRoom(storage);
      expect(bindCurrentProductRoom(code, storage)).toBeNull();
      const sessionLink = `https://dotify-test01.dev-dot.li/#/rooms/${code}`;
      for (const roomId of ['BAND42', code]) {
        const evidence = buildProductRoomSmokeEvidence(context({ roomId, sessionLink }), { ...draft, roomId }, snapshot());
        expect(evidence.canonicalRoomUrl).toBe('');
        expect(productRoomSmokeComplete(evidence)).toBe(false);
      }
    }
  );

  it('does not count stale, listener-side, or other-room telemetry as host evidence', () => {
    const storage = memoryStorage();
    bindProductRoomSmokeCandidate(context(), CID, storage, new Date(2_000));
    bindCurrentProductRoom('BAND42', storage);
    const draft = readProductRoomSmokeDraft(storage)!;
    const stale: RoomQualityTelemetrySnapshot = {
      latestJoinToConnectedMs: 1,
      latestRemoteAudioMs: 1,
      relayConnectionCount: 0,
      events: [
        { phase: 'room-created', role: 'host', roomId: 'BAND42', timestamp: 1_000 },
        { phase: 'stream-ready', role: 'listener', roomId: 'BAND42', timestamp: 3_000 },
        { phase: 'peer-connected', role: 'host', roomId: 'OTHER1', timestamp: 3_000 }
      ]
    };

    const evidence = buildProductRoomSmokeEvidence(context(), draft, stale);
    expect(evidence.hostRoomCreated).toBe(false);
    expect(evidence.hostStreamReady).toBe(false);
    expect(evidence.hostPeerConnected).toBe(false);
    expect(evidence.guestJoined).toBe(false);
  });

  it('recognizes a live stream that started before the guest peer connected', () => {
    const storage = memoryStorage();
    bindProductRoomSmokeCandidate(context(), CID, storage, new Date(1_000));
    bindCurrentProductRoom('BAND42', storage);
    const draft = readProductRoomSmokeDraft(storage)!;
    const guestJoinedAfterPlayback: RoomQualityTelemetrySnapshot = {
      latestJoinToConnectedMs: null,
      latestRemoteAudioMs: null,
      relayConnectionCount: 0,
      events: [
        { phase: 'room-created', role: 'host', roomId: 'BAND42', timestamp: 1_100 },
        { phase: 'peer-connected', role: 'host', roomId: 'BAND42', timestamp: 1_300, listenerCount: 1, peerId: guestA.peerId }
      ]
    };

    const evidence = buildProductRoomSmokeEvidence(context({ localStreamReady: true }), draft, guestJoinedAfterPlayback);

    expect(evidence.hostPeerConnected).toBe(true);
    expect(evidence.hostStreamReady).toBe(true);
    expect(buildProductRoomSmokeEvidence(context({ localStreamReady: false }), draft, guestJoinedAfterPlayback).hostStreamReady).toBe(false);
  });

  it('clears room observations when a different deployment is bound', () => {
    const storage = memoryStorage();
    bindProductRoomSmokeCandidate(context(), CID, storage, new Date(1_000));
    bindCurrentProductRoom('BAND42', storage);
    updateProductRoomSmokeDraft({ hostSharedCanonicalUrl: true }, storage);

    const rebound = bindProductRoomSmokeCandidate(context(), OTHER_CID, storage, new Date(2_000));
    expect(rebound).toMatchObject({
      candidate: { deployedCid: OTHER_CID },
      roomId: null,
      hostSharedCanonicalUrl: false
    });
  });

  it('rejects incomplete candidate identity instead of recording ambiguous evidence', () => {
    const storage = memoryStorage();
    expect(bindProductRoomSmokeCandidate(context({ buildSha: 'short' }), CID, storage)).toBeNull();
    expect(bindProductRoomSmokeCandidate(context(), 'not-a-cid', storage)).toBeNull();
    expect(readProductRoomSmokeDraft(storage)).toBeNull();
  });
});
