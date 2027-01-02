import { act, Children, isValidElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { preparedReleaseFixture as fixture } from '../features/artist-studio/preparedReleaseRecovery.fixture';
import type { CatalogTrack } from '../shared/types';
import { ReleaseMetadataEditor } from './ReleaseMetadataEditor';

vi.hoisted(() => vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.test'));
afterAll(() => vi.unstubAllEnvs());

const correction = 'ipfs://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw/release.json';
const artist = { evmAddress: fixture.owner, keyRequestSigner: { address: fixture.owner, signMessage: vi.fn() } };
const track = {
  id: `${fixture.runtimeAddress}:${fixture.manifest.track.contentHash}`,
  source: 'artist',
  artistAddress: fixture.owner,
  hash: fixture.manifest.track.contentHash,
  metadataRef: 'ipfs://opening-version',
  title: 'Revised title',
  description: 'Release story'
} as CatalogTrack;
let connectedWallet = artist;
let roomId = '';
const updateMetadata = vi.fn(async () => '0x1234');
const refreshCatalogFromRegistry = vi.fn(async () => []);
const setTransactionFeedback = vi.fn();
vi.mock('../app/providers', () => ({
  useWalletContext: () => ({ connectedWallet, expectedChainId: fixture.chainId, ethRpcUrl: 'https://rpc.test' }),
  useSessionContext: () => ({ roomId }),
  useCatalogContext: () => ({ refreshCatalogFromRegistry }),
  useUiFeedback: () => ({ setTransactionFeedback })
}));
vi.mock('../services/keyService', () => ({ ensureDotifySessionForSigner: async () => 'artist-session' }));
vi.mock('../services/pinata', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/pinata')>()),
  fetchTrackManifest: async () => fixture.manifest
}));
vi.mock('../shared/config/contracts', () => ({
  getPublicClient: () => ({
    readContract: async ({ functionName }: { functionName: string }) =>
      functionName === 'facetAddress'
        ? fixture.runtimeAddress
        : { ...track, artist: fixture.owner, metadataRef: updateMetadata.mock.calls.length ? correction : track.metadataRef }
  })
}));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({
  createRuntimeWriter: () => ({ updateMetadata, waitForTransaction: async () => {} })
}));

// Capture the editor's submit action without mounting a browser dialog in Node.
let submit!: () => void;
vi.mock('./Dialog', () => ({
  Dialog({ children }: { children: ReactNode }) {
    Children.forEach(children, child => {
      if (isValidElement<{ onSubmit: (event: { preventDefault: () => void }) => void }>(child) && child.type === 'form') {
        submit = () => child.props.onSubmit({ preventDefault: vi.fn() });
      }
    });
    return null;
  }
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  connectedWallet = artist;
  roomId = '';
});

it.each(['account and back', 'room and back', 'unmount', 'after send', 'unchanged'])('binds a public correction to the original visit (%s)', async change => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {} }));
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  const close = vi.fn();
  const render = () => act(async () => root.render(<ReleaseMetadataEditor track={track} onClose={close} />));
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const send = vi.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    const authorize = String(url).endsWith('/authorize');
    if (authorize !== (change === 'after send')) await held;
    return Response.json(authorize ? { uploadAuthorization: 'grant' } : { ref: correction });
  });
  try {
    await render();
    await act(async () => submit());
    expect(send.mock.calls[0]?.[0]).toBe('https://api.test/api/uploads/authorize');
    expect(send).toHaveBeenCalledTimes(change === 'after send' ? 2 : 1);
    if (change === 'unmount') await act(async () => root.render(null));
    else if (change === 'room and back') {
      roomId = 'room';
      await render();
      roomId = '';
      await render();
    } else if (change !== 'unchanged') {
      connectedWallet = { ...artist, evmAddress: '0x1111111111111111111111111111111111111111' };
      await render();
      connectedWallet = artist;
      await render();
    }
    await act(async () => release());
    if (change === 'unchanged') {
      expect(send.mock.calls[1]?.[0]).toBe('https://api.test/api/uploads/metadata');
      expect(updateMetadata).toHaveBeenCalledWith(fixture.runtimeAddress, track.hash, track.title, track.description, correction, track.metadataRef);
      expect(refreshCatalogFromRegistry).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
    } else {
      expect(send).toHaveBeenCalledTimes(change === 'after send' ? 2 : 1);
      expect(updateMetadata).not.toHaveBeenCalled();
      expect(setTransactionFeedback).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
    }
  } finally {
    act(() => root.unmount());
  }
});
