import { act, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { storageReminders } from './storagePlan';
import { useStorageReminders } from './StorageReminder';

const wallet = { evmAddress: '' };
let token: string;
let usableUntil: number;
vi.hoisted(() => vi.stubEnv('VITE_DOTIFY_API_URL', 'https://dotify.invalid'));
vi.mock('../../app/providers/WalletProvider', () => ({ useWalletContext: () => ({ connectedWallet: wallet, expectedChainId: 42 }) }));
vi.mock('../../services/keyService', () => ({ existingDotifySession: () => (Date.now() < usableUntil ? token : null) }));
vi.mock('./storagePlan', () => ({ storageReminders: vi.fn() }));

const runtime = '0x' + '01'.repeat(20);
const other = '0x' + '02'.repeat(20);
const observedAt = Date.UTC(2027, 0, 2);
const track = { runtime, status: 'scheduled' as const, observedAt, until: observedAt + 86400000, reviewWindow: 7 as const, expiresAt: observedAt + 600000 };
const ended = { ...track, status: 'ended' as const, until: observedAt - 60000, reviewWindow: null };
const grant = { runtime, status: 'grant' as const, observedAt, until: null, expiresAt: observedAt + 5000 };
const fetch = vi.fn<typeof globalThis.fetch>();
let root: ReturnType<typeof createRoot>;
let active: ReturnType<typeof useStorageReminders>;

function Probe({ address }: { address: string }) {
  const notice = useStorageReminders(address);
  useLayoutEffect(() => {
    active = notice;
  });
  return null;
}
async function visit(address = runtime) {
  await act(async () => root.render(<Probe address={address} />));
  return active;
}

beforeEach(() => {
  wallet.evmAddress = '0x' + 'ab'.repeat(20);
  token = 'existing-session';
  usableUntil = Infinity;
  vi.mocked(storageReminders).mockReturnValue([{ ...track, runtime: other, status: 'recover' }, grant, track]);
  vi.useFakeTimers().setSystemTime(observedAt);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('document', ownerDocument);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  vi.stubGlobal(
    'fetch',
    fetch.mockReset().mockImplementation(async () => Response.json({}))
  );
});
afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
afterAll(() => {
  vi.unstubAllEnvs();
});

it('keeps the single track date when the allowance check expires during a suspended timer', async () => {
  token = '';
  expect(await visit()).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  token = 'existing-session';
  expect(await visit()).toEqual({ first: grant, count: 1, reviewBy: track.until, reached: false });
  vi.setSystemTime(grant.expiresAt);
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(active).toEqual({ first: track, count: 1, reviewBy: track.until, reached: false });
  act(() => {
    vi.advanceTimersByTime(track.expiresAt - grant.expiresAt);
  });
  expect(active).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps the reached date when a fresh check warns about a different track’s allowance', async () => {
  vi.mocked(storageReminders).mockReturnValue([grant, ended]);
  expect(await visit()).toEqual({ first: grant, count: 1, reached: true, reviewBy: null });
  act(() => {
    vi.advanceTimersByTime(grant.expiresAt - observedAt);
  });
  expect(active).toEqual({ first: ended, count: 1, reached: true, reviewBy: null });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('keeps one upcoming date alongside the grant and reached date, with recovery taking priority', async () => {
  vi.mocked(storageReminders).mockReturnValue([grant, ended, track]);
  expect(await visit()).toEqual({ first: grant, count: 2, reached: true, reviewBy: track.until });
  const recovery = { ...track, status: 'recover' as const, until: null, reviewWindow: null };
  vi.mocked(storageReminders).mockReturnValue([recovery, grant, ended, track]);
  token = 'replacement-session';
  expect(await visit()).toEqual({ first: recovery, count: 3, reached: false, reviewBy: null });
});

it('rejects late replies on account or runtime changes and clears notices on cross-tab sign-out', async () => {
  expect(await visit(other)).toMatchObject({ first: { status: 'recover' }, count: 1 });
  let resolve!: (response: Response) => void;
  fetch.mockReturnValueOnce(new Promise(done => (resolve = done)));
  wallet.evmAddress = '0x' + 'cd'.repeat(20);
  expect(await visit(other)).toBeNull();
  const signal = fetch.mock.lastCall![1]?.signal;
  token = 'replacement-session';
  expect(await visit()).toMatchObject({ first: { status: 'grant' } });
  expect(signal?.aborted).toBe(true);
  await act(async () => resolve(Response.json({})));
  expect(active).toMatchObject({ first: { status: 'grant' } });
  token = '';
  act(() => {
    window.dispatchEvent(new Event('storage'));
  });
  expect(active).toBeNull();
});

it('counts only titles and clears an expired session on an idle page without another request', async () => {
  usableUntil = observedAt + 61_000;
  vi.mocked(storageReminders).mockReturnValue([{ ...grant, expiresAt: track.expiresAt }, track, { ...track, until: track.until + 86400000 }]);
  expect(await visit()).toMatchObject({ first: { status: 'grant' }, count: 2, reviewBy: null });
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(active).not.toBeNull();
  act(() => {
    vi.advanceTimersByTime(60_000);
  });
  expect(active).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
