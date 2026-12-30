import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useArtistConsole, type UseArtistConsoleDeps } from './useArtistConsole';
import { createEmptyReleaseMetadata } from '../features/catalog/releaseMetadata';

describe('useArtistConsole publication guard', () => {
  function setup(overrides: Partial<UseArtistConsoleDeps> = {}) {
    const setTransactionFeedback = vi.fn<UseArtistConsoleDeps['setTransactionFeedback']>();
    const refreshCatalogFromRegistry = vi.fn<UseArtistConsoleDeps['refreshCatalogFromRegistry']>(async () => []);
    const setAudioCID = vi.fn<UseArtistConsoleDeps['setAudioCID']>();
    const setCoverCID = vi.fn<UseArtistConsoleDeps['setCoverCID']>();
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };

    const deps: UseArtistConsoleDeps = {
      activeEvmAddress: '0x0000000000000000000000000000000000000001',
      connectedWallet: null,
      ethRpcUrl: 'https://eth-rpc-testnet.polkadot.io/',
      currentChainId: null,
      factoryAddress: '0x824ea33000e5e2ca9ddad030befa7331b38c41ce',
      directoryAddress: '0x7f90d15b5ec5f3a668e4dc14def3fe1c876dde0c',
      draftAudio: null,
      draftBlocked: false,
      title: 'Guarded release',
      artistName: 'Guarded artist',
      description: '',
      releaseMetadata: createEmptyReleaseMetadata(),
      durationSeconds: null,
      accessMode: 'free',
      priceDot: '0',
      personhoodLevel: 'DIM1',
      royaltyBps: 10_000,
      additionalRoyaltySplits: [],
      coverFile: null,
      artistTracks: [],
      setTransactionFeedback,
      refreshCatalogFromRegistry,
      setAudioCID,
      setCoverCID,
      audioUploadRef: { current: null },
      coverUploadRef: { current: null },
      ...overrides
    };

    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }

    renderToStaticMarkup(<Harness />);
    const artistConsole = captured.current;
    if (!artistConsole) throw new Error('Artist console did not mount');
    return { artistConsole, setTransactionFeedback, refreshCatalogFromRegistry, setAudioCID, setCoverCID };
  }

  it.each([
    [null, 'Listening access'],
    ['human-free', 'Polkadot verification'],
    ['subscription', 'Subscription rehearsal only']
  ] as const)('blocks an unset or unsupported offer (%s) before any publication work', async (accessMode, title) => {
    const { artistConsole, setTransactionFeedback, refreshCatalogFromRegistry, setAudioCID, setCoverCID } = setup({ accessMode, currentChainId: 420420417 });
    expect(artistConsole.personhoodRehearsal).toBe(false);
    await artistConsole.registerRights();
    expect(setTransactionFeedback).toHaveBeenCalledWith(expect.objectContaining({ title, tone: 'error' }));
    expect(() => artistConsole.createRightsManifest('0xaa', [], [], '', '', '')).toThrow();
    expect(refreshCatalogFromRegistry).not.toHaveBeenCalled();
    expect(setAudioCID).not.toHaveBeenCalled();
    expect(setCoverCID).not.toHaveBeenCalled();
  });

  it('keeps new verification policies on hold when editing a track, even for Full', async () => {
    const { artistConsole, setTransactionFeedback } = setup({ currentChainId: 420420417 });
    const track = { active: true, accessMode: 'classic' } as Parameters<typeof artistConsole.updateReleaseAccessMode>[0];
    await artistConsole.updateReleaseAccessMode(track, 'human-free', '0', 'DIM2');
    expect(setTransactionFeedback).toHaveBeenCalledWith(expect.objectContaining({ title: 'Polkadot verification' }));
    expect(track.accessMode).toBe('classic');
  });

  it('stops profile and release publication before wallet or upload work when public deployment safety is unresolved', async () => {
    const { artistConsole, setTransactionFeedback, refreshCatalogFromRegistry, setAudioCID, setCoverCID } = setup();
    expect(artistConsole.artistPublicationQuarantined).toBe(true);

    await artistConsole.registerArtist();
    await artistConsole.registerRights();

    expect(setTransactionFeedback).toHaveBeenCalledTimes(2);
    expect(setTransactionFeedback.mock.calls.map(([feedback]) => (typeof feedback === 'function' ? feedback(null)?.title : feedback?.title))).toEqual([
      'Artist publishing paused',
      'Artist publishing paused'
    ]);
    expect(refreshCatalogFromRegistry).not.toHaveBeenCalled();
    expect(setAudioCID).not.toHaveBeenCalled();
    expect(setCoverCID).not.toHaveBeenCalled();
  });
});
