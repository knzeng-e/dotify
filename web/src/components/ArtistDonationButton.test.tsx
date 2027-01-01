import { act, Children, isValidElement, StrictMode, type ReactElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { keccak256, zeroAddress, zeroHash, type Hash } from 'viem';
import { ArtistDonationButton } from './ArtistDonationButton';
import { ContributionVisibility } from './ContributionVisibility';
import { contributionId, emptyPolicy, type ContributionContext } from '../features/donations/contributions';
import type { RoomContributionReply } from '../features/rooms/roomRealtimePort';
import type { RuntimeWritePort } from '../features/runtime/runtimePorts';
import { SupportNotSubmittedError } from '../features/payments/supportPayment';
import type { CatalogTrack } from '../shared/types';
import { setLanguage } from '../i18n/language';

// Use a real React root and the dialog's React children without a browser or
// a wallet. The dialog and trigger render no DOM, so effects and keyed remounts
// run normally and we can pause the actual review at each network boundary.
vi.mock('./Dialog', () => ({
  Dialog: (props: { children: ReactNode; onClose: () => void }) => {
    dialog = props;
    return null;
  }
}));
vi.mock('../app/providers', () => ({
  useSessionContext: () => session,
  useWalletContext: () => wallet,
  useUiFeedback: () => ({ pushNotice })
}));
vi.mock('../features/artist-month/pilot', () => ({ pilotEnabled: false }));
vi.mock('../e2e/contributionMock', () => ({ contributionE2e: true }));
vi.mock('../features/donations/useContributionWriter', () => ({ useContributionWriter: () => ({ contributionCall: prepareAndSend }) }));
vi.mock('../features/donations/contributions', async importOriginal => ({
  ...(await importOriginal<typeof import('../features/donations/contributions')>()),
  contributionReader: () => reader
}));

const sender = '0x0000000000000000000000000000000000000001';
const host = '0x0000000000000000000000000000000000000002';
const runtime = '0x0000000000000000000000000000000000000003';
const trackHash = `0x${'ab'.repeat(32)}` as Hash;
const room = `0x${'cd'.repeat(32)}` as Hash;
const proof = `0x${'ee'.repeat(65)}` as Hash;
const track = { id: `${runtime}:${trackHash}`, hash: trackHash, title: 'A', artist: 'Artist A' } as CatalogTrack;
const wallet = { listenerEvmAddress: sender, ethRpcUrl: '', expectedChainId: 420420417 };
const pushNotice = vi.fn();
const prepareAdapter = vi.fn();
const write = vi.fn();
const prepareAndSend = vi.fn<NonNullable<RuntimeWritePort['contributionCall']>>();
const request = vi.fn();
const socket = { id: 'initial', connected: true, request, on: vi.fn(), off: vi.fn() };
const session = {
  mode: 'listener',
  roomId: 'live',
  socketStatus: 'online',
  modeRef: { current: 'listener' },
  roomIdRef: { current: 'live' },
  socketRef: { current: socket as typeof socket | null }
};
const reader = {
  client: { getChainId: async () => wallet.expectedChainId },
  policy: vi.fn(),
  quote: vi.fn(),
  receipt: vi.fn()
};
const store = new Map<string, string>();
let trigger: ReactElement;
let dialog: { children: ReactNode; onClose: () => void };
let root: ReturnType<typeof createRoot>;
function render(release = track, kind: 'gift' | 'tip' = 'tip') {
  root.render(
    <StrictMode>
      <ArtistDonationButton
        kind={kind}
        track={release}
        renderTrigger={node => {
          trigger = node as ReactElement;
          return null;
        }}
      />
    </StrictMode>
  );
}
function controls(node: ReactNode = dialog.children): ReactElement[] {
  return Children.toArray(node).flatMap(child => (isValidElement<{ children?: ReactNode }>(child) ? [child, ...controls(child.props.children ?? null)] : []));
}
function button(name: string) {
  return controls().find(node => node.type === 'button' && Children.toArray(node.props.children).includes(name));
}
const visibility = () => controls().find(node => node.type === ContributionVisibility)!;
const open = () => act(async () => trigger.props.onClick({ currentTarget: { focus() {} } }));
const submitReview = () =>
  act(async () =>
    controls()
      .find(node => node.type === 'form')!
      .props.onSubmit({ preventDefault() {} })
  );
const confirm = () => act(async () => button('Confirm tip')!.props.onClick());
const share = (value: boolean) => act(async () => visibility().props.onShare(value));
function attribution(overrides: Partial<RoomContributionReply> = {}) {
  return { ok: true, announcementProtocol: 1, host, room, expiresAt: String(Math.floor(Date.now() / 1000) + 600), proof, ...overrides };
}
const replyWith = (value: unknown) => (_event: string, _input: unknown, _options: unknown, callback: (error: null, reply: unknown) => void) =>
  callback(null, value);

function delayReceipt() {
  const receipt = reader.receipt.getMockImplementation()!;
  let release!: () => void;
  reader.receipt.mockImplementationOnce(
    (...args) =>
      new Promise(resolve => {
        release = () => resolve(receipt(...args));
      })
  );
  return () => act(async () => release());
}

function delayAdapter() {
  let release!: () => void;
  prepareAdapter.mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        release = resolve;
      })
  );
  return () => act(async () => release());
}

beforeEach(async () => {
  vi.resetAllMocks();
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => store.set(key, value)),
    removeItem: (key: string) => store.delete(key)
  });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  wallet.listenerEvmAddress = sender;
  session.socketRef.current = socket;
  socket.id = 'initial';
  socket.connected = true;
  session.modeRef.current = session.mode = 'listener';
  session.roomIdRef.current = session.roomId = 'live';
  reader.policy.mockResolvedValue({ ...emptyPolicy, hostBps: 1000 });
  reader.quote.mockResolvedValue({ digest: zeroHash, recipients: [runtime], amounts: [1n], roles: [0], campaign: zeroHash });
  prepareAndSend.mockImplementation(async (address, method, args, amount, _onFinalized, _onStatus, beforeSubmit) => {
    await prepareAdapter();
    await beforeSubmit?.();
    return write(address, method, args, amount);
  });
  write.mockResolvedValue(trackHash);
  reader.receipt.mockImplementation(async (_runtime, _hash, id) => ({
    id,
    runtime,
    contentHash: trackHash,
    sender,
    amount: 10n ** 18n,
    host,
    room,
    transactionHash: trackHash,
    timestamp: Date.now(),
    shares: []
  }));
  request.mockImplementation(replyWith(attribution()));
  await act(async () => render());
  await open();
  await act(async () =>
    controls()
      .find(node => node.props.inputMode === 'decimal')!
      .props.onChange({ target: { value: '1' } })
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  setLanguage('en');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(['host', 'room', 'unbound', 'timeout'])('refuses a stale %s at the last Room check before wallet handoff', async change => {
  await submitReview();
  request.mockImplementation(
    replyWith(
      change === 'timeout'
        ? undefined
        : attribution(change === 'host' ? { host: runtime } : change === 'room' ? { room: trackHash } : { host: zeroAddress, room: zeroHash, proof: '0x' })
    )
  );
  await confirm();
  expect(write).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
  expect(button('Review tip')).toBeDefined();
  expect(button('Confirm tip')).toBeUndefined();
  const content = controls();
  const alert = content.findIndex(node => node.props.role === 'alert');
  expect(alert).toBeGreaterThan(-1);
  expect(content[alert].props.children).toBe(
    change === 'host' || change === 'unbound'
      ? 'The split changed. No payment was sent. Check the recipients and amounts before confirming.'
      : 'The Room tip could not be verified. Review the tip again. No payment was sent.'
  );
  expect(alert).toBeLessThan(content.findIndex(node => node.type === 'form'));
});

it('rechecks the same intent after the chain quote, keeps the reviewed proof and never asks for new chat permission', async () => {
  await share(true);
  await submitReview();
  const [event, original, options] = request.mock.calls[0];
  const context = reader.quote.mock.calls[0][1] as ContributionContext;
  const reviewed = { ...context };
  request.mockImplementationOnce(replyWith(attribution({ proof: `0x${'dd'.repeat(65)}`, expiresAt: String(context.expiresAt + 20n) })));
  request.mockImplementationOnce(replyWith({ ok: true }));
  await confirm();
  expect(event).toBe('room:tip-quote');
  expect(original).toMatchObject({ runtime, contentHash: trackHash, sender, amount: '1000000000000000000', intentId: context.intentId, shareInChat: true });
  expect(options.connectedOnly).toBe(true);
  expect(request.mock.calls[1]).toEqual([event, { ...original, shareInChat: false }, options, expect.any(Function)]);
  const chainReads = reader.quote.mock.invocationCallOrder;
  expect(request.mock.invocationCallOrder[1]).toBeGreaterThan(chainReads[chainReads.length - 1]);
  expect(write).toHaveBeenCalledTimes(1);
  expect(write.mock.calls[0][2]).toEqual([reviewed, zeroHash, proof]);
  expect(request.mock.calls[2]).toEqual([
    'room:tip-notify',
    { runtime, hash: trackHash, announcementKey: expect.any(String) },
    expect.objectContaining({ connectedOnly: true }),
    expect.any(Function)
  ]);
  expect(request).toHaveBeenCalledTimes(3);
  expect(keccak256(request.mock.calls[2][1].announcementKey)).toBe(context.intentId);
});

it('uses only the track for both requests when host sharing and chat are off', async () => {
  reader.policy.mockResolvedValue(emptyPolicy);
  request.mockImplementation(replyWith(attribution({ host: zeroAddress, room: zeroHash, proof: '0x' })));
  await submitReview();
  await confirm();
  expect(write).toHaveBeenCalledTimes(1);
  expect(request.mock.calls.map(([event, payload]) => [event, payload])).toEqual(
    Array(2).fill(['room:tip-quote', { runtime, contentHash: trackHash, trackOnly: true }])
  );
});

it.each(['close', 'uncheck', 'amount', 'wallet', 'track', 'mode', 'room', 'socket', 'reconnect'])('does not disclose a late review after %s', async change => {
  let release!: () => void;
  reader.policy.mockImplementation(
    () =>
      new Promise(resolve => {
        release = () => resolve(emptyPolicy);
      })
  );
  await share(true);
  await submitReview();
  await act(async () => {
    if (change === 'close') dialog.onClose();
    if (change === 'uncheck') visibility().props.onShare(false);
    if (change === 'amount')
      controls()
        .find(node => node.props.inputMode === 'decimal')!
        .props.onChange({ target: { value: '2' } });
    if (change === 'wallet') wallet.listenerEvmAddress = host;
    if (change === 'mode') session.modeRef.current = session.mode = 'host';
    if (change === 'room') session.roomIdRef.current = session.roomId = 'new';
    if (change === 'socket') session.socketRef.current = { ...socket };
    if (change === 'reconnect') socket.id = 'new';
    render(change === 'track' ? { ...track, hash: room, id: `${runtime}:${room}`, title: 'B' } : track);
  });
  await act(async () => release());
  expect(request).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('forgets chat permission and prepared details on Close and on editing a reviewed tip', async () => {
  await share(true);
  await submitReview();
  await act(async () => dialog.onClose());
  await open();
  expect(button('Review tip')).toBeDefined();
  expect(visibility().props.share).toBe(false);
  await share(true);
  await submitReview();
  await act(async () => button('Edit tip and sharing')!.props.onClick());
  await share(false);
  await submitReview();
  await confirm();
  expect(request.mock.calls.every(([event]) => event === 'room:tip-quote')).toBe(true);
  expect(write).toHaveBeenCalledTimes(1);
});

it('recovers the returning payer’s saved tip before offering a fresh review, without announcing it', async () => {
  await share(true);
  await submitReview();
  const id = contributionId(sender, reader.quote.mock.calls[0][1].intentId);
  await act(async () => {
    wallet.listenerEvmAddress = host;
    render();
  });
  store.set(`dotify.contribution.v1:420420417:${sender}:${runtime}:${trackHash}`, JSON.stringify({ id, amount: '1000000000000000000', hash: trackHash }));
  await act(async () => {
    wallet.listenerEvmAddress = sender;
    render();
  });
  expect(reader.receipt).toHaveBeenCalledExactlyOnceWith(runtime, trackHash, id);
  expect(button('Review tip')).toBeUndefined();
  expect(button('Send another tip')).toBeDefined();
  expect(write).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
});

it.each(['close', 'mode', 'room', 'socket', 'reconnect', 'wallet', 'expiry'])('refuses a second Room reply after a change to %s', async change => {
  await share(true);
  await submitReview();
  let release!: () => void;
  request.mockImplementationOnce((_event, _input, _options, callback) => {
    release = () => callback(null, attribution());
  });
  await confirm();
  expect(write).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
  await act(async () => {
    if (change === 'close') dialog.onClose();
    if (change === 'mode') session.modeRef.current = 'host';
    if (change === 'room') session.roomIdRef.current = 'other';
    if (change === 'socket') session.socketRef.current = { ...socket };
    if (change === 'reconnect') socket.id = 'new';
    if (change === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600_000);
    if (change === 'wallet') {
      wallet.listenerEvmAddress = host;
      render();
    }
  });
  await act(async () => release());
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
  expect(request).toHaveBeenCalledTimes(2);
});

it.each(['host', 'room', 'close', 'expiry', 'wallet'])('blocks wallet handoff if %s changes during adapter preparation', async change => {
  const release = delayAdapter();
  await share(true);
  await submitReview();
  await confirm();
  expect(prepareAdapter).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(1);
  expect(write).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
  await act(async () => {
    if (change === 'host') request.mockImplementationOnce(replyWith(attribution({ host: runtime })));
    if (change === 'room') session.roomIdRef.current = 'other';
    if (change === 'close') dialog.onClose();
    if (change === 'expiry') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 600_000);
    if (change === 'wallet') {
      wallet.listenerEvmAddress = host;
      render();
    }
  });
  await release();
  await expect(prepareAndSend.mock.results[0].value).rejects.toBeInstanceOf(SupportNotSubmittedError);
  expect(request).toHaveBeenCalledTimes(change === 'host' ? 2 : 1);
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
});

async function reviewSolo(kind: 'gift' | 'tip') {
  session.roomIdRef.current = session.roomId = '';
  await act(async () => render(track, kind));
  await open();
  await act(async () =>
    controls()
      .find(node => node.props.inputMode === 'decimal')!
      .props.onChange({ target: { value: '1' } })
  );
  await submitReview();
}

it.each(['gift', 'tip'] as const)('journals a solo %s only at wallet handoff, without contacting the Room', async kind => {
  await reviewSolo(kind);
  const stages: number[] = [];
  prepareAdapter.mockImplementationOnce(() => {
    stages.push(store.size);
  });
  write.mockImplementationOnce(async () => {
    stages.push(store.size);
    return trackHash;
  });
  if (kind === 'gift') {
    const receipt = reader.receipt.getMockImplementation()!;
    reader.receipt.mockImplementationOnce(async (...args) => ({ ...(await receipt(...args)), contentHash: zeroHash, host: zeroAddress, room: zeroHash }));
  }
  await act(async () => button(`Confirm ${kind}`)!.props.onClick());
  expect(stages).toEqual([0, 1]);
  expect(store.size).toBe(0);
  expect(button(`Send another ${kind}`)).toBeDefined();
  expect(request).not.toHaveBeenCalled();
});

it.each(['gift', 'tip'] as const)('can close a solo %s before the adapter asks for wallet approval', async kind => {
  await reviewSolo(kind);
  const release = delayAdapter();
  await act(async () => button(`Confirm ${kind}`)!.props.onClick());
  expect(controls().find(node => node.props.role === 'status')).toBeDefined();
  await act(async () => dialog.onClose());
  await release();
  expect(localStorage.setItem).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  await open();
  expect(button(`Review ${kind}`)).toBeDefined();
});

it('drops the reviewed sharing choice on a new socket and requires a fresh review', async () => {
  await share(true);
  await submitReview();
  socket.id = 'new';
  await act(async () => render());
  expect(button('Review tip')).toBeDefined();
  expect(visibility().props.share).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
});

it('never sends another Room request for a changed chain digest', async () => {
  await share(true);
  await submitReview();
  reader.quote.mockResolvedValueOnce({ digest: room });
  await confirm();
  expect(request).toHaveBeenCalledTimes(1);
  expect(write).not.toHaveBeenCalled();
  expect(store.size).toBe(0);
});

it('limits a second request to the track for a direct tip even after a chat opt-in', async () => {
  request.mockImplementation(replyWith(attribution({ host: zeroAddress, room: zeroHash, proof: '0x' })));
  await share(true);
  await submitReview();
  await confirm();
  expect(request.mock.calls[0][1].shareInChat).toBe(true);
  expect(request.mock.calls[1][1]).toEqual({ runtime, contentHash: trackHash, trackOnly: true });
  expect(request.mock.calls[2][0]).toBe('room:tip-notify');
});

it.each(['absent', 'offline', 'replacement', 'reconnected', 'declined', 'missing ack', 'transport error'])(
  'keeps the tip confirmed without promising a chat post on %s',
  async issue => {
    await share(true);
    await submitReview();
    write.mockImplementationOnce(async () => {
      if (issue === 'absent') session.socketRef.current = null;
      if (issue === 'offline') socket.connected = false;
      if (issue === 'replacement') session.socketRef.current = { ...socket };
      if (issue === 'reconnected') socket.id = 'new';
      if (issue === 'declined') request.mockImplementationOnce(replyWith({ ok: false }));
      if (issue === 'missing ack') request.mockImplementationOnce(replyWith(undefined));
      if (issue === 'transport error')
        request.mockImplementationOnce(() => {
          throw new Error('offline');
        });
      return trackHash;
    });
    await confirm();
    expect(pushNotice).toHaveBeenCalledWith(expect.objectContaining({ tone: 'info', message: 'Tip confirmed. Chat post unconfirmed. Don’t pay again.' }));
    expect(button('Send another tip')).toBeDefined();
    expect(store.size).toBe(0);
    expect(write).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(['absent', 'offline', 'replacement', 'reconnected'].includes(issue) ? 2 : 3);
  }
);

it('reports an unconfirmed post in French separately from the finalized payment', async () => {
  await act(async () => setLanguage('fr'));
  await share(true);
  await submitReview();
  request.mockImplementationOnce(replyWith(attribution())).mockImplementationOnce(replyWith({ ok: false }));
  await act(async () => button('Confirmer le pourboire')!.props.onClick());
  expect(pushNotice).toHaveBeenCalledWith(
    expect.objectContaining({ tone: 'info', message: 'Pourboire confirmé. Annonce dans le chat non confirmée. Ne paie pas à nouveau.' })
  );
  expect(button('Envoyer un autre pourboire')).toBeDefined();
});

it('keeps a requested post in this same visit after wallet handoff even if the sheet closes', async () => {
  const release = delayReceipt();
  await share(true);
  await submitReview();
  const send = button('Confirm tip')!.props.onClick;
  await act(async () => {
    send();
    send();
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect([...store.values()].map(item => Object.keys(JSON.parse(item)))).toEqual([['id', 'amount', 'hash']]);
  await act(async () => dialog.onClose());
  await release();
  expect(write).toHaveBeenCalledTimes(1);
  expect(request.mock.calls.map(([event]) => event)).toEqual(['room:tip-quote', 'room:tip-quote', 'room:tip-notify']);
  await open();
  expect(button('Send another tip')).toBeDefined();
  expect(store.size).toBe(0);
});

it('shows A’s receipt only when A returns after the Room moved to B, without another payment or chat announcement', async () => {
  const release = delayReceipt();
  await share(true);
  await submitReview();
  await confirm();
  await act(async () => render({ ...track, id: `${runtime}:${room}`, hash: room, title: 'B' }));
  await open();
  expect(visibility().props.share).toBe(false);
  await release();
  expect(store.size).toBe(1);
  expect(button('Review tip')).toBeDefined();
  expect(pushNotice).not.toHaveBeenCalled();
  await act(async () => render());
  await open();
  expect(pushNotice).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: '1 PAS for “A”. The finalized receipt is ready.' }));
  expect(button('Send another tip')).toBeDefined();
  expect(write).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(store.size).toBe(0);
});

it('resumes the original read when the paying account returns before the first receipt resolves', async () => {
  const release = delayReceipt();
  await share(true);
  await submitReview();
  await confirm();
  await act(async () => {
    wallet.listenerEvmAddress = host;
    render();
  });
  expect(visibility().props.share).toBe(false);
  await act(async () => {
    wallet.listenerEvmAddress = sender;
    render();
  });
  expect(button('Review tip')).toBeUndefined();
  await release();
  expect(button('Send another tip')).toBeDefined();
  expect(write).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(store.size).toBe(0);
});

it('requires a new review after a disconnect even when a transport reuses its id', async () => {
  await share(true);
  await submitReview();
  const disconnected = socket.on.mock.lastCall![1];
  await act(async () => disconnected());
  await confirm();
  expect(write).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledTimes(1);
  expect(button('Review tip')).toBeDefined();
});
