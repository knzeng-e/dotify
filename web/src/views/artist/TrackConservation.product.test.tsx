import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TrackConservation } from './TrackConservation';

vi.hoisted(() => {
  vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.test');
  vi.stubEnv('VITE_DOTIFY_ARTIST_ALLOWANCE', 'true');
  vi.stubEnv('VITE_DOTIFY_ARTIST_RENEWALS', 'true');
});
afterAll(() => vi.unstubAllEnvs());

const runtime = '0x' + '11'.repeat(20);
const draftHash = '0x' + '22'.repeat(32);
const receipt = Date.UTC(2027, 0, 2);
const api = vi.fn<typeof fetch>();
const allocate = vi.fn();
function artist(byte: string) {
  const address = '0x' + byte.repeat(20);
  return {
    method: 'product-host',
    evmAddress: address,
    keyRequestSigner: { address, productPublicKey: '0x' + byte.repeat(32), signatureScheme: 'product-sr25519-v1' }
  };
}
let connectedWallet = artist('33');
vi.mock('../../app/providers', () => ({ useWalletContext: () => ({ connectedWallet, expectedChainId: 420420417 }) }));
vi.mock('../../features/artist-studio/artistVisitSession', () => ({ artistVisitSession: async ({ account }: { account: string }) => account }));
vi.mock('../../features/productHost/productHost', () => ({
  resolveProductHostConfig: () => ({}),
  connectProductHostIdentity: async () => ({ evmAddress: connectedWallet.evmAddress, productPublicKey: connectedWallet.keyRequestSigner.productPublicKey })
}));
vi.mock('@parity/product-sdk/host', () => ({ requestResourceAllocation: allocate }));
vi.mock('lucide-react', () => ({ CalendarClock: () => null }));

// Let React mount the panel and handle delegated button clicks in Node.
class ElementStub extends EventTarget {
  nodeType = 1;
  textContent = '';
  attributes = new Map<string, string>();
  children: ElementStub[] = [];
  constructor(public tagName: string) {
    super();
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  appendChild(child: ElementStub) {
    this.children.push(child);
  }
  removeChild(child: ElementStub) {
    this.children.splice(this.children.indexOf(child), 1);
  }
  descendants(): ElementStub[] {
    return this.children.flatMap(child => [child, ...child.descendants()]);
  }
}
let container: ElementStub;
let root: ReturnType<typeof createRoot>;
const render = () => act(async () => root.render(<TrackConservation runtime={runtime} draftHash={draftHash} />));
const button = (label: string) => container.descendants().find(node => node.tagName === 'button' && node.textContent === label);
const status = () => container.descendants().find(node => node.attributes.get('role') === 'status')?.textContent;
async function click(label: string) {
  const target = button(label);
  expect(target?.attributes.has('disabled')).toBe(false);
  await act(async () => {
    container.dispatchEvent(Object.defineProperty(new Event('click'), 'target', { value: target }));
    await vi.dynamicImportSettled();
  });
}
function observation(observedAt: number, status: 'allowance' | 'shortfall' | 'fits', accountRuntime = runtime) {
  const drafts = [{ runtime: accountRuntime, status, months: 6, bytes: 1024, operations: 7, renewals: 12 }];
  const options = [6, 12].map(months => {
    const until = new Date(observedAt);
    return { months, until: until.setUTCMonth(until.getUTCMonth() + months), cycles: months * 2, reviewBlock: 1000, observedBlock: 100 };
  });
  return Response.json({ drafts, observedAt, choices: [{ runtime: accountRuntime, plans: [], extensions: [], options }] });
}
function check(...args: Parameters<typeof observation>) {
  api.mockResolvedValueOnce(observation(...args));
  return click('Check allowance');
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, reply: (value: T) => act(async () => resolve(value)) };
}

beforeEach(async () => {
  connectedWallet = artist('33');
  vi.spyOn(Date, 'now').mockReturnValue(receipt - 1000);
  vi.stubGlobal('fetch', api);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = Object.assign(new EventTarget(), {
    createElement: (tag: string) => new ElementStub(tag),
    createTextNode: () => new ElementStub('#text')
  });
  vi.stubGlobal('document', ownerDocument);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  container = Object.assign(new ElementStub('DIV'), { ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  await render();
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

async function prompt() {
  expect(button('Request app storage')).toBeUndefined();
  await check(Date.now(), 'allowance');
  expect(status()).toContain('No storage allowance');
  expect(allocate).not.toHaveBeenCalled();
  const host = deferred<unknown>();
  allocate.mockReturnValueOnce(host.promise);
  await click('Request app storage');
  expect(allocate).toHaveBeenCalledExactlyOnceWith([{ tag: 'BulletinAllowance', value: undefined }]);
  expect(status()).toContain('Check your wallet');
  expect(button('Request app storage')).toBeUndefined();
  expect(button('Check allowance')?.attributes.has('disabled')).toBe(true);
  vi.mocked(Date.now).mockReturnValue(receipt);
  return host.reply;
}

it.each([
  [{ ok: true, value: ['Allocated'] }, 'confirmed a Product allocation'],
  [{ ok: false }, 'Request unconfirmed']
] as const)('waits for a newer artist observation after %s without saving, uploading or retrying', async (reply, message) => {
  await check(Date.now(), 'shortfall');
  expect(status()).toContain('capacity');
  const answer = await prompt();
  await answer(reply);
  expect(status()).toContain(message);
  expect(button('Request app storage')).toBeUndefined();
  expect(button('6 months')).toBeUndefined();
  expect(api).toHaveBeenCalledTimes(2);
  vi.mocked(Date.now).mockReturnValue(receipt + 1000);
  for (const observedAt of [receipt - 1, receipt]) {
    await check(observedAt, 'fits');
    expect(status()).toContain('Waiting for a new account check');
    expect(button('6 months')).toBeUndefined();
  }
  await check(receipt + 1, 'fits', '0x' + '44'.repeat(20));
  expect(status()).toContain('couldn’t confirm your storage allowance');
  expect(button('6 months')).toBeUndefined();
  await check(receipt + 1, 'fits');
  expect(status()).toContain('Your allowance covers the estimated start');
  expect(button('6 months')).toBeDefined();
  expect(allocate).toHaveBeenCalledOnce();
  expect(api).toHaveBeenCalledTimes(6);
  for (const [url, init] of api.mock.calls) {
    expect([url, init?.method ?? 'GET', init?.headers]).toEqual([
      'https://api.test/api/artist/availability',
      'GET',
      { authorization: 'Bearer ' + connectedWallet.evmAddress }
    ]);
  }
});

it('drops a late allocation when the connected artist changes', async () => {
  const answer = await prompt();
  connectedWallet = artist('55');
  await render();
  await answer({ ok: true, value: ['Allocated'] });
  expect(status()).toContain('Check your artist account before publishing');
  expect(button('Request app storage')).toBeUndefined();
  expect(api).toHaveBeenCalledOnce();
  expect(allocate).toHaveBeenCalledOnce();
});

it('discards the previous artist’s pending availability read even if the API replies after cancellation', async () => {
  const answer = await prompt();
  await answer({ ok: true, value: ['Allocated'] });
  vi.mocked(Date.now).mockReturnValue(receipt + 1);
  const read = deferred<Response>();
  api.mockReturnValueOnce(read.promise);
  await click('Check allowance');
  const signal = api.mock.lastCall?.[1]?.signal;
  expect(signal?.aborted).toBe(false);
  connectedWallet = artist('55');
  await render();
  expect(signal?.aborted).toBe(true);
  await read.reply(observation(Date.now(), 'fits'));
  expect(status()).toContain('Check your artist account before publishing');
  expect(button('6 months')).toBeUndefined();
  expect(api).toHaveBeenCalledTimes(2);
  expect(allocate).toHaveBeenCalledOnce();
});
