import { deployments } from '../shared/config/deployments';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useArtistConsole, type UseArtistConsoleDeps } from './useArtistConsole';
import { ArtistRuntimeStorageFundsError } from '../features/runtime/productCdmRuntimeAdapter';
import { ProductHostSigningAllowanceError } from '../features/productHost/productHost';
import { PublicationCapacityError } from '../features/uploads/publicationCapacity';
import { AudioPreparationError, AudioPreparationPending } from '../features/uploads/streamingPreparation';
import { createEmptyReleaseMetadata } from '../features/catalog/releaseMetadata';

import type { TransactionFeedback } from '../shared/types';
import type { BackendUploadIdentity, ProtectedAudioUpload } from '../services/pinata';
const runtime = vi.hoisted(() => ({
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
  return {
    activeEvmAddress: '0x0000000000000000000000000000000000000001',
    connectedWallet: { method: 'extension', label: 'Artist', evmAddress: '0x0000000000000000000000000000000000000001' },
    ethRpcUrl: 'https://eth-rpc-testnet.polkadot.io/',
    currentChainId: null,
    factoryAddress: undefined,
    directoryAddress: undefined,
    fileHash: '0x1111111111111111111111111111111111111111111111111111111111111111',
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
    audioSource: 'data:audio/wav;base64,AQID',
    coverFile: new File(['cover'], 'cover.png', { type: 'image/png' }),
    audioCID: '',
    coverCID: '',
    coverSource: '',
    artistTracks: [],
    setTransactionFeedback: vi.fn(),
    refreshCatalogFromRegistry: vi.fn(async () => []),
    setAudioCID: vi.fn(),
    setCoverCID: vi.fn(),
    audioUploadRef: { current: null },
    coverUploadRef: { current: null },
    ...overrides
  };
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
      'Care for your release details',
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
  it.each([{ artistName: '   ' }, { title: '' }, { description: '  ' }, { artistName: '🎶'.repeat(201) }])(
    'rejects invalid text before upload and retains prepared music: %j',
    async invalid => {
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
        expect(deps.setTransactionFeedback).toHaveBeenCalledWith(expect.objectContaining({ tone: 'error', title: 'Complete your release details' }));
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
    }
  );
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
      })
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
    await vi.waitFor(() => expect(latestFeedback()).toMatchObject({ title: 'Bulletin storage needs a refill' }));
    expect(uploads.audio).toHaveBeenCalledTimes(2);
    expect(uploads.audio.mock.calls[1]?.[1]).toBe(deps.fileHash);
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
    expect(feedbackStates[feedbackStates.length - 1]).toMatchObject({ tone: 'success', title: 'Release prepared' });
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
    expect(needsRecovery.recoveryAction?.label).toBe('Discard failed preparation');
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
  expect(feedback).toMatchObject({ title: 'Saving your cover', message: 'Your audio is saved. Dotify is uploading the cover for this release.' });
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
    title: 'Bulletin storage needs a refill',
    recoveryAction: { label: 'Check capacity and retry' }
  });
  expect(blocked!.facts).toEqual(
    expect.arrayContaining([
      { label: 'Extra transactions', value: '1' },
      { label: 'Extra renewal bytes', value: '256' },
      expect.objectContaining({ value: account, copyValue: expect.stringContaining('Extra renewal bytes: 256') })
    ])
  );
  expect(blocked!.facts?.some(fact => fact.label === 'Extra storage bytes')).toBe(false);
  expect(uploads.metadata).not.toHaveBeenCalled();
  await captured.current!.registerRights();
  expect(uploads.audio).toHaveBeenCalledTimes(1);
  expect(uploads.cover).toHaveBeenCalledTimes(2);
  expect(uploads.metadata).toHaveBeenCalledTimes(1);
});

it('presents a saved background preparation as pending with an explicit same-draft check', async () => {
  const deps = publicationDeps();
  const captured: { current: ReturnType<typeof useArtistConsole> | null } = { current: null };
  function Harness() {
    captured.current = useArtistConsole(deps);
    return null;
  }
  renderToStaticMarkup(<Harness />);
  uploads.audio.mockRejectedValueOnce(new AudioPreparationPending());
  uploads.cover.mockResolvedValue('cover-cid');
  await captured.current!.registerRights();
  const calls = vi.mocked(deps.setTransactionFeedback).mock.calls;
  const setter = calls[calls.length - 1]?.[0];
  const feedback = (typeof setter === 'function' ? setter(null) : setter) as TransactionFeedback;
  expect(feedback).toMatchObject({ tone: 'pending', title: 'Preparation is saved', recoveryAction: { label: 'Check preparation' } });
  expect(feedback.message).toContain('still being prepared');
  expect(feedback.message).not.toContain('No release was published');
  expect(uploads.metadata).not.toHaveBeenCalled();
  expect(runtime.registerTrack).not.toHaveBeenCalled();
});
