import { act, StrictMode, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { releaseScopeFor } from '../features/artist-studio/releaseDraft';
import { RuntimeTransactionReverted } from '../features/runtime/runtimePorts';
import { deployments } from '../shared/config/deployments';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useArtistConsole, type UseArtistConsoleDeps } from './useArtistConsole';
import { ArtistRuntimeStorageFundsError } from '../features/runtime/productCdmRuntimeAdapter';
import { ProductHostSigningAllowanceError } from '../features/productHost/productHost';
import { PublicationCapacityError } from '../features/uploads/publicationCapacity';
import { AudioPreparationError, AudioPreparationPending } from '../features/uploads/streamingPreparation';
import { createEmptyReleaseMetadata } from '../features/catalog/releaseMetadata';
import { useStudioCopy } from '../i18n/studio';

import type { CatalogTrack, TransactionFeedback } from '../shared/types';
import { UploadUnconfirmed, type BackendUploadIdentity, type ProtectedAudioUpload } from '../services/pinata';
const receipt = vi.hoisted(() => vi.fn());
vi.mock('../features/runtime/publicationReceipt', () => ({ readPublicationReceipt: receipt }));
const runtime = vi.hoisted(() => ({
  contributionConfirmationMode: undefined as 'finalized-event' | undefined,
  getNativeTokenDecimals: vi.fn(async () => 10),
  ensureContract: vi.fn(async () => true),
  resolveArtistRuntime: vi.fn(async (): Promise<string | null> => '0x0000000000000000000000000000000000000002'),
  pendingRuntimeOf: vi.fn(),
  pendingRuntimeStageOf: vi.fn(),
  createRuntime: vi.fn(),
  installRuntimeStep: vi.fn(),
  waitForTransaction: vi.fn(async () => {}),
  registerTrack: vi.fn()
}));
vi.mock('../features/runtime/runtimeReaderProvider', () => ({ createRuntimeReader: () => runtime }));
vi.mock('../features/runtime/runtimeWriterProvider', () => ({ createRuntimeWriter: () => runtime }));
const uploads = vi.hoisted(() => ({ backend: vi.fn(() => false), audio: vi.fn(), cover: vi.fn(), metadata: vi.fn() }));
const archive = vi.hoisted(() => ({ checkBulletinAuthorization: vi.fn(), encodeBulletinJson: vi.fn(), uploadToBulletin: vi.fn() }));
vi.mock('./useBulletin', () => archive);
vi.mock('../services/pinata', async importOriginal => ({
  ...(await importOriginal<typeof import('../services/pinata')>()),
  isBackendConfigured: uploads.backend,
  uploadProtectedAudio: uploads.audio,
  uploadFileToPinata: uploads.cover,
  uploadJsonToPinata: uploads.metadata
}));
vi.mock('../shared/config/deploymentSafety', () => ({
  resolveConfiguredArtistPublicationSafety: () => ({ quarantined: false })
}));
afterEach(() => vi.clearAllMocks());

function publicationDeps(overrides: Partial<UseArtistConsoleDeps> = {}): UseArtistConsoleDeps {
  const deps: UseArtistConsoleDeps = {
    activeEvmAddress: '0x0000000000000000000000000000000000000001',
    connectedWallet: { method: 'extension', label: 'Artist', evmAddress: '0x0000000000000000000000000000000000000001' },
    ethRpcUrl: 'https://eth-rpc-testnet.polkadot.io/',
    currentChainId: null,
    factoryAddress: undefined,
    directoryAddress: undefined,
    draftAudio: null,
    draftBlocked: false,
    title: 'Guarded release',
    artistName: 'Guarded artist',
    description: 'A release note.',
    releaseMetadata: createEmptyReleaseMetadata(),
    durationSeconds: null,
    accessMode: 'free',
    priceDot: '0',
    personhoodLevel: 'DIM1',
    royaltyBps: 10_000,
    additionalRoyaltySplits: [],
    coverFile: new File(['cover'], 'cover.png', { type: 'image/png' }),
    artistTracks: [],
    setTransactionFeedback: vi.fn(),
    refreshCatalogFromRegistry: vi.fn(async () => []),
    setAudioCID: vi.fn(),
    setCoverCID: vi.fn(),
    audioUploadRef: { current: null },
    coverUploadRef: { current: null },
    ...overrides
  };
  if (!('draftAudio' in overrides)) {
    deps.draftAudio = {
      file: new File([new Uint8Array([1, 2, 3])], 'fixture.wav', { type: 'audio/wav' }),
      hash: '0x1111111111111111111111111111111111111111111111111111111111111111',
      scope: releaseScopeFor(deps)
    };
  }
  return deps;
}

describe('publication preparation ownership', () => {
  it.each([0, 4, 6, 7])('describes the actual eight-approval bootstrap when starting at stage %i', async initialStage => {
    const address = '0x0000000000000000000000000000000000000002';
    const labels = [
      'Claim your artist space',
      'Make the space findable',
      'Keep creative control',
      'Open your music record',
      'Define how value flows',
      'Choose listening conditions',
      'Keep your tracks up to date',
      'Own the artist space'
    ];
    let stage = initialStage;
    let created = initialStage > 0;
    let complete = false;
    const feedback: TransactionFeedback[] = [];
    const signedStages: number[] = [];
    const hashFor = (index: number) => `0x${(index + 1).toString(16).padStart(64, '0')}` as const;
    const deps = publicationDeps({
      factoryAddress: deployments.factory,
      directoryAddress: deployments.directory,
      setTransactionFeedback: value => {
        const next = typeof value === 'function' ? value(feedback[feedback.length - 1] ?? null) : value;
        if (next) feedback.push(next);
      }
    });
    runtime.resolveArtistRuntime.mockImplementation(async () => (complete ? address : null));
    runtime.pendingRuntimeOf.mockImplementation(async () => (created && !complete ? address : null));
    runtime.pendingRuntimeStageOf.mockImplementation(async () => stage);
    runtime.createRuntime.mockImplementation(async () => {
      created = true;
      stage = 1;
      return hashFor(0);
    });
    runtime.installRuntimeStep.mockImplementation(async () => {
      const prompt = feedback[feedback.length - 1]!;
      expect(prompt.message).toBe(`Approval ${stage + 1}/8: ${prompt.steps![stage].detail}`);
      expect(prompt.steps!.map(step => step.label)).toEqual(labels);
      expect(prompt.steps![stage].status).toBe('active');
      expect(prompt.steps![stage].label).toBe(labels[stage]);
      signedStages.push(stage);
      const hash = hashFor(stage);
      complete = stage === 7;
      stage += 1;
      return hash;
    });
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    try {
      renderToStaticMarkup(<Harness />);
      await captured.current!.registerArtist();
      expect(feedback[feedback.length - 1]?.title).toBe('Artist registered');
      expect(signedStages).toEqual(Array.from({ length: 8 - Math.max(1, initialStage) }, (_, index) => Math.max(1, initialStage) + index));
      expect(runtime.createRuntime).toHaveBeenCalledTimes(initialStage === 0 ? 1 : 0);
      if (initialStage === 0) expect(runtime.createRuntime).toHaveBeenCalledWith(deployments.factory);
      expect(runtime.installRuntimeStep.mock.calls).toEqual(signedStages.map(() => [deployments.factory]));
      expect(runtime.waitForTransaction).toHaveBeenCalledTimes(signedStages.length + (initialStage === 0 ? 1 : 0));
      const steps = feedback[feedback.length - 1]!.steps!;
      expect(steps).toHaveLength(8);
      expect(steps.every(step => step.status === 'complete')).toBe(true);
      for (const signed of signedStages) expect(steps[signed].txHash).toBe(hashFor(signed));
      if (initialStage === 0) expect(feedback[0].message).toContain('8 clear approvals');
      else expect(feedback[0].steps![initialStage].label).toBe(labels[initialStage]);
      expect(JSON.stringify(feedback)).not.toMatch(/Attach ownership to music|ownership record that can move/);
    } finally {
      runtime.resolveArtistRuntime.mockResolvedValue(address);
    }
  });
  it.each([null, '0x0000000000000000000000000000000000000002'] as const)(
    'shows the signing account funding action for an unfunded setup step (%s)',
    async pending => {
      const feedback: TransactionFeedback[] = [];
      const artist = '0x0000000000000000000000000000000000000001';
      const fundingAddress = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';
      const raw = 'Dry-run failed: Revive.StorageDepositNotEnoughFunds';
      const deps = publicationDeps({
        factoryAddress: deployments.factory,
        directoryAddress: deployments.directory,
        activeEvmAddress: artist,
        connectedWallet: { method: 'product-host', label: 'Artist', evmAddress: artist, substrateAddress: fundingAddress },
        setTransactionFeedback: next => {
          if (typeof next !== 'function' && next) feedback.push(next);
        }
      });
      const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
      function Harness() {
        captured.current = useArtistConsole(deps);
        return null;
      }
      runtime.resolveArtistRuntime.mockResolvedValueOnce(null);
      runtime.pendingRuntimeOf.mockResolvedValueOnce(pending);
      if (pending) {
        runtime.pendingRuntimeOf.mockResolvedValueOnce(pending);
        runtime.pendingRuntimeStageOf.mockResolvedValueOnce(3).mockResolvedValueOnce(3);
      }
      const failedWrite = pending ? runtime.installRuntimeStep : runtime.createRuntime;
      failedWrite.mockRejectedValueOnce(new ArtistRuntimeStorageFundsError(new Error(raw)));

      renderToStaticMarkup(<Harness />);
      await captured.current!.registerArtist();
      const failure = feedback[feedback.length - 1];
      expect(failure).toMatchObject({
        title: 'Add test PAS to continue',
        facts: [
          { label: 'Artist funding address', value: fundingAddress, copyValue: fundingAddress },
          { label: 'Paseo Asset Hub', href: 'https://faucet.polkadot.io/paseo?parachain=1000' }
        ],
        technicalFacts: expect.arrayContaining([expect.objectContaining({ label: 'Details', value: raw })])
      });
      expect(failure.message).toContain('before submission');
      expect(failure.message).not.toContain('StorageDepositNotEnoughFunds');
      expect(runtime.waitForTransaction).not.toHaveBeenCalled();
      expect(failedWrite).toHaveBeenCalledTimes(1);
      expect(pending ? runtime.createRuntime : runtime.installRuntimeStep).not.toHaveBeenCalled();
    }
  );

  it.each(['0.00000000011', '0.0000000000000000001'])('rejects an inexact Classic price before preparing assets or asking for approval: %s', async priceDot => {
    const deps = publicationDeps({
      factoryAddress: '0x0000000000000000000000000000000000000003',
      directoryAddress: '0x0000000000000000000000000000000000000004',
      accessMode: 'classic',
      priceDot
    });
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);
    await captured.current!.registerRights();
    expect(uploads.audio).not.toHaveBeenCalled();
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
  it('keeps a newer approval visible when a refreshed artist space cannot receive a share', async () => {
    const other: TransactionFeedback = { tone: 'pending', title: 'Payment', message: 'Other task' };
    let panel: TransactionFeedback | null = null;
    const deps = publicationDeps({
      factoryAddress: deployments.factory,
      directoryAddress: deployments.directory,
      royaltyBps: 7500,
      additionalRoyaltySplits: [{ id: 'piano', label: 'Piano', recipient: '0x0000000000000000000000000000000000000002', bps: 2500 }],
      setTransactionFeedback: value => {
        panel = typeof value === 'function' ? value(panel) : value;
      }
    });
    let complete!: (value: string) => void;
    const delay = new Promise<string>(resolve => {
      complete = resolve;
    });
    runtime.resolveArtistRuntime.mockImplementationOnce(() => delay);
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);
    const checking = captured.current!.registerRights();
    expect(panel).toMatchObject({ operationKind: 'publication', tone: 'pending' });
    panel = other;
    complete('0x0000000000000000000000000000000000000002');
    await checking;
    expect(panel).toBe(other);
    expect(uploads.audio).not.toHaveBeenCalled();
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
  it.each(['0x' + '00'.repeat(20), '0x0000000000000000000000000000000000000002', 'wrong', ''])(
    'blocks an invalid payment recipient before using the artist quota (%s)',
    async recipient => {
      let feedback: TransactionFeedback | null = null;
      const deps = publicationDeps({
        setTransactionFeedback: value => {
          feedback = typeof value === 'function' ? value(feedback) : value;
        },
        factoryAddress: '0x0000000000000000000000000000000000000003',
        directoryAddress: '0x0000000000000000000000000000000000000004',
        royaltyBps: 7500,
        additionalRoyaltySplits: [{ id: 'piano', label: 'Piano', recipient, bps: recipient ? 2500 : 0 }]
      });
      const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
      function Harness() {
        captured.current = useArtistConsole(deps);
        return null;
      }
      renderToStaticMarkup(<Harness />);
      await captured.current!.registerRights();
      expect(uploads.audio).not.toHaveBeenCalled();
      expect(uploads.cover).not.toHaveBeenCalled();
      expect(uploads.metadata).not.toHaveBeenCalled();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
      expect(feedback).toMatchObject({ tone: 'error', title: 'Payment split incomplete' });
    }
  );
  it.each([
    { title: 'A\0B' },
    { description: 'Caption\ud800' },
    { title: 'T'.repeat(201) },
    { description: 'D'.repeat(2001) },
    { artistName: 'B'.repeat(201) },
    { artistName: '   ' },
    { title: '' },
    { description: '  ' },
    { artistName: '🎶'.repeat(201) }
  ])('rejects invalid text before upload and retains prepared music: %j', async invalid => {
    const deps = publicationDeps(invalid);
    const audio = Promise.resolve('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
    const cover = Promise.resolve('cover-cid');
    deps.audioUploadRef.current = audio;
    deps.coverUploadRef.current = cover;
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      await captured.current!.registerRights();
      expect(deps.setTransactionFeedback).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Complete your track details' }));
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(runtime.ensureContract).not.toHaveBeenCalled();
      expect(runtime.resolveArtistRuntime).not.toHaveBeenCalled();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
      expect(uploads.audio).not.toHaveBeenCalled();
      expect(uploads.cover).not.toHaveBeenCalled();
      expect(uploads.metadata).not.toHaveBeenCalled();
      expect(deps.audioUploadRef.current).toBe(audio);
      expect(deps.coverUploadRef.current).toBe(cover);
      Object.assign(deps, { title: ' Signal ', artistName: ' Thot Nzeng ', description: ' A release note. ' });
      renderToStaticMarkup(<Harness />);
      uploads.metadata.mockResolvedValue('metadata-cid');
      await captured.current!.registerRights();
      expect(uploads.audio).not.toHaveBeenCalled();
      expect(uploads.cover).not.toHaveBeenCalled();
      expect(uploads.metadata).toHaveBeenCalledWith(
        expect.objectContaining({ track: expect.objectContaining({ title: 'Signal', artistName: 'Thot Nzeng', description: 'A release note.' }) }),
        expect.any(String),
        expect.any(Object),
        undefined
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
  it('submits exactly the normalized name and text saved in public metadata', async () => {
    const deps = publicationDeps({
      factoryAddress: '0x0000000000000000000000000000000000000003',
      directoryAddress: '0x0000000000000000000000000000000000000004',
      title: ' Signal ',
      artistName: ' Thot Nzeng ',
      description: ' A release note. '
    });
    deps.audioUploadRef.current = Promise.resolve('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
    deps.coverUploadRef.current = Promise.resolve('cover-cid');
    uploads.metadata.mockResolvedValue('metadata-cid');
    runtime.registerTrack.mockRejectedValueOnce(new Error('Approval declined for test'));
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);
    await captured.current!.registerRights();
    const manifest = uploads.metadata.mock.calls[0][0];
    expect(manifest.track).toMatchObject({ title: 'Signal', artistName: 'Thot Nzeng', description: 'A release note.' });
    expect(runtime.registerTrack).toHaveBeenCalledWith(
      '0x0000000000000000000000000000000000000002',
      expect.objectContaining({
        title: manifest.track.title,
        artistName: manifest.track.artistName,
        description: manifest.track.description
      }),
      expect.any(Function)
    );
  });

  it('lets the artist retry the same draft after a Host signing rejection and then shows the Bulletin refill', async () => {
    const feedbackStates: Array<TransactionFeedback | null> = [];
    const latestFeedback = () => feedbackStates[feedbackStates.length - 1];
    const deps = publicationDeps({
      coverFile: null,
      setTransactionFeedback: next => {
        feedbackStates.push(typeof next === 'function' ? next(latestFeedback() ?? null) : next);
      }
    });
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);

    uploads.audio.mockRejectedValueOnce(new ProductHostSigningAllowanceError(new Error('Raw Host payload'))).mockRejectedValueOnce(
      new PublicationCapacityError({
        kind: 'bulletin-quota',
        account: '5'.repeat(48),
        genesis: `0x${'ab'.repeat(32)}`,
        transactions: 4,
        storageBytes: '0',
        renewalBytes: '0'
      })
    );

    await captured.current!.registerRights();
    const failure = latestFeedback();
    expect(failure).toMatchObject({
      title: 'Polkadot sign-in needs attention',
      facts: [expect.objectContaining({ value: 'Pair your device' })],
      technicalFacts: expect.arrayContaining([expect.objectContaining({ label: 'Signing transport' })]),
      recoveryAction: { label: 'Retry with this draft' }
    });
    expect(failure?.message).not.toContain('Raw Host payload');
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();

    failure?.recoveryAction?.run();
    await vi.waitFor(() => expect(latestFeedback()).toMatchObject({ title: 'More space is needed for music' }));
    expect(uploads.audio).toHaveBeenCalledTimes(2);
    expect(uploads.audio.mock.calls[1]?.[1]).toBe(deps.draftAudio?.hash);
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });

  it('keeps errors terminal despite late progress and reuses durable audio on retry', async () => {
    const feedbackStates: Array<TransactionFeedback | null> = [];
    const setTransactionFeedback = vi.fn<UseArtistConsoleDeps['setTransactionFeedback']>(next => {
      feedbackStates.push(typeof next === 'function' ? next(feedbackStates[feedbackStates.length - 1] ?? null) : next);
    });
    const refreshCatalogFromRegistry = vi.fn<UseArtistConsoleDeps['refreshCatalogFromRegistry']>(async () => []);
    const setAudioCID = vi.fn<UseArtistConsoleDeps['setAudioCID']>();
    const setCoverCID = vi.fn<UseArtistConsoleDeps['setCoverCID']>();
    const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };

    const deps = publicationDeps({ setTransactionFeedback, refreshCatalogFromRegistry, setAudioCID, setCoverCID });

    // A stale caller must not restore the retired direct-upload/signing path.
    // This wallet intentionally has no Substrate signer.
    Object.assign(deps, { uploadToBulletinEnabled: true, activeSubstrateAddress: null, activeSubstrateSigner: null });

    function Harness() {
      captured.current = useArtistConsole(deps);
      return null;
    }

    renderToStaticMarkup(<Harness />);
    const artistConsole = captured.current;
    let progress: BackendUploadIdentity['onAudioPreparation'];
    let finish!: (upload: ProtectedAudioUpload) => void;
    let markStarted!: () => void;
    const started = new Promise<void>(resolve => {
      markStarted = resolve;
    });
    uploads.audio.mockImplementation((_audio, _hash, identity: BackendUploadIdentity) => {
      progress = identity.onAudioPreparation;
      markStarted();
      return new Promise<ProtectedAudioUpload>(resolve => {
        finish = resolve;
      });
    });
    let rejectCover!: (reason: Error) => void;
    uploads.cover
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectCover = reject;
          })
      )
      .mockResolvedValue('cover-cid');
    uploads.metadata.mockResolvedValue('metadata-cid');
    const first = artistConsole!.registerRights();
    await started;
    const other: TransactionFeedback = { operationId: 'payment:another-task', tone: 'pending', title: 'Approve payment', message: 'Waiting for approval' };
    setTransactionFeedback(other);
    progress?.('encoding');
    expect(feedbackStates[feedbackStates.length - 1]).toBe(other);
    setTransactionFeedback(null);
    rejectCover(new Error('Cover storage unavailable'));
    // A second click before React rerenders must not create another attempt.
    await artistConsole!.registerRights();
    await first;
    const failed = feedbackStates[feedbackStates.length - 1]!;
    expect(failed).toMatchObject({ tone: 'error', title: 'Publication needs attention', operationKind: 'publication' });
    expect(failed.message).toContain('Cover storage unavailable');
    progress?.('encoding');
    progress?.('publishing');
    expect(feedbackStates[feedbackStates.length - 1]).toBe(failed);
    const retry = artistConsole!.registerRights();
    progress?.('ready');
    finish('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
    await retry;
    expect(uploads.audio).toHaveBeenCalledTimes(1);
    expect(uploads.cover).toHaveBeenCalledTimes(2);
    expect(uploads.metadata).toHaveBeenCalledTimes(1);
    expect(feedbackStates[feedbackStates.length - 1]).toMatchObject({ tone: 'success', title: 'Track ready' });
    expect(feedbackStates[feedbackStates.length - 1]!.operationId).not.toEqual(failed.operationId);
    expect(archive.checkBulletinAuthorization).not.toHaveBeenCalled();
    expect(archive.encodeBulletinJson).not.toHaveBeenCalled();
    expect(archive.uploadToBulletin).not.toHaveBeenCalled();

    // A storage recovery barrier must reach the artist unchanged; reconnecting
    // a wallet cannot reconcile an already-broadcast storage transaction.
    deps.audioUploadRef!.current = null;
    const discard = vi.fn(async () => {
      throw Object.assign(new Error('Storage recovery required'), { code: 'STREAMING_RECOVERY_REQUIRED' });
    });
    uploads.audio.mockRejectedValueOnce(new AudioPreparationError('Preparation reached its retry limit', discard, false));
    await artistConsole!.registerRights();
    const needsRecovery = feedbackStates[feedbackStates.length - 1]!;
    expect(needsRecovery.recoveryAction).toMatchObject({ label: 'Review deletion', confirmPreparationRemoval: { title: 'Guarded release' } });
    needsRecovery.recoveryAction!.run();
    await vi.waitFor(() => {
      const refusal = feedbackStates[feedbackStates.length - 1]!;
      expect(refusal.title).toBe('Preparation is still saved');
      expect(refusal.message).toContain('Dotify operator');
      expect(refusal.message).not.toContain('Reconnect');
    });
    expect(discard).toHaveBeenCalledTimes(1);
  });
});

it('shows confirmed audio progress, then keeps the cover step visible until it finishes', async () => {
  let feedback: TransactionFeedback | null = null;
  let audioProgress: BackendUploadIdentity['onAudioPreparation'];
  let finishAudio!: (upload: ProtectedAudioUpload) => void;
  let finishCover!: (cid: string) => void;
  const artist = '0x0000000000000000000000000000000000000001';
  const deps = publicationDeps({
    currentChainId: 420420417,
    connectedWallet: {
      method: 'extension',
      label: 'Artist',
      evmAddress: artist,
      keyRequestSigner: { address: artist, signMessage: async () => '0x1234' }
    },
    setTransactionFeedback: value => {
      feedback = typeof value === 'function' ? value(feedback) : value;
    }
  });
  const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
  function Harness() {
    captured.current = useArtistConsole(deps);
    return null;
  }
  uploads.backend.mockReturnValueOnce(true);
  uploads.audio.mockImplementationOnce((_audio, _hash, identity: BackendUploadIdentity) => {
    audioProgress = identity.onAudioPreparation;
    return new Promise<ProtectedAudioUpload>(resolve => {
      finishAudio = resolve;
    });
  });
  uploads.cover.mockImplementationOnce(
    () =>
      new Promise<string>(resolve => {
        finishCover = resolve;
      })
  );
  uploads.metadata.mockResolvedValueOnce('metadata-cid');

  renderToStaticMarkup(<Harness />);
  const publication = captured.current!.registerRights();
  await vi.waitFor(() => expect(uploads.audio).toHaveBeenCalledOnce());
  expect(uploads.cover).not.toHaveBeenCalled();

  audioProgress?.('publishing', { storedBlocks: 2, totalBlocks: 3 });
  expect(feedback).toMatchObject({ title: 'Saving your audio', message: '66% of audio blocks confirmed' });
  audioProgress?.('ready');
  expect(feedback).toMatchObject({ message: 'Checking your saved audio' });
  finishAudio('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));

  await vi.waitFor(() => expect(uploads.cover).toHaveBeenCalledOnce());
  expect(feedback).toMatchObject({ title: 'Saving your cover', message: 'Your audio is saved. Dotify is uploading the cover for this track.' });
  audioProgress?.('publishing', { storedBlocks: 3, totalBlocks: 3 });
  expect(feedback).toMatchObject({ title: 'Saving your cover' });
  expect(uploads.metadata).not.toHaveBeenCalled();

  finishCover('cover-cid');
  await publication;
  expect(uploads.metadata).toHaveBeenCalledOnce();
});

it('presents a copyable Bulletin refill and resumes the same release without uploading audio again', async () => {
  let feedback: TransactionFeedback | null = null;
  const deps = publicationDeps({
    setTransactionFeedback: value => {
      feedback = typeof value === 'function' ? value(feedback) : value;
    }
  });
  const account = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';
  uploads.audio.mockResolvedValue('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
  uploads.cover
    .mockRejectedValueOnce(
      new PublicationCapacityError({
        kind: 'bulletin-quota',
        account,
        genesis: `0x${'ab'.repeat(32)}`,
        transactions: 1,
        storageBytes: '0',
        renewalBytes: '256'
      })
    )
    .mockResolvedValue('cover-cid');
  uploads.metadata.mockResolvedValue('metadata-cid');
  const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
  function Harness() {
    captured.current = useArtistConsole(deps);
    return null;
  }

  renderToStaticMarkup(<Harness />);
  await captured.current!.registerRights();
  const blocked = feedback as TransactionFeedback | null;
  expect(blocked).toMatchObject({
    title: 'More space is needed for music',
    recoveryAction: { label: 'Check capacity and retry' }
  });
  expect(blocked!.facts?.[0]?.copyValue).toContain('Extra renewal bytes: 256');
  expect(blocked!.technicalFacts).toEqual(
    expect.arrayContaining([
      { label: 'Extra transactions', value: '1' },
      { label: 'Extra renewal bytes', value: '256' },
      expect.objectContaining({ label: 'Music storage account', value: account })
    ])
  );
  expect(blocked!.technicalFacts?.some(fact => fact.label === 'Extra storage bytes')).toBe(false);
  expect(uploads.metadata).not.toHaveBeenCalled();
  await captured.current!.registerRights();
  expect(uploads.audio).toHaveBeenCalledTimes(1);
  expect(uploads.cover).toHaveBeenCalledTimes(2);
  expect(uploads.metadata).toHaveBeenCalledTimes(1);
});

it('waits for the artist to resume an unconfirmed upload and keeps the original recording', async () => {
  let feedback: TransactionFeedback | null = null;
  const latest = () => feedback!;
  const deps = publicationDeps({
    coverFile: null,
    setTransactionFeedback: value => {
      feedback = typeof value === 'function' ? value(feedback) : value;
    }
  });
  uploads.audio.mockRejectedValueOnce(new UploadUnconfirmed()).mockRejectedValueOnce(new AudioPreparationPending(undefined, vi.fn()));
  await mountedStudio(async visit => {
    const studio = await visit(deps);
    await act(async () => studio.registerRights());
    const interrupted = latest();
    expect(interrupted).toMatchObject({
      tone: 'error',
      title: 'Upload unconfirmed',
      message: 'Keep Dotify open. Resuming may send the file again.',
      recoveryAction: { label: 'Resume preparation' }
    });
    expect(interrupted.steps).toBeUndefined();
    expect(interrupted.recoveryAction?.checkPreparation).toBeUndefined();
    const fr = useStudioCopy.forLanguage('fr');
    expect(fr.known(interrupted.title)).toBe('Envoi non confirmé');
    expect(fr.known(interrupted.message)).toBe('Garde Dotify ouvert. Si tu reprends, Dotify pourra renvoyer le fichier.');
    expect(fr.known(interrupted.recoveryAction!.label)).toBe('Reprendre la préparation');
    const next = await visit(deps);
    expect(next.isRegistering).toBe(false);
    expect(next.rightsStatus).toBe(interrupted.message);
    expect(uploads.audio).toHaveBeenCalledOnce();
    await act(async () => interrupted.recoveryAction!.run());
    expect(uploads.audio).toHaveBeenCalledTimes(2);
    expect(uploads.audio.mock.calls[1].slice(0, 2)).toEqual(uploads.audio.mock.calls[0].slice(0, 2));
    expect(latest()).toMatchObject({ tone: 'pending', title: 'Recording received', recoveryAction: { label: 'Check preparation', checkPreparation: true } });
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
});

it('presents a saved background preparation as pending with an explicit same-draft check', async () => {
  const deps = publicationDeps();
  const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
  function Harness() {
    captured.current = useArtistConsole(deps);
    return null;
  }
  renderToStaticMarkup(<Harness />);
  uploads.audio.mockRejectedValueOnce(new AudioPreparationPending(undefined, vi.fn()));
  uploads.cover.mockResolvedValue('cover-cid');
  await captured.current!.registerRights();
  const calls = vi.mocked(deps.setTransactionFeedback).mock.calls;
  const setter = calls[calls.length - 1]?.[0];
  const feedback = (typeof setter === 'function' ? setter(null) : setter) as TransactionFeedback;
  expect(feedback).toMatchObject({ tone: 'pending', title: 'Recording received', recoveryAction: { label: 'Check preparation' } });
  expect(feedback.message).toContain('still being prepared');
  expect(feedback.message).not.toContain('No track was published');
  expect(uploads.metadata).not.toHaveBeenCalled();
  expect(runtime.registerTrack).not.toHaveBeenCalled();
});

it.each(['missing', 'other-account', 'other-network', 'room', 'wallet-mismatch'])(
  'rejects an unowned publication source before storage or approval (%s)',
  async reason => {
    const deps = publicationDeps({ directoryAddress: deployments.directory, factoryAddress: deployments.factory });
    const other = '0x0000000000000000000000000000000000000002';
    if (reason === 'missing') deps.draftAudio = null;
    if (reason === 'other-network') deps.currentChainId = 42;
    if (reason === 'other-account') {
      deps.activeEvmAddress = other;
      deps.connectedWallet = { method: 'extension', label: 'B', evmAddress: other };
    }
    if (reason === 'room') deps.draftBlocked = true;
    if (reason === 'wallet-mismatch') {
      deps.connectedWallet = { method: 'extension', label: 'B', evmAddress: other };
      deps.draftAudio = { ...deps.draftAudio!, scope: releaseScopeFor(deps) };
    }
    // A legacy caller might still hold a listener URL and hash, or even the
    // previous artist's prepared promise. None constitutes an import.
    Object.assign(deps, { audioSource: 'blob:listener', fileHash: '0x1234' });
    deps.audioUploadRef.current = Promise.resolve('prepared-by-someone-else');
    let studio!: ReturnType<typeof useArtistConsole>;
    function Harness() {
      studio = useArtistConsole(deps);
      return null;
    }
    renderToStaticMarkup(<Harness />);
    await studio.registerRights();
    expect(runtime.resolveArtistRuntime).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
    expect(uploads.audio).not.toHaveBeenCalled();
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
  }
);

async function mountedStudio(
  test: (visit: (deps: UseArtistConsoleDeps) => Promise<ReturnType<typeof useArtistConsole>>, unmount: () => void) => Promise<void>
) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, location: { search: '' } }));
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  let studio!: ReturnType<typeof useArtistConsole>;
  function Probe({ deps }: { deps: UseArtistConsoleDeps }) {
    const current = useArtistConsole(deps);
    useLayoutEffect(() => {
      studio = current;
    });
    return null;
  }
  try {
    await test(
      async deps => {
        await act(async () => {
          root.render(
            <StrictMode>
              <Probe deps={deps} />
            </StrictMode>
          );
        });
        return studio;
      },
      () => act(() => root.render(null))
    );
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
}

function approvedDraft(audioRef = 'dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44)) {
  const account = '0x0000000000000000000000000000000000000001';
  const address = '0x0000000000000000000000000000000000000002';
  const finished = vi.fn();
  let feedback: TransactionFeedback | null = null;
  const refresh = vi.fn<UseArtistConsoleDeps['refreshCatalogFromRegistry']>();
  const first = publicationDeps({
    directoryAddress: deployments.directory,
    factoryAddress: deployments.factory,
    coverFile: null,
    title: ' After  rain ',
    accessMode: 'classic',
    priceDot: '0.5',
    audioUploadRef: { current: Promise.resolve(audioRef) },
    refreshCatalogFromRegistry: refresh,
    onReleasePublished: finished,
    setTransactionFeedback: value => {
      feedback = typeof value === 'function' ? value(feedback) : value;
    }
  });
  const hash = first.draftAudio!.hash;
  const exact: CatalogTrack = {
    id: `${address}:${hash}`,
    hash,
    active: true,
    source: 'artist',
    artistAddress: account,
    zone: 'Registry',
    durationLabel: 'ready',
    bulletinRef: '',
    encrypted: true,
    title: 'After  rain',
    artist: first.artistName,
    description: first.description,
    audioRef,
    imageRef: `dotify:cover:${hash}`,
    metadataRef: 'ipfs://metadata-cid',
    artistContractRef: `dotify:self-certified:${hash}`,
    accessMode: 'classic',
    priceDot: '0.5',
    pricePlanck: 500000000000000000n,
    personhoodLevel: 'DIM1',
    royaltyBps: 10000,
    royaltySplits: [{ recipient: account, label: 'Artist', bps: 10000 }]
  };
  first.artistTracks = [exact];
  uploads.metadata.mockResolvedValueOnce('metadata-cid');
  vi.stubGlobal('document', new EventTarget());
  return { first, account, address, hash, exact, refresh, finished, audioRef, feedback: () => feedback } as const;
}

it.each(['ready', 'changed file', 'unknown', 'still pending'] as const)('checks only the submitted audio before a separate Publish (%s)', async outcome => {
  const { first: source, feedback, audioRef, finished } = approvedDraft();
  const first = hostedDraft(source.setTransactionFeedback);
  first.onReleasePublished = finished;
  uploads.backend.mockReturnValueOnce(true);
  first.coverFile = new File(['cover'], 'cover.png', { type: 'image/png' });
  let settle!: (audio: string) => void;
  const check = vi.fn(
    () =>
      new Promise<string>(resolve => {
        settle = resolve;
      })
  );
  uploads.audio.mockRejectedValueOnce(new AudioPreparationPending(undefined, check));
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    await act(async () => studio.registerRights());
    const pending = feedback()!;
    const lookup = pending.recoveryAction!.run;
    await visit({ ...first, transactionFeedback: pending });
    if (outcome === 'unknown') check.mockRejectedValueOnce(new Error('private: the job is missing'));
    if (outcome === 'still pending') check.mockRejectedValueOnce(new AudioPreparationPending(undefined, check));
    await act(async () => {
      lookup();
      lookup();
    });
    expect(check).toHaveBeenCalledOnce();
    if (outcome === 'ready' || outcome === 'changed file') {
      expect(feedback()).toMatchObject({ tone: 'pending', title: 'Checking preparation' });
      const draftAudio = outcome === 'ready' ? first.draftAudio : { ...first.draftAudio!, file: new File(['next'], 'next.mp3') };
      await visit({ ...first, draftAudio, transactionFeedback: feedback() });
      await act(async () => settle(audioRef));
    }
    await act(async () => lookup());
    if (outcome === 'ready') {
      expect(feedback()).toMatchObject({ tone: 'success', title: 'Music ready' });
      await expect(first.audioUploadRef.current).resolves.toBe(audioRef);
    } else {
      expect(first.audioUploadRef.current).toBeNull();
      if (outcome === 'changed file') expect(feedback()).toBeNull();
      if (outcome === 'still pending') expect(feedback()).toMatchObject({ tone: 'pending', recoveryAction: { label: 'Check preparation' } });
      if (outcome === 'unknown') {
        expect(feedback()).toMatchObject({ tone: 'error', message: expect.stringContaining('send the file again') });
        expect(JSON.stringify(feedback())).not.toContain('private');
      }
    }
    expect(check).toHaveBeenCalledOnce();
    expect(uploads.audio).toHaveBeenCalledOnce();
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
  });
});

it.each(['capacity', 'operator review', 'sign in'] as const)('shows a confirmed preparation decision without a write (%s)', async outcome => {
  const { first: source, feedback } = approvedDraft();
  const first = hostedDraft(source.setTransactionFeedback);
  uploads.backend.mockReturnValueOnce(true);
  const review = 'Dotify is keeping these files for review. Contact the Dotify team before trying again.';
  const check = vi
    .fn()
    .mockRejectedValueOnce(
      outcome === 'capacity'
        ? new PublicationCapacityError({ kind: 'release-slots', scope: 'artist' })
        : outcome === 'operator review'
          ? new AudioPreparationError(review, undefined, false)
          : new AudioPreparationPending('Sign in to check this recording.', vi.fn(), true)
    );
  uploads.audio.mockRejectedValueOnce(new AudioPreparationPending(undefined, check));
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    await act(async () => studio.registerRights());
    const pending = feedback()!;
    await visit({ ...first, transactionFeedback: pending });
    await act(async () => pending.recoveryAction!.run());
    if (outcome === 'capacity') expect(feedback()).toMatchObject({ tone: 'error', title: 'Your artist account has reached its track limit' });
    if (outcome === 'operator review') expect(feedback()).toMatchObject({ tone: 'error', message: review });
    if (outcome === 'sign in') expect(feedback()).toMatchObject({ recoveryAction: { label: 'Sign in and check' } });
    else expect(feedback()!.recoveryAction).toBeUndefined();
    expect(check).toHaveBeenCalledOnce();
    expect(uploads.audio).toHaveBeenCalledOnce();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
});

it.each(['upload', 'refusal', 'revert'] as const)('leaves a separate payment in control then returns the %s result without retrying', async outcome => {
  const { first, feedback, refresh, finished } = approvedDraft();
  const payment: TransactionFeedback = { operationId: 'other', tone: 'pending', title: 'Review payment', message: '' };
  if (outcome === 'upload') {
    first.audioUploadRef.current = null;
    uploads.audio.mockImplementationOnce(async () => {
      first.setTransactionFeedback(payment);
      throw new UploadUnconfirmed();
    });
  } else {
    runtime.registerTrack.mockImplementationOnce(async (_runtime, _registration, submitting) => {
      submitting();
      first.setTransactionFeedback(payment);
      if (outcome === 'refusal') throw Object.assign(new Error('private rejection'), { code: 4001 });
      throw new RuntimeTransactionReverted('Track rejected');
    });
  }
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    await act(async () => studio.registerRights());
    expect(feedback()).toBe(payment);
    const behind = await visit({ ...first, transactionFeedback: payment });
    first.setTransactionFeedback(null);
    await visit({ ...first, transactionFeedback: null });
    expect(feedback()).toMatchObject({
      resumeMinimized: true,
      title: outcome === 'refusal' ? 'Publication declined' : outcome === 'revert' ? 'Publication needs attention' : 'Upload unconfirmed'
    });
    if (outcome === 'upload') {
      expect(behind.rightsStatus).toContain('Resuming may send the file again');
      expect(feedback()?.recoveryAction?.label).toBe('Resume preparation');
      expect(uploads.audio).toHaveBeenCalledOnce();
    }
    expect(runtime.registerTrack).toHaveBeenCalledTimes(outcome === 'upload' ? 0 : 1);
    expect(refresh).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
  });
});

it('retires the first result before a different title is declined in the same visit', async () => {
  const { first, feedback, exact, refresh, finished } = approvedDraft();
  refresh.mockResolvedValueOnce([exact]);
  runtime.registerTrack.mockResolvedValueOnce('0x1234').mockImplementationOnce(async (_runtime, _registration, submitting) => {
    submitting();
    throw Object.assign(new Error('private refusal'), { code: 4001 });
  });
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    await act(async () => studio.registerRights());
    expect(feedback()?.title).toBe('Track published');
    const changed = { ...first, title: 'Second title' };
    const next = await visit({ ...changed, transactionFeedback: feedback() });
    await act(async () => next.registerRights());
    expect(feedback()?.title).toBe('Publication declined');
    await visit({ ...changed, transactionFeedback: feedback() });
    first.setTransactionFeedback(null);
    await visit({ ...changed, transactionFeedback: null });
    expect(feedback()).toBeNull();
    expect(finished).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
  });
});

it('returns a reverted approval only to the artist who submitted it', async () => {
  const { first, address, feedback, refresh, finished } = approvedDraft();
  let revert!: () => void;
  runtime.registerTrack.mockResolvedValueOnce('0x1234');
  runtime.waitForTransaction.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        revert = () => reject(new RuntimeTransactionReverted('private provider text'));
      })
  );
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    let approval!: Promise<void>;
    await act(async () => {
      approval = studio.registerRights();
    });
    expect(feedback()?.txHash).toBe('0x1234');
    const other = { ...first, activeEvmAddress: address, connectedWallet: { method: 'extension' as const, label: 'B', evmAddress: address } };
    await visit({ ...other, transactionFeedback: feedback() });
    expect(feedback()).toBeNull();
    await act(async () => {
      revert();
      await approval;
    });
    await visit({ ...other, transactionFeedback: feedback() });
    expect(feedback()).toBeNull();
    await visit({ ...first, transactionFeedback: null });
    expect(feedback()).toMatchObject({ title: 'Publication needs attention', txHash: '0x1234', resumeMinimized: true });
    expect(feedback()?.recoveryAction).toBeUndefined();
    expect(JSON.stringify(feedback())).not.toContain('private provider text');
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
    expect(runtime.waitForTransaction).toHaveBeenCalledOnce();
    expect(refresh).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
  });
});

it.each(['return', 'replace file', 'sign-in refusal'] as const)('handles a displaced preparation on %s without sending again', async outcome => {
  const { first, feedback } = approvedDraft();
  const payment: TransactionFeedback = { operationId: 'other', tone: 'pending', title: 'Review payment', message: '' };
  first.audioUploadRef.current = null;
  uploads.audio.mockImplementationOnce(async () => {
    first.setTransactionFeedback(payment);
    if (outcome === 'sign-in refusal') throw Object.assign(new Error('private account details'), { code: 4001 });
    throw new AudioPreparationPending(undefined, vi.fn());
  });
  await mountedStudio(async visit => {
    const studio = await visit({ ...first, transactionFeedback: null });
    await act(async () => studio.registerRights());
    expect(feedback()).toBe(payment);
    const behind = await visit({ ...first, transactionFeedback: payment });
    if (outcome === 'sign-in refusal') expect(behind.rightsStatus).not.toContain('private');
    const draftAudio = outcome === 'replace file' ? { ...first.draftAudio!, file: new File(['new'], 'new.mp3') } : first.draftAudio;
    first.setTransactionFeedback(null);
    await visit({ ...first, draftAudio, transactionFeedback: null });
    if (outcome === 'replace file') expect(feedback()).toBeNull();
    else if (outcome === 'sign-in refusal') {
      expect(feedback()).toMatchObject({ title: 'Sign-in declined', tone: 'error', resumeMinimized: true });
      expect(JSON.stringify(feedback())).not.toContain('private');
    } else {
      expect(feedback()).toMatchObject({
        title: 'Recording received',
        tone: 'pending',
        resumeMinimized: true,
        recoveryAction: { label: 'Check preparation' }
      });
    }
    expect(uploads.audio).toHaveBeenCalledOnce();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
});

it('confirms only the submitted recording after an account round trip, without another upload or signature', async () => {
  const { first, account, address, hash, exact, refresh, finished, audioRef, feedback } = approvedDraft();
  let resolve!: (value: CatalogTrack[]) => void;
  refresh
    .mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    )
    .mockResolvedValueOnce([{ ...exact, imageRef: 'ipfs://different' }])
    .mockResolvedValueOnce([exact]);
  runtime.registerTrack.mockResolvedValueOnce('0x1234');
  await mountedStudio(async visit => {
    const studio = await visit(first);
    await act(async () => studio.registerRights());
    expect(runtime.registerTrack).toHaveBeenCalledWith(
      address,
      expect.objectContaining({
        contentHash: hash,
        title: exact.title,
        audioRef,
        imageRef: exact.imageRef,
        metadataRef: exact.metadataRef,
        artistContractRef: exact.artistContractRef,
        accessMode: 1,
        pricePlanck: exact.pricePlanck
      }),
      expect.any(Function)
    );
    expect(refresh).toHaveBeenCalledWith(undefined, { fresh: true, confirmPublication: { runtime: address, account } });
    expect(finished).not.toHaveBeenCalled();
    const second = await visit({ ...first, activeEvmAddress: address, connectedWallet: { method: 'extension', label: 'B', evmAddress: address } });
    expect(second.publicationVisibility).toBeNull();
    expect(feedback()).toBeNull();
    await visit(first);
    await act(async () => resolve([exact]));
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(finished).not.toHaveBeenCalled();
    expect(feedback()).toMatchObject({ tone: 'pending', message: expect.stringContaining('without resubmitting') });
    const pending = await visit(first);
    await act(async () => pending.registerRights());
    await act(async () => pending.publicationVisibility!.check());
    expect(finished).toHaveBeenCalledExactlyOnceWith(account, hash, true);
    expect(feedback()).toMatchObject({ tone: 'success', title: 'Track published' });
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
    expect(runtime.waitForTransaction).toHaveBeenCalledOnce();
    expect(uploads.metadata).toHaveBeenCalledOnce();
    expect(uploads.audio).not.toHaveBeenCalled();
    expect(uploads.cover).not.toHaveBeenCalled();
  });
});

it.each(['reference', 'no reference'] as const)('checks a lost publication response with %s without another write', async kind => {
  const { first, exact, refresh, finished, feedback } = approvedDraft();
  const tx = '0x' + '77'.repeat(32);
  if (kind === 'reference') {
    runtime.registerTrack.mockResolvedValueOnce(tx);
    runtime.waitForTransaction.mockRejectedValueOnce(new Error('private receipt failure'));
    receipt.mockResolvedValueOnce('unknown').mockResolvedValueOnce('confirmed');
  } else {
    runtime.registerTrack.mockImplementationOnce(async (_space, _registration, submitting) => {
      submitting();
      throw new Error('private host failure');
    });
  }
  refresh.mockResolvedValueOnce([{ ...exact, artistContractRef: 'different' }]).mockResolvedValueOnce([exact]);
  await mountedStudio(async visit => {
    const initial = await visit(first);
    await act(async () => initial.registerRights());
    const waiting = await visit(first);
    expect(feedback()).toMatchObject({ tone: 'pending', publicationVisibility: 'unconfirmed', recoveryAction: { label: 'Check again', disabled: false } });
    expect(feedback()?.txHash).toBe(kind === 'reference' ? tx : undefined);
    expect(feedback()?.publicationCheck).toBeUndefined();
    expect(JSON.stringify(feedback())).not.toContain('private');
    expect(waiting.publicationVisibility?.schedule).toBeNull();
    expect(waiting.isRegistering).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => {
      waiting.publicationVisibility!.check();
      waiting.publicationVisibility!.check();
      await waiting.registerRights();
      await initial.registerRights();
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(finished).not.toHaveBeenCalled();
    expect(feedback()?.message).toContain('without signing');
    const other = '0x0000000000000000000000000000000000000003';
    const b = await visit({ ...first, activeEvmAddress: other, connectedWallet: { method: 'extension', label: 'B', evmAddress: other } });
    expect(b.publicationVisibility).toBeNull();
    expect(feedback()).toBeNull();
    await act(async () => waiting.publicationVisibility!.check());
    expect(refresh).toHaveBeenCalledOnce();
    const returned = await visit(first);
    expect(returned.isRegistering).toBe(true);
    expect(feedback()?.txHash).toBe(kind === 'reference' ? tx : undefined);
    await act(async () => feedback()?.recoveryAction?.run());
    expect(feedback()).toMatchObject({ tone: 'success', title: kind === 'reference' ? 'Track published' : 'Track visible' });
    if (kind === 'no reference') expect(feedback()?.steps).toBeUndefined();
    if (kind === 'reference') expect(receipt).toHaveBeenCalledWith(first.ethRpcUrl, tx);
    expect(receipt).toHaveBeenCalledTimes(kind === 'reference' ? 2 : 0);
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
    expect(runtime.waitForTransaction).toHaveBeenCalledTimes(kind === 'reference' ? 1 : 0);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(finished).toHaveBeenCalledExactlyOnceWith(first.activeEvmAddress, exact.hash, true);
    expect(uploads.metadata).toHaveBeenCalledOnce();
  });
});

it.each([true, false])('waits for Product finality and exports measurements only with a broadcast (observed %s)', async observed => {
  const { first, exact, refresh, feedback } = approvedDraft('dotify:enc:v3:key-v2:ipfs://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw');
  let finalize!: () => void;
  const finality = new Promise<void>(resolve => {
    finalize = resolve;
  });
  runtime.contributionConfirmationMode = 'finalized-event';
  runtime.registerTrack.mockImplementationOnce(async (_space, _registration, beforeSending, onBroadcast) => {
    beforeSending();
    if (observed) onBroadcast();
    await finality;
    return '0x' + '44'.repeat(32);
  });
  refresh.mockResolvedValueOnce([exact]);
  try {
    await mountedStudio(async visit => {
      const studio = await visit(first);
      let submitted!: Promise<unknown>;
      await act(async () => {
        submitted = studio.registerRights();
      });
      expect(runtime.registerTrack).toHaveBeenCalledOnce();
      expect(feedback()?.tone).toBe('pending');
      expect(feedback()?.txHash).toBeUndefined();
      expect(feedback()?.steps?.some(step => step.status === 'submitted')).toBe(observed);
      expect(refresh).not.toHaveBeenCalled();
      await act(async () => {
        finalize();
        await submitted;
      });
      expect(feedback()).toMatchObject({ tone: 'success', title: 'Track published' });
      expect(feedback()?.technicalFacts?.some(fact => fact.label === 'Publication timings')).toBe(observed);
      expect(refresh).toHaveBeenCalledOnce();
      expect(runtime.registerTrack).toHaveBeenCalledOnce();
    });
  } finally {
    finalize();
    runtime.contributionConfirmationMode = undefined;
  }
});

it('treats a Product broadcast as sending until finality and only checks the catalog after an interruption', async () => {
  const { first, exact, refresh, feedback } = approvedDraft();
  let duringBroadcast: TransactionFeedback | null = null;
  runtime.contributionConfirmationMode = 'finalized-event';
  runtime.registerTrack.mockImplementationOnce(async (_space, _registration, beforeSending, onBroadcast) => {
    beforeSending();
    onBroadcast();
    duringBroadcast = feedback();
    throw new Error('private transport failure');
  });
  refresh.mockResolvedValueOnce([exact]);
  try {
    await mountedStudio(async visit => {
      const studio = await visit(first);
      await act(async () => studio.registerRights());
      expect(duringBroadcast).toMatchObject({
        tone: 'pending',
        title: 'Waiting for confirmation',
        proofKind: 'substrate-extrinsic',
        message: 'Sending your approval. Dotify is waiting for confirmation.',
        steps: expect.arrayContaining([expect.objectContaining({ status: 'submitted', txHash: undefined })])
      });
      expect(feedback()).toMatchObject({ publicationVisibility: 'unconfirmed', recoveryAction: { label: 'Check again' } });
      expect(refresh).not.toHaveBeenCalled();
      await act(async () => feedback()?.recoveryAction?.run());
      expect(feedback()).toMatchObject({ tone: 'success', title: 'Track visible' });
      expect(feedback()?.txHash).toBeUndefined();
      expect(feedback()?.facts).toBeUndefined();
      expect(receipt).not.toHaveBeenCalled();
      expect(runtime.registerTrack).toHaveBeenCalledOnce();
      expect(runtime.waitForTransaction).not.toHaveBeenCalled();
      expect(refresh).toHaveBeenCalledOnce();
    });
  } finally {
    runtime.contributionConfirmationMode = undefined;
  }
});

it('shows a verified listing without treating its unconfirmed reference as proof', async () => {
  const { first, refresh, exact, feedback } = approvedDraft();
  runtime.registerTrack.mockResolvedValueOnce('0x' + '33'.repeat(32));
  runtime.waitForTransaction.mockRejectedValueOnce(new Error('timeout'));
  receipt.mockResolvedValueOnce('unknown');
  refresh.mockResolvedValueOnce([exact]);
  await mountedStudio(async visit => {
    const studio = await visit(first);
    await act(async () => studio.registerRights());
    await act(async () => feedback()?.recoveryAction?.run());
    expect(feedback()).toMatchObject({ tone: 'success', title: 'Track visible' });
    expect(feedback()?.txHash).toBeUndefined();
    expect(feedback()?.steps).toBeUndefined();
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
  });
});

it('keeps the original proof until a deliberate receipt check confirms a revert', async () => {
  const { first, refresh, finished, feedback } = approvedDraft();
  const tx = '0x' + '88'.repeat(32);
  runtime.registerTrack.mockResolvedValueOnce(tx);
  runtime.waitForTransaction.mockRejectedValueOnce(new Error('receipt timeout'));
  receipt.mockResolvedValueOnce('reverted');
  await mountedStudio(async visit => {
    const initial = await visit(first);
    await act(async () => initial.registerRights());
    const waiting = await visit(first);
    expect(waiting.publicationVisibility).not.toBeNull();
    await act(async () => waiting.publicationVisibility!.check());
    expect(feedback()).toMatchObject({ tone: 'error', txHash: tx });
    expect(feedback()?.recoveryAction).toBeUndefined();
    expect((await visit(first)).isRegistering).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
  });
});

it.each(['direct', 'wrapped'])('ends approval after a %s wallet refusal without exposing wallet details or resubmitting', async kind => {
  const { first, refresh, finished, feedback } = approvedDraft();
  runtime.registerTrack.mockImplementationOnce(async (_runtime, _registration, submitting) => {
    submitting();
    const refusal = Object.assign(new Error('private wallet details'), { code: 4001 });
    throw kind === 'direct' ? refusal : Object.assign(new Error('private provider details'), { cause: refusal });
  });
  await mountedStudio(async visit => {
    const studio = await visit(first);
    await act(async () => studio.registerRights());
    const declined = feedback()!;
    expect(declined).toMatchObject({ tone: 'error', title: 'Publication declined', message: 'Close to review your draft.' });
    expect(declined.steps).toBeUndefined();
    expect(declined.recoveryAction).toBeUndefined();
    expect(JSON.stringify(declined)).not.toContain('private');
    const fr = useStudioCopy.forLanguage('fr');
    expect(fr.known(declined.title)).toBe('Publication refusée');
    expect(fr.known(declined.message)).toBe('Ferme cette fenêtre pour revoir ton brouillon.');
    const next = await visit(first);
    expect(next.rightsStatus).toBe(declined.title);
    expect(next.isRegistering).toBe(false);
    expect(next.publicationVisibility).toBeNull();
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
    expect(runtime.waitForTransaction).not.toHaveBeenCalled();
    expect(finished).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

it.each(['reference', 'broadcast'])('keeps publication locked if a refusal follows an observed %s', async kind => {
  const { first, feedback } = approvedDraft();
  const refusal = Object.assign(new Error('private wallet details'), { code: 4001 });
  if (kind === 'reference') {
    runtime.registerTrack.mockResolvedValueOnce('0x' + '66'.repeat(32));
    runtime.waitForTransaction.mockRejectedValueOnce(refusal);
  } else {
    runtime.contributionConfirmationMode = 'finalized-event';
    runtime.registerTrack.mockImplementationOnce(async (_space, _registration, submitting, onBroadcast) => {
      submitting();
      onBroadcast();
      throw refusal;
    });
  }
  try {
    await mountedStudio(async visit => {
      const studio = await visit(first);
      await act(async () => studio.registerRights());
      expect(feedback()).toMatchObject({ tone: 'pending', publicationVisibility: 'unconfirmed', recoveryAction: { label: 'Check again' } });
      expect(JSON.stringify(feedback())).not.toContain('private');
      const waiting = await visit(first);
      expect(waiting.isRegistering).toBe(true);
      await act(async () => waiting.registerRights());
      expect(runtime.registerTrack).toHaveBeenCalledOnce();
    });
  } finally {
    runtime.contributionConfirmationMode = undefined;
  }
});

it.each(['preparation', 'dry run', 'reverted'] as const)('allows review after a definite %s result', async stage => {
  const { first, refresh, finished, feedback } = approvedDraft();
  runtime.registerTrack.mockImplementationOnce(async (_runtime, _registration, submitting) => {
    if (stage === 'preparation') throw new Error('configuration error');
    submitting();
    if (stage === 'dry run') throw Object.assign(new Error('administrative refusal'), { name: 'ContractDryRunFailedError' });
    throw new RuntimeTransactionReverted('Track rejected');
  });
  await mountedStudio(async visit => {
    const studio = await visit(first);
    await act(async () => studio.registerRights());
    expect(feedback()).toMatchObject({ tone: 'error' });
    const next = await visit(first);
    expect(next.isRegistering).toBe(false);
    expect(next.publicationVisibility).toBeNull();
    expect(finished).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});

it.each(['signing', 'confirming'])('stops profile setup during %s before it can prompt another account', async phase => {
  const other = '0x0000000000000000000000000000000000000002';
  let feedback: TransactionFeedback | null = null;
  const first = publicationDeps({
    directoryAddress: deployments.directory,
    factoryAddress: deployments.factory,
    setTransactionFeedback: value => {
      feedback = typeof value === 'function' ? value(feedback) : value;
    }
  });
  const second = publicationDeps({
    activeEvmAddress: other,
    connectedWallet: { method: 'extension', label: 'B', evmAddress: other },
    directoryAddress: deployments.directory,
    factoryAddress: deployments.factory,
    setTransactionFeedback: first.setTransactionFeedback
  });
  let finish!: () => void;
  const hold = new Promise<void>(resolve => {
    finish = resolve;
  });
  runtime.resolveArtistRuntime.mockResolvedValueOnce(null);
  runtime.pendingRuntimeOf.mockResolvedValueOnce(null);
  runtime.createRuntime.mockImplementationOnce(async () => {
    if (phase === 'signing') await hold;
    return '0x1234';
  });
  if (phase === 'confirming') runtime.waitForTransaction.mockImplementationOnce(() => hold);
  await mountedStudio(async visit => {
    const studio = await visit(first);
    let pending!: Promise<void>;
    await act(async () => {
      pending = studio.registerArtist();
    });
    expect(runtime.createRuntime).toHaveBeenCalledTimes(1);
    expect(feedback).toMatchObject({ tone: 'pending' });
    const next = await visit(second);
    expect(next.isRegisteringArtist).toBe(false);
    expect(feedback).toBeNull();
    // Reconnecting A before the old response arrives must not revive it.
    await visit(first);
    const otherTask: TransactionFeedback = { tone: 'pending', title: 'Payment', message: 'Other task' };
    feedback = otherTask;
    await act(async () => {
      finish();
      await pending;
    });
    expect(feedback).toBe(otherTask);
    expect(runtime.waitForTransaction).toHaveBeenCalledTimes(phase === 'signing' ? 0 : 1);
    expect(runtime.pendingRuntimeOf).toHaveBeenCalledTimes(1);
    expect(runtime.installRuntimeStep).not.toHaveBeenCalled();
  });
});

function hostedDraft(setTransactionFeedback: UseArtistConsoleDeps['setTransactionFeedback']) {
  return publicationDeps({
    directoryAddress: deployments.directory,
    factoryAddress: deployments.factory,
    currentChainId: 420420417,
    connectedWallet: {
      method: 'extension',
      label: 'A',
      evmAddress: '0x0000000000000000000000000000000000000001',
      keyRequestSigner: { address: '0x0000000000000000000000000000000000000001', signMessage: vi.fn() }
    },
    setTransactionFeedback
  });
}

it.each(['room', 'account', 'network', 'audio', 'cover'] as const)('aborts the pending check across a %s change and back', async change => {
  const other = '0x0000000000000000000000000000000000000002';
  let feedback: TransactionFeedback | null = null;
  const first = hostedDraft(value => {
    feedback = typeof value === 'function' ? value(feedback) : value;
  });
  const changes = {
    room: { draftBlocked: true },
    account: { activeEvmAddress: other, connectedWallet: { method: 'extension', label: 'B', evmAddress: other } },
    network: { currentChainId: 42 },
    audio: { draftAudio: { ...first.draftAudio!, file: new File(['replacement'], 'fixture.wav') } },
    cover: { coverFile: new File(['replacement'], 'cover.png') }
  } as const;
  let finish!: (value: string) => void;
  const hold = new Promise<string>(resolve => {
    finish = resolve;
  });
  uploads.backend.mockReturnValueOnce(true);
  uploads.audio.mockReturnValueOnce(hold);
  await mountedStudio(async visit => {
    const studio = await visit(first);
    let pending!: Promise<void>;
    await act(async () => {
      pending = studio.registerRights();
    });
    expect(uploads.audio).toHaveBeenCalledTimes(1);
    expect(feedback).toMatchObject({ tone: 'pending' });
    const identity: BackendUploadIdentity = uploads.audio.mock.calls[0][2];
    await visit({ ...first });
    expect(identity.preflightSignal?.aborted).toBe(false);
    await visit({ ...first, ...changes[change] });
    expect(identity.preflightSignal?.aborted).toBe(true);
    expect(feedback).toBeNull();
    await visit(first);
    expect(identity.preflightSignal?.aborted).toBe(true);
    const otherTask: TransactionFeedback = { tone: 'pending', title: 'Payment', message: 'Other task' };
    feedback = otherTask;
    await act(async () => {
      identity.onAudioPreparation?.('ready');
      finish('audio-a');
      await pending;
    });
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
    expect(first.setAudioCID).not.toHaveBeenCalled();
    expect(feedback).toBe(otherTask);
  });
});

it('aborts a pending audio check on unmount and ignores its late failure', async () => {
  let feedback: TransactionFeedback | null = null;
  const deps = hostedDraft(value => {
    feedback = typeof value === 'function' ? value(feedback) : value;
  });
  let fail!: (reason: Error) => void;
  uploads.backend.mockReturnValueOnce(true);
  const check = new Promise<never>((_, reject) => {
    fail = reject;
  });
  uploads.audio.mockReturnValueOnce(check);
  await mountedStudio(async (visit, unmount) => {
    const studio = await visit(deps);
    let pending!: Promise<void>;
    await act(async () => {
      pending = studio.registerRights();
    });
    const identity: BackendUploadIdentity = uploads.audio.mock.calls[0][2];
    expect(identity.preflightSignal?.aborted).toBe(false);
    unmount();
    expect(identity.preflightSignal?.aborted).toBe(true);
    fail(new PublicationCapacityError({ kind: 'preflight-unavailable' }));
    await pending;
    expect(feedback).toBeNull();
    expect(deps.audioUploadRef.current).toBeNull();
    expect(uploads.cover).not.toHaveBeenCalled();
  });
});

it('still confirms a requested approval when the artist enters a Room before submission', async () => {
  const deps = hostedDraft(vi.fn());
  uploads.backend.mockReturnValueOnce(true);
  uploads.audio.mockResolvedValueOnce('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
  uploads.cover.mockResolvedValueOnce('cover-cid');
  uploads.metadata.mockResolvedValueOnce('metadata-cid');
  let submit!: (hash: string) => void;
  const approval = new Promise<string>(resolve => {
    submit = resolve;
  });
  runtime.registerTrack.mockReturnValueOnce(approval);
  await mountedStudio(async visit => {
    const studio = await visit(deps);
    let pending!: Promise<void>;
    await act(async () => {
      pending = studio.registerRights();
    });
    expect(runtime.registerTrack).toHaveBeenCalledOnce();
    const identity: BackendUploadIdentity = uploads.audio.mock.calls[0][2];
    await visit({ ...deps, draftBlocked: true });
    expect(identity.preflightSignal?.aborted).toBe(false);
    vi.stubGlobal('document', new EventTarget());
    await act(async () => {
      submit('0x1234');
      await pending;
    });
    expect(runtime.waitForTransaction.mock.calls.map(([hash]: readonly unknown[]) => hash)).toEqual(['0x1234']);
  });
});

it('remembers an audio transfer across an automatic runtime retry but starts fresh on the next Publish', async () => {
  let feedback: TransactionFeedback | null = null;
  const deps = hostedDraft(value => {
    feedback = typeof value === 'function' ? value(feedback) : value;
  });
  const unavailable = new PublicationCapacityError({ kind: 'preflight-unavailable' });
  uploads.backend.mockReturnValueOnce(true).mockReturnValueOnce(true);
  uploads.audio
    .mockImplementationOnce(async (_audio, _hash, identity: BackendUploadIdentity) => {
      identity.onAudioTransfer?.('send');
      identity.onAudioTransfer?.('accepted');
      return { ref: 'audio-b', runtimeAddress: '0x0000000000000000000000000000000000000003' };
    })
    .mockRejectedValueOnce(unavailable)
    .mockRejectedValueOnce(unavailable);
  await mountedStudio(async visit => {
    const studio = await visit(deps);
    await act(async () => studio.registerRights());
    expect(uploads.audio).toHaveBeenCalledTimes(2);
    const first: BackendUploadIdentity = uploads.audio.mock.calls[0][2];
    expect(uploads.audio.mock.calls[1][2].preflightSignal).toBe(first.preflightSignal);
    expect(feedback).toMatchObject({
      message: expect.stringContaining('A previous audio transfer started'),
      recoveryAction: { label: 'Retry with this draft' },
      steps: undefined
    });
    await act(async () => {
      feedback!.recoveryAction!.run();
    });
    expect(uploads.audio).toHaveBeenCalledTimes(3);
    const retry: BackendUploadIdentity = uploads.audio.mock.calls[2][2];
    expect(retry.preflightSignal).not.toBe(first.preflightSignal);
    expect(retry.preflightSignal?.aborted).toBe(false);
    expect(feedback).toMatchObject({ message: expect.stringContaining('Your audio file wasn’t sent this time'), steps: undefined });
    expect(uploads.cover).not.toHaveBeenCalled();
    expect(uploads.metadata).not.toHaveBeenCalled();
    expect(runtime.registerTrack).not.toHaveBeenCalled();
  });
});

describe('backend uploads belong to the visit that reviewed the release', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    uploads.audio.mockReset();
    uploads.cover.mockReset();
    uploads.metadata.mockReset();
  });

  it('starts preparation and releases the publication lock on each attempt when randomUUID throws', async () => {
    let feedback: TransactionFeedback | null = null;
    const deps = hostedDraft(update => {
      feedback = typeof update === 'function' ? update(feedback) : update;
    });
    uploads.backend.mockReturnValueOnce(true).mockReturnValueOnce(true);
    uploads.audio.mockRejectedValue(new AudioPreparationError('Preparation interrupted'));
    await mountedStudio(async visit => {
      vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
        throw new Error('randomUUID unavailable');
      });
      const first = await visit(deps);
      await act(async () => first.registerRights());
      expect(uploads.audio).toHaveBeenCalledOnce();
      expect(feedback).toMatchObject({ tone: 'error', recoveryAction: { label: 'Retry preparation' } });
      const firstOperation = feedback!.operationId;
      const next = await visit(deps);
      expect(next.isRegistering).toBe(false);
      await act(async () => next.registerRights());
      expect(uploads.audio).toHaveBeenCalledTimes(2);
      expect(feedback!.operationId).not.toEqual(firstOperation);
      expect((await visit(deps)).isRegistering).toBe(false);
      expect(uploads.cover).not.toHaveBeenCalled();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
    });
  });

  it('retires the stale discard button if another tab changed this preparation', async () => {
    let feedback: TransactionFeedback | null = null;
    const first = hostedDraft(update => {
      feedback = typeof update === 'function' ? update(feedback) : update;
    });
    const discard = vi.fn().mockRejectedValue(new DOMException('Changed preparation', 'AbortError'));
    uploads.backend.mockReturnValueOnce(true);
    uploads.audio.mockRejectedValueOnce(new AudioPreparationError('Retry limit', discard, false));
    await mountedStudio(async visit => {
      const studio = await visit(first);
      await act(async () => {
        await studio.registerRights();
      });
      expect(feedback!.recoveryAction).toMatchObject({ label: 'Review deletion', confirmPreparationRemoval: { title: 'Guarded release' } });
      await act(async () => {
        feedback!.recoveryAction!.run();
      });
      expect(feedback).toMatchObject({
        title: 'Check preparation',
        message: 'Dotify could not confirm the deletion. Check the preparation before trying again.'
      });
      expect(feedback!.recoveryAction).toBeUndefined();
      expect(uploads.audio).toHaveBeenCalledOnce();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
    });
  });

  async function hostedUploads() {
    // Use the real authorization and upload code, including its 401 retry.
    // The wallet, storage and HTTP responses remain local fixtures.
    vi.resetModules();
    vi.stubEnv('VITE_DOTIFY_API_URL', 'https://api.test');
    const service = await vi.importActual<typeof import('../services/pinata')>('../services/pinata');
    const sessions = await import('../services/keyService');
    const signIn = vi.spyOn(sessions, 'ensureDotifySessionForSigner').mockResolvedValue('artist-session');
    vi.spyOn(sessions, 'clearStoredSession').mockImplementation(() => {});
    vi.spyOn(await import('../services/publicArtworkCache'), 'loadPublicArtwork').mockResolvedValue('blob:fixture');
    uploads.backend.mockReturnValueOnce(true);
    uploads.audio.mockImplementation(service.uploadProtectedAudio);
    uploads.cover.mockImplementation(service.uploadFileToPinata);
    uploads.metadata.mockImplementation(service.uploadJsonToPinata);
    return signIn;
  }

  it.each(['room', 'account'] as const)('leaves a saved audio job alone on %s and back during its status read', async change => {
    const signIn = await hostedUploads();
    const id = '11111111-1111-4111-8111-111111111111';
    let feedback: TransactionFeedback | null = null;
    const first = hostedDraft(update => {
      feedback = typeof update === 'function' ? update(feedback) : update;
    });
    const key = `dotify.audio-preparation.v1:https://api.test:420420417:${first.activeEvmAddress}:${first.draftAudio!.hash}`;
    const storage = new Map([[key, id]]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k)
    });
    let release!: (r: Response) => void;
    const response = new Promise<Response>(resolve => {
      release = resolve;
    });
    const send = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected follow-up')).mockReturnValueOnce(response);
    await mountedStudio(async visit => {
      const studio = await visit(first);
      let publication!: Promise<void>;
      await act(async () => {
        publication = studio.registerRights();
      });
      expect(send).toHaveBeenCalledWith('https://api.test/api/uploads/audio/jobs/' + id, expect.objectContaining({ method: 'GET' }));
      const other = '0x0000000000000000000000000000000000000002';
      const changed = await visit(
        change === 'room'
          ? { ...first, draftBlocked: true }
          : { ...first, activeEvmAddress: other, connectedWallet: { method: 'extension', label: 'B', evmAddress: other } }
      );
      if (change === 'account') expect(changed.rightsStatus).toBe('No audio file selected');
      await visit(first);
      await act(async () => {
        release(Response.json({ id, state: 'failed', attempts: 1 }));
        await publication;
      });
      expect((await visit(first)).rightsStatus).toBe('Preparation may continue in the background. Review your draft before publishing.');
      expect(feedback).toBeNull();
      expect(send).toHaveBeenCalledTimes(1);
      expect(signIn).toHaveBeenCalledTimes(1);
      expect(storage.get(key)).toBe(id);
      expect(runtime.registerTrack).not.toHaveBeenCalled();
      expect(uploads.cover).not.toHaveBeenCalled();
    });
  });

  it('cannot restore a consumed deletion action after another payment', async () => {
    let feedback: TransactionFeedback | null = null;
    const first = hostedDraft(update => {
      feedback = typeof update === 'function' ? update(feedback) : update;
    });
    let finish!: () => void;
    const discard = vi.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    uploads.backend.mockReturnValueOnce(true);
    uploads.audio.mockRejectedValueOnce(new AudioPreparationError('Retry limit', discard, false));
    await mountedStudio(async visit => {
      const studio = await visit({ ...first, transactionFeedback: null });
      await act(async () => studio.registerRights());
      const accepted = feedback!.recoveryAction!;
      expect(accepted.label).toBe('Review deletion');
      await visit({ ...first, transactionFeedback: feedback });
      act(() => accepted.run());
      expect(discard).toHaveBeenCalledOnce();
      expect(feedback).toMatchObject({ tone: 'pending', removingPreparation: true });
      feedback = { tone: 'pending', operationId: 'other-payment', title: 'Payment', message: '' };
      await visit({ ...first, transactionFeedback: feedback });
      await act(async () => finish());
      expect(feedback.title).toBe('Payment');
      feedback = null;
      await visit({ ...first, transactionFeedback: null });
      expect(feedback).toMatchObject({ title: 'Ready to try again', tone: 'success', resumeMinimized: true });
      expect(feedback!.recoveryAction).toBeUndefined();
      act(() => accepted.run());
      expect(discard).toHaveBeenCalledOnce();
      expect(uploads.audio).toHaveBeenCalledOnce();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
    });
  });

  it.each(['accepted', 'rejected'] as const)('does not reopen a stale dialog when discard is %s after entering a Room and returning', async result => {
    let feedback: TransactionFeedback | null = null;
    const first = hostedDraft(update => {
      feedback = typeof update === 'function' ? update(feedback) : update;
    });
    let finish!: () => void;
    const discard = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          finish = () => (result === 'accepted' ? resolve() : reject(new DOMException('Discard result arrived late', 'AbortError')));
        })
    );
    uploads.backend.mockReturnValueOnce(true);
    uploads.audio.mockRejectedValueOnce(new AudioPreparationError('Retry limit', discard, false));
    await mountedStudio(async visit => {
      const studio = await visit(first);
      await act(async () => {
        await studio.registerRights();
      });
      expect(feedback!.recoveryAction).toMatchObject({ label: 'Review deletion', confirmPreparationRemoval: { title: 'Guarded release' } });
      act(() => feedback!.recoveryAction!.run());
      expect(discard).toHaveBeenCalledOnce();
      expect(feedback).toMatchObject({ tone: 'pending', removingPreparation: true, title: 'Deleting preparation' });
      expect((await visit(first)).rightsStatus).toBe('Deleting preparation');
      await visit({ ...first, draftBlocked: true });
      await visit(first);
      await act(async () => {
        finish();
      });
      expect(feedback).toBeNull();
      expect(uploads.audio).toHaveBeenCalledOnce();
      expect(runtime.registerTrack).not.toHaveBeenCalled();
    });
  });

  it.each([
    { purpose: 'audio', change: 'account and back', retry: false },
    { purpose: 'cover', change: 'account', retry: false },
    { purpose: 'cover', change: 'account and back', retry: true },
    { purpose: 'cover', change: 'room and back', retry: false },
    { purpose: 'cover', change: 'network', retry: true },
    { purpose: 'cover', change: 'replacement cover', retry: false },
    { purpose: 'cover', change: 'before session renewal', retry: false },
    { purpose: 'metadata', change: 'account and back', retry: false },
    { purpose: 'metadata', change: 'room and back', retry: true },
    { purpose: 'cover', change: 'none', retry: true }
  ])('delays $purpose authorization (retry=$retry) across $change', async ({ purpose, change, retry }) => {
    const signIn = await hostedUploads();
    const artist = '0x0000000000000000000000000000000000000001';
    const first = publicationDeps({
      currentChainId: 420420417,
      directoryAddress: deployments.directory,
      factoryAddress: deployments.factory,
      connectedWallet: { method: 'extension', label: 'A', evmAddress: artist, keyRequestSigner: { address: artist, signMessage: vi.fn() } }
    });
    if (purpose !== 'audio') first.audioUploadRef.current = Promise.resolve('dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44));
    if (purpose === 'metadata') first.coverUploadRef.current = Promise.resolve('cover-cid');
    let release!: (response: Response) => void;
    const pendingAuthorization = new Promise<Response>(resolve => {
      release = resolve;
    });
    const authorizations: string[] = [];
    const posts: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      const path = new URL(String(url)).pathname;
      if (path === '/api/uploads/authorize') {
        const requested = JSON.parse(String(init?.body)).purpose;
        authorizations.push(requested);
        if (retry && authorizations.length === 1) return Response.json({}, { status: 401 });
        return requested === purpose ? pendingAuthorization : Response.json({ uploadAuthorization: 'metadata-token' });
      }
      posts.push(path);
      return Response.json({
        ref:
          path === '/api/uploads/cover'
            ? 'ipfs://QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH/cover/640.webp'
            : 'ipfs://bafykbzacec2bpys6cfd23kbnvg4p7fidf6laimhd5afshs32sgilt74gkybhw/release.json'
      });
    });

    await mountedStudio(async visit => {
      const studio = await visit(first);
      let publication!: Promise<void>;
      await act(async () => {
        publication = studio.registerRights();
      });
      const expected = retry ? [purpose, purpose] : [purpose];
      expect(authorizations).toEqual(expected);
      expect(posts).toEqual([]);
      if (change !== 'none') {
        const other = '0x0000000000000000000000000000000000000002';
        if (change === 'room and back') await visit({ ...first, draftBlocked: true });
        else if (change === 'network') await visit({ ...first, currentChainId: 42 });
        else if (change === 'replacement cover')
          await visit({ ...first, coverFile: new File(['replacement'], 'cover.png'), coverUploadRef: { current: null } });
        else await visit({ ...first, activeEvmAddress: other, connectedWallet: { method: 'extension', label: 'B', evmAddress: other } });
        if (change.endsWith('and back')) await visit(first);
      } else {
        // An ordinary render must not invalidate the reviewed draft.
        await visit({ ...first });
        vi.stubGlobal('document', new EventTarget());
        runtime.registerTrack.mockResolvedValueOnce('0x1234');
      }
      await act(async () => {
        release(change === 'before session renewal' ? Response.json({}, { status: 401 }) : Response.json({ uploadAuthorization: 'granted' }));
        await publication;
      });
      if (change === 'none') {
        expect(posts).toEqual(['/api/uploads/cover', '/api/uploads/metadata']);
        expect(first.setCoverCID).toHaveBeenCalledWith('QmdnANHPMpTkmPCHEBg4QoM6gitX8FNTabSnLcdNBo1moH/cover/640.webp');
        expect(runtime.registerTrack).toHaveBeenCalledOnce();
        expect(runtime.waitForTransaction).toHaveBeenCalledWith('0x1234', 'publication');
      } else {
        expect(authorizations).toEqual(expected);
        expect(signIn).toHaveBeenCalledTimes(expected.length);
        expect(posts).toEqual([]);
        expect(runtime.registerTrack).not.toHaveBeenCalled();
        if (purpose === 'cover') expect(first.coverUploadRef.current).toBeNull();
      }
    });
  });
});
