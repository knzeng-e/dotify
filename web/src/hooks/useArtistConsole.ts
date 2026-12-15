import { assertClassicPrice } from '../features/runtime/nativePrice';
import { nativeRoyaltyApiUrl } from '../features/runtime/nativePaymentHistory';
import { audioReferenceForMetadata } from '../shared/utils/protectedAudio';
import { PublicationCapacityError, publicationCapacityFeedback } from '../features/uploads/publicationCapacity';
import { preparePublicationAssets } from '../features/uploads/preparePublicationAssets';
import { PreparedReleaseRecoveryError, type PreparedRelease } from '../features/artist-studio/preparedReleaseRecovery';
import { audioPreparationLabel, AudioPreparationError, AudioPreparationPending } from '../features/uploads/streamingPreparation';
import { useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getAddress, isAddress } from 'viem';
import { getPublicClient, getWalletClient, resolveEvmChain } from '../shared/config/contracts';
import { createViemRuntimeReader } from '../features/runtime/viemRuntimeAdapter';
import type { EarningsHistoryState } from '../features/artist-studio/earnings';
import {
  protectedAudioUploadToCID,
  protectedAudioUploadToKeyVersion,
  protectedAudioUploadToRef,
  isBackendConfigured,
  uploadFileToPinata,
  uploadJsonToPinata,
  uploadProtectedAudio,
  type BackendUploadIdentity,
  type DotifyTrackManifest,
  type ProtectedAudioUpload
} from '../services/pinata';
import { chainMismatchMessage } from '../features/wallet/network';
import { localAudioRef, priceDotForAccessMode, runtimeAddressFromTrackId } from '../features/catalog/trackModel';
import { encodeAccessMode, encodeRequiredPersonhood, manifestRequiredPersonhood } from '../features/runtime/accessEncoding';
import { listKnownRoyaltyRuntimeCandidates, readRoyaltyRuntimeBalances } from '../features/runtime/royaltyRuntimeClaims';
import {
  buildArtistAddressFact,
  buildReleasePublicationRoadmap,
  buildReleaseRegistrationFailureMessage,
  buildReleaseTechnicalFacts,
  releaseRoyaltySplitPreflightError,
  type ReleasePublicationStage
} from '../features/artist-studio/releaseForm';
import { normalizeReleaseDetails, releaseDetailsPreflightError } from '../features/artist-studio/releaseDetails';
import { resolvePreparedAudioUploadForRuntime } from '../features/uploads/preparedAudioUpload';
import { resolvePreparedUpload, type PreparedUploadRef } from '../features/uploads/preparedUpload';
import { createRuntimeReader } from '../features/runtime/runtimeReaderProvider';
import { createRuntimeWriter } from '../features/runtime/runtimeWriterProvider';
import { ArtistRuntimeStorageFundsError } from '../features/runtime/productCdmRuntimeAdapter';
import { resolveRuntimeAdapterConfig } from '../features/runtime/runtimeAdapterConfig';
import { ProductHostSigningAllowanceError, resolveProductHostConfig } from '../features/productHost/productHost';
import { resolveConfiguredArtistPublicationSafety } from '../shared/config/deploymentSafety';
import { normalizeReleaseMetadata } from '../features/catalog/releaseMetadata';
import { describeArtistRegistrationError, formatWeiAsDot, shorten, dotToPlanck } from '../shared/utils/format';
import {
  createArtistPublishE2eTrack,
  E2E_ARTIST_COLLISION_RUNTIME,
  E2E_ARTIST_PROFILE_TX_HASH,
  E2E_ARTIST_RELEASE_TX_HASH,
  E2E_ARTIST_RUNTIME,
  getArtistPublishE2eNetworkError,
  getArtistPublishE2eScenario,
  getArtistPublishE2eState,
  isArtistPublishE2e,
  isArtistPublishE2eScenarioRequested,
  markArtistPublishRuntimeCreated,
  publishArtistPublishE2eTrack,
  recordArtistPublishTrackRegistration,
  recordArtistPublishTransactionFailure
} from '../e2e/artistPublishMock';
import type {
  AccessMode,
  CatalogTrack,
  PersonhoodLevel,
  ReleaseRoyaltySplitDraft,
  ReleaseEditorialMetadata,
  RoyaltyPayment,
  RoyaltyRuntimeSummary,
  TransactionFeedback
} from '../shared/types';
import type { ConnectedWallet } from './useWallet';
import { runSerializedRefresh, type RefreshGate } from './useVisibleRefresh';
import { usePublicationConfirmation } from '../features/artist-studio/usePublicationConfirmation';

const runtimeAdapterConfig = resolveRuntimeAdapterConfig(import.meta.env);
const productHostConfig = resolveProductHostConfig(import.meta.env);

const runtimeBootstrapSteps = [
  {
    label: 'Claim your artist space',
    detail: 'Create the home where your music and release choices will live.'
  },
  {
    label: 'Make the space findable',
    detail: 'Let Dotify connect your account to the artist space listeners will discover.'
  },
  {
    label: 'Keep creative control',
    detail: 'Give your artist account permission to care for this space over time.'
  },
  {
    label: 'Open your music record',
    detail: 'Prepare a public record for your tracks, artwork, stories, and listening choices.'
  },
  {
    label: 'Define how value flows',
    detail: 'Prepare paid access and royalty splits so support reaches the right people.'
  },
  {
    label: 'Choose listening conditions',
    detail: 'Enable free, paid, and human-free access choices for each track.'
  },
  {
    label: 'Care for your release details',
    detail: 'Keep the ability to correct titles, stories, and artwork without replacing a release.'
  },
  {
    label: 'Own the artist space',
    detail: 'Make your artist account responsible for the whole space and its releases.'
  }
] as const;

function artistRuntimeBootstrapRoadmap(
  activeIndex: number,
  activeStatus: 'active' | 'submitted' | 'complete',
  confirmedTxHashes: Partial<Record<number, `0x${string}`>> = {}
): TransactionFeedback['steps'] {
  return runtimeBootstrapSteps.map((step, index) => {
    const status =
      index < activeIndex || (index === activeIndex && activeStatus === 'complete') ? 'complete' : index === activeIndex ? activeStatus : 'upcoming';

    return {
      ...step,
      status,
      txHash: status === 'complete' ? confirmedTxHashes[index] : undefined
    };
  });
}

function normalizeRoyaltyBps(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new Error(`${label} royalty share must be a number.`);
  }
  const bps = Math.trunc(value);
  if (bps < 0 || bps > 10_000) {
    throw new Error(`${label} royalty share must be between 0% and 100%.`);
  }
  return bps;
}

function resolveRoyaltySplits(primaryRecipient: `0x${string}`, primaryBps: number, additionalSplits: ReleaseRoyaltySplitDraft[]) {
  const artistBps = normalizeRoyaltyBps(primaryBps, 'Artist');
  const recipients: `0x${string}`[] = artistBps > 0 ? [primaryRecipient] : [];
  const shares: number[] = artistBps > 0 ? [artistBps] : [];

  for (const split of additionalSplits) {
    const label = split.label.trim() || 'Rights holder';
    const recipient = split.recipient.trim();
    const bps = normalizeRoyaltyBps(split.bps, label);
    const emptyDraft = !recipient && bps === 0;
    if (emptyDraft) continue;
    if (!recipient) {
      throw new Error(`${label} needs an EVM address.`);
    }
    if (!isAddress(recipient)) {
      throw new Error(`${label} has an invalid EVM address.`);
    }
    if (bps === 0) {
      throw new Error(`${label} needs a royalty share above 0%, or remove the row.`);
    }
    recipients.push(getAddress(recipient));
    shares.push(bps);
  }

  if (recipients.length > 16) throw new Error('A release can share payments with up to 16 recipients, including the artist.');
  const totalBps = shares.reduce((total, bps) => total + bps, 0);
  if (totalBps <= 0) {
    throw new Error('Royalty split must reserve at least 0.01%.');
  }
  if (totalBps > 10_000) {
    throw new Error('Royalty split cannot exceed 100%.');
  }
  return { recipients, shares, totalBps };
}

export function resolveReleaseRoyaltySplits(
  primaryRecipient: `0x${string}`,
  _accessMode: AccessMode,
  primaryBps: number,
  additionalSplits: ReleaseRoyaltySplitDraft[]
) {
  return resolveRoyaltySplits(primaryRecipient, primaryBps, additionalSplits);
}

function getStoredArtistName(address: `0x${string}`) {
  try {
    return window.localStorage.getItem(getArtistNameStorageKey(address));
  } catch {
    return null;
  }
}

function storeArtistName(address: `0x${string}`, name: string) {
  try {
    window.localStorage.setItem(getArtistNameStorageKey(address), name);
  } catch {
    // ignore storage failures in private browsing or restricted environments
  }
}

function getArtistNameStorageKey(address: `0x${string}`) {
  return `dotify:artist-name:${address.toLowerCase()}`;
}

function preparedAudioRuntimeMismatchMessage(uploadRuntime: `0x${string}`, publicationRuntime: `0x${string}`): string {
  return `The prepared audio upload was encrypted for ${shorten(uploadRuntime, 10)}, but this release is being published to ${shorten(publicationRuntime, 10)}. Dotify will not register audio under a different runtime than the one that derived its content key. Select the audio file again and retry.`;
}

export { getStoredArtistName, storeArtistName };

export type UseArtistConsoleDeps = {
  activeEvmAddress: `0x${string}`;
  connectedWallet: ConnectedWallet | null;
  ethRpcUrl: string;
  currentChainId: number | null;
  factoryAddress: `0x${string}` | undefined;
  directoryAddress: `0x${string}` | undefined;
  fileHash: `0x${string}` | '';
  title: string;
  artistName: string;
  description: string;
  releaseMetadata: ReleaseEditorialMetadata;
  durationSeconds: number | null;
  accessMode: AccessMode;
  priceDot: string;
  personhoodLevel: PersonhoodLevel;
  royaltyBps: number;
  additionalRoyaltySplits: ReleaseRoyaltySplitDraft[];
  audioSource: string | null;
  coverFile: File | null;
  audioCID: string;
  coverCID: string;
  coverSource: string;
  artistTracks: CatalogTrack[];
  transactionFeedback?: TransactionFeedback | null;
  onReleasePublished?: (account: `0x${string}`) => void;
  onReviewPreparedRelease?: (release: PreparedRelease) => void;
  setTransactionFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>;
  refreshCatalogFromRegistry: (hash?: `0x${string}`, options?: { fresh?: boolean }) => Promise<CatalogTrack[]>;
  setAudioCID: (cid: string) => void;
  setCoverCID: (cid: string) => void;
  audioUploadRef: PreparedUploadRef<ProtectedAudioUpload>;
  coverUploadRef: PreparedUploadRef;
};

export function useArtistConsole(deps: UseArtistConsoleDeps) {
  const {
    activeEvmAddress,
    connectedWallet,
    ethRpcUrl,
    currentChainId,
    factoryAddress,
    directoryAddress,
    fileHash,
    title,
    artistName,
    description,
    releaseMetadata,
    durationSeconds,
    accessMode,
    priceDot,
    personhoodLevel,
    royaltyBps,
    additionalRoyaltySplits,
    audioSource,
    coverFile,
    artistTracks,
    transactionFeedback,
    setTransactionFeedback,
    refreshCatalogFromRegistry,
    setAudioCID,
    setCoverCID,
    audioUploadRef,
    coverUploadRef
  } = deps;

  const runtimeReader = useMemo(() => createRuntimeReader({ ethRpcUrl, config: runtimeAdapterConfig }), [ethRpcUrl]);
  const [artistRuntimeAddress, setArtistRuntimeAddress] = useState<`0x${string}` | null>(null);
  const [artistRegistrationStatus, setArtistRegistrationStatus] = useState('Checking artist registration');
  const [isRegisteringArtist, setIsRegisteringArtist] = useState(false);
  const [isRefreshingArtistRuntime, setIsRefreshingArtistRuntime] = useState(false);
  const [rightsStatus, setRightsStatus] = useState('No audio file selected');
  const [royaltyPayments, setRoyaltyPayments] = useState<RoyaltyPayment[]>([]);
  const [allRoyaltyPayments, setAllRoyaltyPayments] = useState<RoyaltyPayment[]>([]);
  const [royaltyHistoryState, setRoyaltyHistoryState] = useState<EarningsHistoryState>('idle');
  const [royaltyUpdatedAt, setRoyaltyUpdatedAt] = useState<number | null>(null);
  const [claimableRoyaltyWei, setClaimableRoyaltyWei] = useState(0n);
  const [royaltyRuntimeSummaries, setRoyaltyRuntimeSummaries] = useState<RoyaltyRuntimeSummary[]>([]);
  const [royaltyStatus, setRoyaltyStatus] = useState('No artist profile selected');
  const [isRefreshingRoyalties, setIsRefreshingRoyalties] = useState(false);
  const [isClaimingRoyalties, setIsClaimingRoyalties] = useState(false);
  const [expandedRoyaltyPaymentId, setExpandedRoyaltyPaymentId] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [releaseActionId, setReleaseActionId] = useState<string | null>(null);
  const publication = usePublicationConfirmation({
    tracks: artistTracks,
    refresh: refreshCatalogFromRegistry,
    setFeedback: setTransactionFeedback,
    setStatus: setRightsStatus,
    activeFeedback: transactionFeedback,
    onPublished: deps.onReleasePublished
  });

  // Earnings combine public EVM events with verified native receipts. This reader
  // cannot sign, grant access, or replace the configured contract writer.
  const nativeHistoryApiUrl = nativeRoyaltyApiUrl();
  const royaltyHistoryReader = useMemo(
    () =>
      createViemRuntimeReader({
        ethRpcUrl,
        nativeHistoryApiUrl
      }),
    [ethRpcUrl, nativeHistoryApiUrl]
  );
  const royaltyScope = JSON.stringify([
    activeEvmAddress.toLowerCase(),
    currentChainId,
    ethRpcUrl,
    artistRuntimeAddress,
    Boolean(connectedWallet),
    listKnownRoyaltyRuntimeCandidates(artistTracks, activeEvmAddress, artistRuntimeAddress).map(candidate => candidate.runtimeAddress.toLowerCase())
  ]);
  const publicationAttemptRef = useRef<object | null>(null);
  const latestRegisterRights = useRef(registerRights);
  useLayoutEffect(() => {
    latestRegisterRights.current = registerRights;
  });
  const royaltyAttemptRef = useRef<object | null>(null);
  const royaltyRefreshGateRef = useRef<RefreshGate>({ current: null });
  useLayoutEffect(() => {
    royaltyAttemptRef.current = null;
    royaltyRefreshGateRef.current.current = null;
    setRoyaltyPayments([]);
    setAllRoyaltyPayments([]);
    setClaimableRoyaltyWei(0n);
    setRoyaltyRuntimeSummaries([]);
    setRoyaltyHistoryState('idle');
    setRoyaltyUpdatedAt(null);
    setIsRefreshingRoyalties(false);
    return () => {
      royaltyAttemptRef.current = null;
    };
  }, [royaltyScope]);

  const artistPublicationSafety = resolveConfiguredArtistPublicationSafety({
    explicitE2e: import.meta.env.DEV && isArtistPublishE2eScenarioRequested(),
    rpcUrl: ethRpcUrl,
    currentChainId,
    configuredFactory: factoryAddress,
    configuredDirectory: directoryAddress
  });
  const artistPublicationQuarantined = artistPublicationSafety.quarantined;
  const artistRegistrationConfigured = Boolean(factoryAddress && directoryAddress);
  const artistRegistrationAvailable = artistRegistrationConfigured && !artistPublicationQuarantined;

  async function getActiveWalletClient(): Promise<Awaited<ReturnType<typeof getWalletClient>>> {
    if (!connectedWallet) {
      throw new Error('Connect a wallet before signing this transaction.');
    }
    if (!connectedWallet.createEvmClient) {
      throw new Error('Artist publishing still requires an EVM wallet while Dotify contracts are being ported to the Product DevNet host signer.');
    }
    const chain = await resolveEvmChain(ethRpcUrl);
    if (connectedWallet.chainId !== undefined && connectedWallet.chainId !== chain.id) {
      throw new Error(chainMismatchMessage(chain.id, connectedWallet.chainId));
    }
    return connectedWallet.createEvmClient(chain, ethRpcUrl) as Awaited<ReturnType<typeof getWalletClient>>;
  }

  function getRuntimeWriter() {
    const signer = connectedWallet?.keyRequestSigner;
    const productAccount =
      connectedWallet?.method === 'product-host'
        ? {
            productId: productHostConfig.productId,
            evmAddress: connectedWallet.evmAddress,
            publicKey: signer && 'productPublicKey' in signer ? signer.productPublicKey : undefined
          }
        : undefined;

    return createRuntimeWriter({
      ethRpcUrl,
      getViemWalletClient: getActiveWalletClient,
      config: runtimeAdapterConfig,
      productAccount
    });
  }

  async function getUploadIdentity(): Promise<BackendUploadIdentity | undefined> {
    if (!isBackendConfigured()) return undefined;
    if (!connectedWallet) throw new Error('Connect your artist account before uploading release assets.');
    const chainId = currentChainId ?? connectedWallet.chainId ?? (await resolveEvmChain(ethRpcUrl)).id;
    if (connectedWallet.keyRequestSigner) return { chainId, signer: connectedWallet.keyRequestSigner };
    return { chainId, walletClient: await getActiveWalletClient() };
  }

  function releasePublicationTechnicalFacts(runtimeAddress: string | null = artistRuntimeAddress) {
    return buildReleaseTechnicalFacts({
      artistRecipient: activeEvmAddress,
      runtimeAddress,
      additionalSplits: additionalRoyaltySplits
    });
  }

  function artistSpaceTechnicalFacts(runtimeAddress: string | null = artistRuntimeAddress): TransactionFeedback['technicalFacts'] {
    return [
      buildArtistAddressFact('Artist account', activeEvmAddress, 'Connect the artist account'),
      buildArtistAddressFact('Artist space record', runtimeAddress, 'Created after the approvals finish')
    ];
  }

  async function refreshArtistRuntime(showBusy = false) {
    if (isArtistPublishE2e) {
      if (showBusy) {
        setIsRefreshingArtistRuntime(true);
      }
      setArtistRegistrationStatus('Checking your artist space');
      await new Promise(resolve => window.setTimeout(resolve, 10));
      const state = getArtistPublishE2eState();
      if (state.runtimeCreated) {
        setArtistRuntimeAddress(E2E_ARTIST_RUNTIME);
        setArtistRegistrationStatus('Artist space ready');
        if (showBusy) setIsRefreshingArtistRuntime(false);
        return E2E_ARTIST_RUNTIME;
      }
      setArtistRuntimeAddress(null);
      setArtistRegistrationStatus('Artist space not created yet');
      if (showBusy) setIsRefreshingArtistRuntime(false);
      return null;
    }

    // This refresh is intentionally read-only even when publication is
    // quarantined, so existing artist runtime state stays visible. Write paths
    // must continue to gate on artistPublicationQuarantined or
    // artistRegistrationAvailable before sending transactions.
    if (!artistRegistrationConfigured) {
      setArtistRuntimeAddress(null);
      setArtistRegistrationStatus('Artist publishing is not available yet.');
      return null;
    }

    if (showBusy) {
      setIsRefreshingArtistRuntime(true);
    }

    setArtistRegistrationStatus('Checking your artist space');

    try {
      const directoryExists = await runtimeReader.ensureContract(directoryAddress!);
      if (!directoryExists) {
        setArtistRuntimeAddress(null);
        setArtistRegistrationStatus('Artist registration is unavailable');
        return null;
      }

      const runtimeAddress = await runtimeReader.resolveArtistRuntime(directoryAddress!, activeEvmAddress);

      if (!runtimeAddress) {
        setArtistRuntimeAddress(null);
        setArtistRegistrationStatus(artistPublicationQuarantined ? artistPublicationSafety.reason : 'Artist space not created yet');
        return null;
      }

      setArtistRuntimeAddress(runtimeAddress);
      setArtistRegistrationStatus('Artist space ready');
      return runtimeAddress;
    } catch (runtimeError) {
      const message = runtimeError instanceof Error ? runtimeError.message : 'Unable to check your artist space';
      setArtistRuntimeAddress(null);
      setArtistRegistrationStatus(message);
      return null;
    } finally {
      if (showBusy) {
        setIsRefreshingArtistRuntime(false);
      }
    }
  }

  async function registerArtist() {
    if (artistPublicationQuarantined) {
      setArtistRegistrationStatus(artistPublicationSafety.reason);
      setTransactionFeedback({ tone: 'error', title: 'Artist publishing paused', message: artistPublicationSafety.reason });
      return;
    }

    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your account before creating an artist space.'
      });
      setArtistRegistrationStatus('Connect your account to create an artist space.');
      return;
    }

    if (isArtistPublishE2e) {
      const networkError = getArtistPublishE2eNetworkError(connectedWallet);
      if (networkError) {
        setArtistRegistrationStatus(networkError);
        setTransactionFeedback({
          tone: 'error',
          title: 'Network mismatch',
          message: networkError
        });
        return;
      }

      setIsRegisteringArtist(true);
      try {
        setArtistRegistrationStatus('Creating your artist space');
        await new Promise(resolve => window.setTimeout(resolve, 20));
        markArtistPublishRuntimeCreated();
        setArtistRuntimeAddress(E2E_ARTIST_RUNTIME);
        setArtistRegistrationStatus('Artist space ready');
        setRightsStatus('Artist space ready. Add music to publish your first release.');
        setTransactionFeedback({
          tone: 'success',
          title: 'Artist registered',
          message: 'Your artist space is ready. You can now prepare and publish music.',
          technicalFacts: artistSpaceTechnicalFacts(E2E_ARTIST_RUNTIME),
          txHash: E2E_ARTIST_PROFILE_TX_HASH
        });
      } finally {
        setIsRegisteringArtist(false);
      }
      return;
    }

    if (!artistRegistrationAvailable) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Artist registration unavailable',
        message: 'The publishing service is not configured yet. Technical details are available to the operator.'
      });
      return;
    }

    setIsRegisteringArtist(true);
    let pendingRuntime: `0x${string}` | null = null;

    try {
      const existingRuntime = await refreshArtistRuntime();
      if (existingRuntime) {
        setTransactionFeedback({
          tone: 'success',
          title: 'Artist already registered',
          message: 'This account already has an artist space and can publish music.'
        });
        return;
      }

      const factoryExists = await runtimeReader.ensureContract(factoryAddress!);
      if (!factoryExists) {
        setTransactionFeedback({
          tone: 'error',
          title: 'Publishing service unavailable',
          message: 'Dotify cannot reach the artist publishing service. Try again later or check Advanced for technical details.'
        });
        return;
      }

      const runtimeWriter = getRuntimeWriter();

      pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);

      let txHash: `0x${string}` | undefined;
      const confirmedBootstrapTxHashes: Partial<Record<number, `0x${string}`>> = {};

      if (!pendingRuntime) {
        setArtistRegistrationStatus(runtimeBootstrapSteps[0].label);
        setTransactionFeedback({
          tone: 'pending',
          title: 'Review artist registration',
          message: `Your artist space is created through ${runtimeBootstrapSteps.length} clear approvals. Each one adds a precise commitment you can review before continuing.`,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(0, 'active')
        });

        txHash = await runtimeWriter.createRuntime(factoryAddress!);

        setTransactionFeedback({
          tone: 'pending',
          title: 'Registering artist',
          message: 'Your artist space is being created. The next approval will appear after confirmation.',
          txHash,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(0, 'submitted', confirmedBootstrapTxHashes)
        });

        await runtimeWriter.waitForTransaction(txHash);
        confirmedBootstrapTxHashes[0] = txHash;
      } else {
        const pendingStage = await runtimeReader.pendingRuntimeStageOf(factoryAddress!, activeEvmAddress);
        const pendingStepIndex = Math.max(1, Math.min(runtimeBootstrapSteps.length - 1, pendingStage));
        setTransactionFeedback({
          tone: 'pending',
          title: 'Resuming artist registration',
          message: `Continuing setup for ${shorten(pendingRuntime, 10)}. The next commitment is shown below.`,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(pendingStepIndex, 'active')
        });
      }

      pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);

      while (pendingRuntime) {
        const currentStage = await runtimeReader.pendingRuntimeStageOf(factoryAddress!, activeEvmAddress);
        const stepIndex = Math.max(1, Math.min(runtimeBootstrapSteps.length - 1, currentStage));
        const step = runtimeBootstrapSteps[stepIndex];

        setArtistRegistrationStatus(step.label);
        setTransactionFeedback({
          tone: 'pending',
          title: 'Review artist registration',
          message: `Approval ${stepIndex + 1}/${runtimeBootstrapSteps.length}: ${step.detail}`,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(stepIndex, 'active', confirmedBootstrapTxHashes)
        });

        txHash = await runtimeWriter.installRuntimeStep(factoryAddress!);

        setTransactionFeedback({
          tone: 'pending',
          title: 'Registering artist',
          message: `${step.label} is being confirmed. The next approval will appear when this is done.`,
          txHash,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(stepIndex, 'submitted', confirmedBootstrapTxHashes)
        });

        await runtimeWriter.waitForTransaction(txHash);
        confirmedBootstrapTxHashes[stepIndex] = txHash;

        pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);
      }

      const runtimeAddress = await refreshArtistRuntime();

      if (!runtimeAddress) {
        throw new Error('Your artist space was not available after confirmation');
      }

      setRightsStatus('Artist space ready. Add music to publish your first release.');
      setTransactionFeedback({
        tone: 'success',
        title: 'Artist registered',
        message: 'Your artist space is ready. You can now prepare and publish music.',
        txHash,
        technicalFacts: artistSpaceTechnicalFacts(runtimeAddress),
        steps: artistRuntimeBootstrapRoadmap(runtimeBootstrapSteps.length - 1, 'complete', confirmedBootstrapTxHashes)
      });
    } catch (registrationError) {
      if (registrationError instanceof ArtistRuntimeStorageFundsError) {
        const fundingAddress =
          connectedWallet.method === 'product-host' && connectedWallet.evmAddress.toLowerCase() === activeEvmAddress.toLowerCase()
            ? connectedWallet.substrateAddress
            : undefined;
        const cause = registrationError.cause;
        setArtistRegistrationStatus('Add test PAS to continue artist setup.');
        setTransactionFeedback({
          tone: 'error',
          title: 'Add test PAS to continue',
          message: fundingAddress
            ? 'The storage deposit needs more PAS in your artist account on Paseo Asset Hub. Use the funding address below, then return to artist setup. This approval stopped before submission.'
            : 'The storage deposit needs more PAS in your artist account on Paseo Asset Hub. Reconnect your Polkadot account to recover its funding address. This approval stopped before submission.',
          ...(fundingAddress && {
            facts: [
              {
                label: 'Artist funding address',
                value: fundingAddress,
                code: true,
                copyValue: fundingAddress,
                copyLabel: 'Copy artist funding address'
              },
              { label: 'Paseo Asset Hub', value: 'Get test PAS', href: 'https://faucet.polkadot.io/paseo?parachain=1000' }
            ]
          }),
          technicalFacts: [
            ...(artistSpaceTechnicalFacts(pendingRuntime) ?? []),
            ...(cause instanceof Error ? [{ label: 'Details', value: cause.message }] : [])
          ]
        });
        return;
      }
      const message = describeArtistRegistrationError(registrationError);
      setArtistRegistrationStatus(message);
      setTransactionFeedback({
        tone: 'error',
        title: 'Artist registration failed',
        message,
        technicalFacts: [
          ...(artistSpaceTechnicalFacts(pendingRuntime) ?? []),
          ...(registrationError instanceof Error ? [{ label: 'Details', value: registrationError.message }] : [])
        ]
      });
    } finally {
      setIsRegisteringArtist(false);
    }
  }

  function getKnownRoyaltyRuntimeCandidates() {
    return listKnownRoyaltyRuntimeCandidates(artistTracks, activeEvmAddress, artistRuntimeAddress);
  }

  async function readRoyaltyRuntimeSummaries(): Promise<RoyaltyRuntimeSummary[]> {
    const candidates = getKnownRoyaltyRuntimeCandidates();
    return readRoyaltyRuntimeBalances(candidates, runtimeAddress => runtimeReader.getRoyaltyClaimable(runtimeAddress, activeEvmAddress));
  }

  async function refreshArtistRoyalties(showBusy = false, rerunAfterActive = false) {
    if (!connectedWallet) return;
    await runSerializedRefresh(
      royaltyRefreshGateRef.current,
      async () => {
        const attempt = {};
        royaltyAttemptRef.current = attempt;
        const isCurrent = () => royaltyAttemptRef.current === attempt;
        setIsRefreshingRoyalties(true);
        if (!royaltyUpdatedAt) setRoyaltyHistoryState('loading');
        if (showBusy || !royaltyUpdatedAt) setRoyaltyStatus('Checking release earnings...');

        try {
          const candidates = getKnownRoyaltyRuntimeCandidates();
          if (candidates.length === 0) {
            setRoyaltyPayments([]);
            setAllRoyaltyPayments([]);
            setClaimableRoyaltyWei(0n);
            setRoyaltyRuntimeSummaries([]);
            setRoyaltyHistoryState('ready');
            setRoyaltyUpdatedAt(Date.now());
            setRoyaltyStatus('No release earnings recorded for this account.');
            return;
          }

          const historyChainId = await getPublicClient(ethRpcUrl).getChainId();
          if (!currentChainId || historyChainId !== currentChainId) throw new Error('The earnings source could not be matched to your network.');

          const trackByRuntimeHash = new Map(
            artistTracks.flatMap(track => {
              const runtimeAddress = runtimeAddressFromTrackId(track);
              return runtimeAddress ? [[`${runtimeAddress.toLowerCase()}:${track.hash.toLowerCase()}`, track] as const] : [];
            })
          );
          const [summaries, runtimeResults] = await Promise.all([
            readRoyaltyRuntimeBalances(candidates, address => royaltyHistoryReader.getRoyaltyClaimable(address, activeEvmAddress)),
            Promise.all(
              candidates.map(async candidate => {
                try {
                  return {
                    candidate,
                    logs: await royaltyHistoryReader.listRoyaltyPaymentLogs(candidate.runtimeAddress),
                    error: null
                  };
                } catch (error) {
                  return { candidate, logs: [], error };
                }
              })
            )
          ]);
          if (!isCurrent()) return;
          const claimableWei = summaries.reduce((total, summary) => total + (summary.claimableWei ?? 0n), 0n);
          setClaimableRoyaltyWei(claimableWei);
          setRoyaltyRuntimeSummaries(summaries);
          const logs = runtimeResults.flatMap(result => result.logs);
          const payments = logs
            .map(log => {
              const track = trackByRuntimeHash.get(`${log.runtimeAddress.toLowerCase()}:${log.trackHash.toLowerCase()}`);

              return {
                id: `${log.runtimeAddress}-${log.transactionHash}-${log.logIndex}`,
                runtimeAddress: log.runtimeAddress,
                trackHash: log.trackHash,
                trackTitle: track?.title ?? shorten(log.trackHash, 14),
                listener: log.listener,
                recipient: log.recipient,
                amountWei: log.amountWei,
                amountDot: formatWeiAsDot(log.amountWei),
                settlement: log.settlement,
                ...(log.pendingTotalWei !== undefined ? { pendingTotalWei: log.pendingTotalWei } : {}),
                ...(log.claimedAtMs !== undefined ? { claimedAtMs: log.claimedAtMs } : {}),
                ...(log.claimTransactionHash !== undefined ? { claimTransactionHash: log.claimTransactionHash } : {}),
                proofKind: log.proofKind,
                claimProofKind: log.claimProofKind,
                paidAtMs: log.paidAtMs,
                transactionHash: log.transactionHash,
                blockNumber: log.blockNumber,
                logIndex: log.logIndex
              } satisfies RoyaltyPayment;
            })
            .sort((left, right) => {
              if (left.blockNumber !== right.blockNumber) {
                return left.blockNumber > right.blockNumber ? -1 : 1;
              }
              return right.logIndex - left.logIndex;
            });

          const failedHistoryRuntimeCount = runtimeResults.filter(result => result.error).length;
          if (failedHistoryRuntimeCount === 0) {
            setAllRoyaltyPayments(payments);
            setRoyaltyPayments(payments.filter(payment => payment.recipient.toLowerCase() === activeEvmAddress.toLowerCase()));
            setRoyaltyHistoryState('ready');
            setRoyaltyUpdatedAt(Date.now());
          } else {
            setRoyaltyHistoryState(royaltyUpdatedAt ? 'stale' : 'unavailable');
          }
          const unavailableBalanceCount = summaries.filter(summary => summary.claimableWei === null).length;
          if (unavailableBalanceCount > 0) {
            setRoyaltyStatus(
              `${unavailableBalanceCount} royalty balance${unavailableBalanceCount === 1 ? ' is' : 's are'} unavailable. Refresh to check again${failedHistoryRuntimeCount > 0 ? '; detailed payment history is also incomplete' : ''}.`
            );
          } else if (failedHistoryRuntimeCount > 0) {
            setRoyaltyStatus(
              royaltyUpdatedAt ? 'Earnings could not be refreshed. Showing the last complete reading.' : 'Payment history is unavailable. Refresh to try again.'
            );
          } else {
            setRoyaltyStatus(
              payments.length > 0 || claimableWei > 0n ? 'Release payments checked against on-chain records.' : 'No access payments recorded yet.'
            );
          }
        } catch (royaltyError) {
          if (!isCurrent()) return;
          const message = royaltyError instanceof Error ? royaltyError.message : 'Unable to load royalty payments';
          setRoyaltyHistoryState(royaltyUpdatedAt ? 'stale' : 'unavailable');
          setRoyaltyStatus(`Earnings could not be refreshed. ${message}`);
        } finally {
          if (isCurrent()) {
            royaltyAttemptRef.current = null;
            setIsRefreshingRoyalties(false);
          }
        }
      },
      rerunAfterActive
    );
  }

  function createRightsManifest(
    contentHash: `0x${string}`,
    royaltyRecipients: `0x${string}`[],
    royaltyShares: number[],
    resolvedAudioCID: string,
    resolvedCoverCID: string,
    resolvedAudioRef: string
  ): DotifyTrackManifest {
    const details = normalizeReleaseDetails({ title, artistName, description });
    const detailsError = releaseDetailsPreflightError(details);
    if (detailsError) throw new Error(detailsError);
    const keyVersion = protectedAudioUploadToKeyVersion(resolvedAudioRef);
    return {
      schema: 'dotify.track.v2',
      createdAt: new Date().toISOString(),
      assets: {
        audioCID: audioReferenceForMetadata(resolvedAudioRef, resolvedAudioCID),
        coverCID: resolvedCoverCID,
        encrypted: true,
        ...(keyVersion ? { keyVersion } : {})
      },
      track: {
        contentHash,
        ...details,
        durationSeconds,
        accessMode,
        priceDot: priceDotForAccessMode(accessMode, priceDot),
        requiredPersonhood: manifestRequiredPersonhood(accessMode, personhoodLevel),
        zone: 'Studio'
      },
      editorial: normalizeReleaseMetadata(releaseMetadata),
      royalties: royaltyRecipients.map((recipient, index) => ({
        recipient,
        bps: royaltyShares[index] ?? 0
      })),
      settlement: {
        target: 'evm',
        royaltyBps: royaltyShares.reduce((total, bps) => total + bps, 0),
        pricePlanck: dotToPlanck(priceDotForAccessMode(accessMode, priceDot)).toString()
      }
    };
  }

  function blockUnverifiedOffer(mode: AccessMode) {
    if (mode !== 'subscription') return false;
    setTransactionFeedback({
      tone: 'error',
      title: 'Subscription rehearsal only',
      message: 'Monthly releases need verified payments and access. No change was submitted.'
    });
    return true;
  }

  async function registerRights() {
    if (blockUnverifiedOffer(accessMode)) return;
    if (publication.pending || publicationAttemptRef.current) return;
    if (artistPublicationQuarantined) {
      setRightsStatus('Artist publishing temporarily paused');
      setTransactionFeedback({ tone: 'error', title: 'Artist publishing paused', message: artistPublicationSafety.reason });
      return;
    }

    if (!connectedWallet) {
      setRightsStatus('Connect your account before publishing');
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before publishing a release.'
      });
      return;
    }

    if (!fileHash) {
      setRightsStatus('Select an audio file');
      return;
    }

    // Validate before runtime reads, signatures, encoding or storage. Keep any
    // prepared upload refs intact so correcting text never discards the music.
    const details = normalizeReleaseDetails({ title, artistName, description });
    const detailsError = releaseDetailsPreflightError(details);
    if (detailsError) {
      setRightsStatus(detailsError);
      setTransactionFeedback({
        tone: 'error',
        title: 'Complete your release details',
        message: `${detailsError} Open Details to make the change. Your music and cover stay saved.`
      });
      return;
    }

    const royaltySplitError = releaseRoyaltySplitPreflightError(accessMode, royaltyBps, additionalRoyaltySplits);
    if (royaltySplitError) {
      setRightsStatus(royaltySplitError);
      setTransactionFeedback({
        tone: 'error',
        title: 'Payment split incomplete',
        message: royaltySplitError,
        technicalFacts: releasePublicationTechnicalFacts(),
        steps: buildReleasePublicationRoadmap('assets')
      });
      return;
    }

    const attempt = {};
    publicationAttemptRef.current = attempt;
    let preparingAssets = true;
    const operationId = `publication:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
    const setPublicationFeedback = (feedback: TransactionFeedback, start = false) =>
      setTransactionFeedback(previous => {
        // Reducing this modal lets the artist use other tasks. Background
        // progress must not replace another task's approval/status dialog.
        if (!start && previous && previous.operationId !== operationId) return previous;
        return { ...feedback, operationId, operationKind: 'publication' };
      });
    setIsRegistering(true);
    let publicationStage: ReleasePublicationStage = 'assets';
    setPublicationFeedback(
      {
        tone: 'pending',
        title: 'Preparing your release',
        message: 'Dotify is checking your music and the choices you reviewed. Nothing is published yet.',
        technicalFacts: releasePublicationTechnicalFacts(),
        steps: buildReleasePublicationRoadmap(publicationStage)
      },
      true
    );

    let runtimeAddress = artistRuntimeAddress;
    let submittedRegistrationTxHash: `0x${string}` | undefined;
    let registrationTransactionConfirmed = false;
    try {
      if (isArtistPublishE2e) {
        const networkError = getArtistPublishE2eNetworkError(connectedWallet);
        if (networkError) {
          throw new Error(networkError);
        }
      }

      if (artistRegistrationAvailable) {
        setRightsStatus('Checking artist registration');
        const resolvedRuntime = await refreshArtistRuntime();
        if (!resolvedRuntime) {
          setPublicationFeedback({
            tone: 'error',
            title: 'Artist space required',
            message: 'Create your artist space first, then return to publish this release.',
            technicalFacts: releasePublicationTechnicalFacts(null)
          });
          setRightsStatus('Create your artist space before publishing');
          return;
        }
        runtimeAddress = resolvedRuntime;
      }

      if (!isArtistPublishE2e && runtimeAddress) {
        assertClassicPrice(
          encodeAccessMode(accessMode),
          dotToPlanck(priceDotForAccessMode(accessMode, priceDot)),
          await runtimeReader.getNativeTokenDecimals(runtimeAddress)
        );
      }
      publicationStage = 'assets';
      const showAssetProgress = (title: string, message: string) => {
        if (!preparingAssets || publicationAttemptRef.current !== attempt) return;
        setRightsStatus(message);
        setPublicationFeedback({
          tone: 'pending',
          title,
          message,
          technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
          steps: buildReleasePublicationRoadmap('assets')
        });
      };
      showAssetProgress('Preparing your music', 'Dotify is preparing and protecting the audio for this release.');
      // Raw audio bytes feed the protected (server-encrypted) upload. Access
      // model v2: everything is encrypted at rest, no preview asset exists - the
      // access mode alone decides who gets the key.
      const rawAudioBlob = audioSource ? await fetch(audioSource).then(r => r.blob()) : null;
      const rawAudioBytes = rawAudioBlob ? new Uint8Array(await rawAudioBlob.arrayBuffer()) : null;
      const uploadIdentity = await getUploadIdentity();
      const serial = Boolean(uploadIdentity);
      let audioResolved = false;
      const uploadAudioForCurrentRuntime = () =>
        rawAudioBytes
          ? uploadProtectedAudio({ bytes: rawAudioBytes, name: title || 'audio', mime: rawAudioBlob?.type ?? '' }, fileHash, {
              ...uploadIdentity!,
              onAudioPreparation: (phase, progress) => {
                if (audioResolved) return;
                const title = phase === 'publishing' || phase === 'ready' ? 'Saving your audio' : 'Preparing your music';
                showAssetProgress(title, audioPreparationLabel(phase, progress));
              }
            })
          : Promise.resolve('');

      const [resolvedAudioUpload, resolvedCoverCID] = await preparePublicationAssets({
        serial,
        audio: async () => {
          const audio = await resolvePreparedAudioUploadForRuntime({
            ref: audioUploadRef,
            upload: uploadAudioForCurrentRuntime,
            publicationRuntimeAddress: runtimeAddress,
            canRetry: Boolean(rawAudioBytes),
            onBeforeRetry: () =>
              showAssetProgress(
                'Refreshing protected audio',
                'The prepared audio belongs to another artist space. Dotify is preparing it again for this release.'
              ),
            mismatchMessage: preparedAudioRuntimeMismatchMessage
          });
          // A delayed audio update must leave the cover status in place.
          audioResolved = true;
          if (serial && coverFile && protectedAudioUploadToRef(audio)) {
            showAssetProgress('Saving your cover', 'Your audio is saved. Dotify is uploading the cover for this release.');
          }
          return audio;
        },
        cover: () =>
          resolvePreparedUpload(coverUploadRef, () =>
            coverFile
              ? uploadFileToPinata(coverFile, coverFile.name, { app: 'dotify', type: 'cover' }, { ...uploadIdentity!, contentHash: fileHash })
              : Promise.resolve('')
          )
      });

      preparingAssets = false;
      const resolvedAudioRef = resolvedAudioUpload ? protectedAudioUploadToRef(resolvedAudioUpload) : '';
      if (!resolvedAudioRef.trim()) {
        throw new Error('Audio upload did not complete. Select the audio file again and retry.');
      }
      const resolvedAudioCID = resolvedAudioUpload ? protectedAudioUploadToCID(resolvedAudioUpload) : '';

      if (resolvedAudioCID) setAudioCID(resolvedAudioCID);
      if (resolvedCoverCID) setCoverCID(resolvedCoverCID);

      const {
        recipients: royaltyRecipients,
        shares: royaltyShares,
        totalBps: totalRoyaltyBps
      } = resolveReleaseRoyaltySplits(activeEvmAddress, accessMode, royaltyBps, additionalRoyaltySplits);
      const manifest = createRightsManifest(fileHash, royaltyRecipients, royaltyShares, resolvedAudioCID, resolvedCoverCID, resolvedAudioRef);

      setRightsStatus('Saving release details…');
      publicationStage = 'manifest';
      setPublicationFeedback({
        tone: 'pending',
        title: 'Saving release details',
        message: 'Dotify is saving the listening and support choices attached to this release.',
        technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage)
      });
      const metadataCID = await uploadJsonToPinata(manifest, `${manifest.track.title}.json`, { app: 'dotify', type: 'track-metadata' }, uploadIdentity);
      const ipfsMetadataRef = `ipfs://${metadataCID}`;

      if (isArtistPublishE2e) {
        if (!runtimeAddress) {
          throw new Error('Artist space missing');
        }
        const targetRuntimeAddress = runtimeAddress;
        const e2eScenario = getArtistPublishE2eScenario();
        if (e2eScenario === 'transaction-failure') {
          recordArtistPublishTransactionFailure();
          throw new Error('E2E registration transaction rejected.');
        }
        publicationStage = 'registry';
        submittedRegistrationTxHash = E2E_ARTIST_RELEASE_TX_HASH;
        if (e2eScenario === 'transaction-timeout') {
          recordArtistPublishTrackRegistration();
          recordArtistPublishTransactionFailure();
          setRightsStatus('Waiting for your approval to confirm');
          setPublicationFeedback({
            tone: 'pending',
            title: 'Waiting for confirmation',
            message: 'Your approval was submitted. Dotify is waiting for confirmation.',
            technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
            steps: buildReleasePublicationRoadmap(publicationStage, E2E_ARTIST_RELEASE_TX_HASH),
            txHash: E2E_ARTIST_RELEASE_TX_HASH
          });
          throw new Error('E2E registration transaction timed out.');
        }

        const track = createArtistPublishE2eTrack({
          artistAddress: activeEvmAddress,
          runtimeAddress: targetRuntimeAddress,
          hash: fileHash,
          ...details,
          accessMode,
          priceDot,
          personhoodLevel,
          royaltyBps: totalRoyaltyBps,
          audioCID: resolvedAudioCID,
          coverCID: resolvedCoverCID,
          metadataCID
        });
        if (e2eScenario === 'catalog-delay' || e2eScenario === 'catalog-long-delay') {
          recordArtistPublishTrackRegistration();
          window.setTimeout(() => publishArtistPublishE2eTrack(track, false), e2eScenario === 'catalog-long-delay' ? 75_000 : 1200);
        } else if (e2eScenario === 'catalog-hash-collision') {
          publishArtistPublishE2eTrack(
            createArtistPublishE2eTrack({
              artistAddress: activeEvmAddress,
              runtimeAddress: E2E_ARTIST_COLLISION_RUNTIME,
              hash: fileHash,
              ...details,
              accessMode,
              priceDot,
              personhoodLevel,
              royaltyBps: totalRoyaltyBps,
              audioCID: resolvedAudioCID,
              coverCID: resolvedCoverCID,
              metadataCID
            })
          );
        } else {
          publishArtistPublishE2eTrack(track);
        }
        registrationTransactionConfirmed = true;
        publicationStage = 'catalog';
        setRightsStatus('Checking that the release is visible');
        setPublicationFeedback({
          tone: 'pending',
          title: 'Checking your release',
          message: 'Your approval is confirmed. Dotify is checking the catalog before calling the release published.',
          technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
          steps: buildReleasePublicationRoadmap('catalog', E2E_ARTIST_RELEASE_TX_HASH),
          txHash: E2E_ARTIST_RELEASE_TX_HASH
        });
        publication.confirm({
          account: activeEvmAddress,
          runtime: targetRuntimeAddress,
          hash: fileHash,
          feedback: {
            operationId,
            operationKind: 'publication',
            tone: 'pending',
            title: 'Making your release visible',
            message: '',
            technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
            steps: buildReleasePublicationRoadmap('catalog', E2E_ARTIST_RELEASE_TX_HASH),
            txHash: E2E_ARTIST_RELEASE_TX_HASH
          }
        });
        return;
      }

      if (!factoryAddress || !directoryAddress) {
        setRightsStatus('Rights staged');
        setPublicationFeedback({
          tone: 'success',
          title: 'Release prepared',
          message: 'The release draft is ready, but the publishing service must be configured before it can become visible.',
          technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }

      setRightsStatus('Checking the publishing service');
      setPublicationFeedback({
        tone: 'pending',
        title: 'Checking publishing service',
        message: 'Dotify is checking that publication is available before asking for approval.',
        technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage)
      });
      const factoryExists = await runtimeReader.ensureContract(factoryAddress);
      if (!factoryExists) {
        setRightsStatus('Publishing service unavailable');
        setPublicationFeedback({
          tone: 'error',
          title: 'Publishing service unavailable',
          message: 'Dotify cannot reach the publishing service. Try again later or ask the host operator to check Advanced.',
          technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }

      if (!runtimeAddress) {
        setRightsStatus('Artist space missing');
        setPublicationFeedback({
          tone: 'error',
          title: 'Artist space missing',
          message: 'Create your artist space before publishing a release.',
          technicalFacts: releasePublicationTechnicalFacts(null),
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }

      const targetRuntimeAddress = runtimeAddress;
      const runtimeWriter = getRuntimeWriter();
      const ipfsAudioRef = resolvedAudioRef || localAudioRef(fileHash);
      const ipfsCoverRef = resolvedCoverCID ? `ipfs://${resolvedCoverCID}` : `dotify:cover:${fileHash}`;

      setRightsStatus('Waiting for publication approval');
      publicationStage = 'registry';
      setPublicationFeedback({
        tone: 'pending',
        title: 'Approve publication',
        message: 'Review the publication in your account. Dotify will only call the release published after it appears in the catalog.',
        technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage)
      });

      const txHash = await runtimeWriter.registerTrack(targetRuntimeAddress, {
        contentHash: fileHash,
        ...details,
        imageRef: ipfsCoverRef,
        audioRef: ipfsAudioRef,
        metadataRef: ipfsMetadataRef,
        artistContractRef: `dotify:self-certified:${fileHash}`,
        accessMode: encodeAccessMode(accessMode),
        pricePlanck: dotToPlanck(priceDotForAccessMode(accessMode, priceDot)),
        requiredPersonhood: encodeRequiredPersonhood(accessMode, personhoodLevel),
        royaltyRecipients,
        royaltyShares
      });
      submittedRegistrationTxHash = txHash;

      setRightsStatus('Waiting for your approval to confirm');
      setPublicationFeedback({
        tone: 'pending',
        title: 'Waiting for confirmation',
        message: 'Your approval was submitted. Dotify is waiting for confirmation.',
        txHash,
        technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage, txHash)
      });
      await runtimeWriter.waitForTransaction(txHash);
      registrationTransactionConfirmed = true;
      publicationStage = 'catalog';
      setRightsStatus('Checking that the release is visible');
      setPublicationFeedback({
        tone: 'pending',
        title: 'Checking your release',
        message: 'Your approval is confirmed. Dotify is checking the catalog before calling the release published.',
        txHash,
        technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage, txHash)
      });
      publication.confirm({
        account: activeEvmAddress,
        runtime: targetRuntimeAddress,
        hash: fileHash,
        feedback: {
          operationId,
          operationKind: 'publication',
          tone: 'pending',
          title: 'Making your release visible',
          message: '',
          txHash,
          proofKind: runtimeWriter.contributionConfirmationMode === 'finalized-event' ? 'substrate-extrinsic' : 'evm-transaction',
          technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
          steps: buildReleasePublicationRoadmap('catalog', txHash)
        }
      });
    } catch (registrationError) {
      preparingAssets = false;
      const message = registrationError instanceof Error ? registrationError.message : 'Registration failed';
      setRightsStatus(message);
      if (registrationError instanceof ProductHostSigningAllowanceError && !submittedRegistrationTxHash) {
        setPublicationFeedback({
          tone: 'error',
          title: message,
          message:
            'Polkadot could not send the sign-in request. If you are on Desktop or Web, check the connection to your Polkadot app, then retry here with the same draft.',
          facts: [{ label: 'Polkadot connection', value: 'Pair your device', href: 'https://developers.polkadot.com/apps/get-started/' }],
          technicalFacts: [
            ...releasePublicationTechnicalFacts(runtimeAddress),
            { label: 'Signing transport', value: 'Statement Store rejected the sign-in request (noAllowance).' }
          ],
          recoveryAction: {
            label: 'Retry with this draft',
            run: () => {
              void latestRegisterRights.current();
            }
          },
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }
      if (registrationError instanceof PublicationCapacityError && !submittedRegistrationTxHash) {
        setPublicationFeedback({
          tone: 'error',
          ...publicationCapacityFeedback(registrationError, { runtimeAddress, contentHash: fileHash }),
          recoveryAction: {
            label: 'Check capacity and retry',
            run: () => {
              void latestRegisterRights.current();
            }
          },
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }
      const pending = registrationError instanceof AudioPreparationPending && !submittedRegistrationTxHash;
      setPublicationFeedback({
        tone: pending ? 'pending' : 'error',
        title: pending ? 'Preparation is saved' : 'Publication needs attention',
        ...(pending
          ? {
              recoveryAction: {
                label: 'Check preparation',
                checkPreparation: true,
                run: () => {
                  void latestRegisterRights.current();
                }
              }
            }
          : registrationError instanceof PreparedReleaseRecoveryError && !submittedRegistrationTxHash && deps.onReviewPreparedRelease
            ? { recoveryAction: { label: 'Review prepared release', run: () => deps.onReviewPreparedRelease?.(registrationError.preparedRelease) } }
            : registrationError instanceof AudioPreparationError && !submittedRegistrationTxHash && registrationError.canRetry
              ? {
                  recoveryAction: {
                    label: 'Retry preparation',
                    run: () => {
                      // The artist may have edited the draft or changed accounts
                      // while preparation ran in the background. Revalidate the
                      // current context rather than the failed attempt's closure.
                      void latestRegisterRights.current();
                    }
                  }
                }
              : registrationError instanceof AudioPreparationError && registrationError.discard && !submittedRegistrationTxHash
                ? {
                    recoveryAction: {
                      label: 'Discard failed preparation',
                      run: () => {
                        void registrationError.discard!()
                          .then(() => {
                            audioUploadRef.current = null;
                            setRightsStatus('Ready to prepare your music again');
                            setPublicationFeedback({
                              tone: 'success',
                              title: 'Ready to try again',
                              message: 'Your release draft is unchanged. Publish again to prepare your music.'
                            });
                          })
                          .catch((error: unknown) =>
                            setPublicationFeedback({
                              tone: 'error',
                              title: 'Preparation is still saved',
                              message:
                                (error as { code?: string } | null)?.code === 'STREAMING_RECOVERY_REQUIRED'
                                  ? 'Your prepared music is saved. A storage operation still needs checking. Please contact the Dotify operator to recover it.'
                                  : 'The failed preparation could not be removed. Reconnect your artist account and try again.'
                            })
                          );
                      }
                    }
                  }
                : {}),
        message: pending
          ? message
          : buildReleaseRegistrationFailureMessage({
              error: message,
              submittedTxHash: submittedRegistrationTxHash,
              registrationConfirmed: registrationTransactionConfirmed
            }),
        txHash: submittedRegistrationTxHash,
        technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
        steps: buildReleasePublicationRoadmap(registrationTransactionConfirmed ? 'catalog' : publicationStage, submittedRegistrationTxHash)
      });
    } finally {
      preparingAssets = false;
      if (publicationAttemptRef.current === attempt) publicationAttemptRef.current = null;
      setIsRegistering(false);
    }
  }

  async function updateReleaseAccessMode(track: CatalogTrack, nextAccessMode: AccessMode, nextPriceDot: string, nextPersonhoodLevel: PersonhoodLevel) {
    if (blockUnverifiedOffer(nextAccessMode)) return;
    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before updating this release.'
      });
      return;
    }
    if (track.active === false) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Release inactive',
        message: 'Reactivate this release before changing its access policy.'
      });
      return;
    }

    const runtimeAddress = runtimeAddressFromTrackId(track);
    if (!runtimeAddress) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Artist space missing',
        message: 'This release is not linked to an artist space.'
      });
      return;
    }

    setReleaseActionId(`${track.id}:access`);
    try {
      const runtimeWriter = getRuntimeWriter();
      setTransactionFeedback({
        tone: 'pending',
        title: 'Updating access',
        message: `Changing "${track.title}" access policy.`
      });
      const txHash = await runtimeWriter.setAccessMode(runtimeAddress, {
        contentHash: track.hash,
        accessMode: encodeAccessMode(nextAccessMode),
        pricePlanck: dotToPlanck(priceDotForAccessMode(nextAccessMode, nextPriceDot)),
        requiredPersonhood: encodeRequiredPersonhood(nextAccessMode, nextPersonhoodLevel)
      });
      setTransactionFeedback({ tone: 'pending', title: 'Awaiting confirmation', message: 'Access update submitted.', txHash });
      await runtimeWriter.waitForTransaction(txHash);
      await refreshCatalogFromRegistry(track.hash);
      setTransactionFeedback({
        tone: 'success',
        title: 'Access updated',
        message: `"${track.title}" now uses the selected access policy.`,
        txHash
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Access update failed';
      setTransactionFeedback({ tone: 'error', title: 'Access update failed', message });
    } finally {
      setReleaseActionId(null);
    }
  }

  async function setReleaseActive(track: CatalogTrack, active: boolean) {
    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before updating this release.'
      });
      return;
    }

    const runtimeAddress = runtimeAddressFromTrackId(track);
    if (!runtimeAddress) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Artist space missing',
        message: 'This release is not linked to an artist space.'
      });
      return;
    }

    setReleaseActionId(`${track.id}:active`);
    try {
      const runtimeWriter = getRuntimeWriter();
      setTransactionFeedback({
        tone: 'pending',
        title: active ? 'Reactivating release' : 'Deactivating release',
        message: `${active ? 'Reactivating' : 'Deactivating'} "${track.title}".`
      });
      const txHash = await runtimeWriter.setReleaseActive(runtimeAddress, track.hash, active);
      setTransactionFeedback({ tone: 'pending', title: 'Awaiting confirmation', message: 'Release status update submitted.', txHash });
      await runtimeWriter.waitForTransaction(txHash);
      await refreshCatalogFromRegistry(track.hash);
      setTransactionFeedback({
        tone: 'success',
        title: active ? 'Release reactivated' : 'Release deactivated',
        message: active ? `"${track.title}" is back in the public catalog.` : `"${track.title}" is hidden from playback and access grants.`,
        txHash
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Release status update failed';
      setTransactionFeedback({ tone: 'error', title: 'Release update failed', message });
    } finally {
      setReleaseActionId(null);
    }
  }

  async function claimRoyalties() {
    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect the recipient account before collecting pending support.'
      });
      return;
    }

    setIsClaimingRoyalties(true);
    let lastTxHash: `0x${string}` | undefined;
    try {
      const summaries = await readRoyaltyRuntimeSummaries();
      const claimTargets = summaries.filter(
        (summary): summary is RoyaltyRuntimeSummary & { claimableWei: bigint } => summary.claimableWei !== null && summary.claimableWei > 0n
      );
      const unreadableBalanceCount = summaries.filter(summary => summary.claimableWei === null).length;
      const totalClaimableWei = summaries.reduce((total, summary) => total + (summary.claimableWei ?? 0n), 0n);
      setRoyaltyRuntimeSummaries(summaries);
      setClaimableRoyaltyWei(totalClaimableWei);

      if (summaries.length === 0) {
        setTransactionFeedback({
          tone: 'error',
          title: 'No support record found',
          message: 'Dotify found no support balance for this account.'
        });
        return;
      }

      if (claimTargets.length === 0) {
        if (unreadableBalanceCount > 0) {
          setTransactionFeedback({
            tone: 'error',
            title: 'Royalty balance unavailable',
            message: `Dotify could not read ${unreadableBalanceCount} known runtime balance${unreadableBalanceCount === 1 ? '' : 's'}. Nothing was submitted. Refresh the ledger before trying again.`
          });
          return;
        }
        setTransactionFeedback({
          tone: 'success',
          title: 'No pending royalties',
          message: 'This account has no support balance ready to collect.'
        });
        return;
      }

      const runtimeWriter = getRuntimeWriter();
      const historyWarnings: { hash: `0x${string}`; block?: number }[] = [];
      const unresolvedRuntimes: string[] = [];
      const unreadableRuntimes: string[] = [];

      setTransactionFeedback({
        tone: 'pending',
        title: 'Claiming royalties',
        message: `Submitting ${claimTargets.length} pending support claim${claimTargets.length === 1 ? '' : 's'}.`
      });

      for (const target of claimTargets) {
        const txHash = await runtimeWriter.claimRoyalty(target.runtimeAddress, activeEvmAddress);
        lastTxHash = txHash;
        const warning = runtimeWriter.getRoyaltyReceiptWarning?.(txHash);
        if (warning) historyWarnings.push({ hash: txHash, block: warning.block?.number });
        setTransactionFeedback({
          tone: 'pending',
          title: 'Royalty claim submitted',
          message: `Waiting for ${shorten(target.runtimeAddress, 10)} before refreshing the settlement ledger.`,
          txHash
        });
        await runtimeWriter.waitForTransaction(txHash);
        const remainingClaimableWei = await royaltyHistoryReader.getRoyaltyClaimable(target.runtimeAddress, activeEvmAddress).catch(() => null);
        if (remainingClaimableWei === null) {
          unreadableRuntimes.push(target.runtimeAddress);
        } else if (remainingClaimableWei > 0n) {
          unresolvedRuntimes.push(target.runtimeAddress);
        }
      }

      await refreshArtistRoyalties(false, true);

      if (unreadableRuntimes.length > 0) {
        setTransactionFeedback({
          tone: 'error',
          title: 'Royalty claim readback unavailable',
          message:
            'One or more transactions were included, but Dotify could not confirm every pending balance. Refresh the ledger before treating it as received.',
          txHash: lastTxHash
        });
        return;
      }

      if (unresolvedRuntimes.length > 0) {
        setTransactionFeedback({
          tone: 'error',
          title: 'Royalty claim still pending',
          message: 'At least one support balance could not be transferred yet. The amount remains available to collect.',
          txHash: lastTxHash
        });
        return;
      }

      if (unreadableBalanceCount > 0) {
        setTransactionFeedback({
          tone: 'error',
          title: 'Some balances still need checking',
          message: `Available royalties were claimed, but Dotify could not read ${unreadableBalanceCount} other runtime balance${unreadableBalanceCount === 1 ? '' : 's'}. Refresh the ledger before considering the settlement complete.`,
          txHash: lastTxHash
        });
        return;
      }

      setTransactionFeedback({
        tone: 'success',
        title: historyWarnings.length ? 'Royalties claimed; history needs attention' : 'Royalties claimed',
        message: historyWarnings.length
          ? 'All known pending balances were cleared. Keep these receipts: history could not be saved; sync it without submitting another claim.'
          : 'All known pending royalty balances were cleared.',
        technicalFacts: historyWarnings.map(warning => ({
          label: warning.block === undefined ? 'Finalized receipt' : `Finalized receipt · block ${warning.block}`,
          value: warning.hash
        })),
        txHash: lastTxHash
      });
    } catch (claimError) {
      const message = claimError instanceof Error ? claimError.message : 'Royalty claim failed';
      setTransactionFeedback({ tone: 'error', title: lastTxHash ? 'Some royalty claims need checking' : 'Royalty claim failed', message, txHash: lastTxHash });
    } finally {
      setIsClaimingRoyalties(false);
    }
  }

  function updateArtistName(nextName: string, setArtistName: (name: string) => void) {
    setArtistName(nextName);
    if (connectedWallet) {
      storeArtistName(activeEvmAddress, nextName);
    }
  }

  function clearArtistRuntime() {
    setArtistRuntimeAddress(null);
    setArtistRegistrationStatus('Connect your artist account to check your artist space');
  }

  const hasKnownRoyaltyRuntime = getKnownRoyaltyRuntimeCandidates().length > 0;

  return {
    // State
    artistRuntimeAddress,
    artistRegistrationStatus,
    isRegisteringArtist,
    isRefreshingArtistRuntime,
    rightsStatus,
    setRightsStatus,
    royaltyPayments,
    allRoyaltyPayments,
    royaltyHistoryState,
    royaltyScope,
    royaltyUpdatedAt,
    claimableRoyaltyWei,
    royaltyRuntimeSummaries,
    hasKnownRoyaltyRuntime,
    royaltyStatus,
    isRefreshingRoyalties,
    isClaimingRoyalties,
    expandedRoyaltyPaymentId,
    setExpandedRoyaltyPaymentId,
    isRegistering: isRegistering || publication.pending,
    publicationVisibility: publication.pending ? { checking: publication.checking, check: publication.checkVisibility } : null,
    releaseActionId,
    artistRegistrationAvailable,
    artistRegistrationConfigured,
    artistPublicationQuarantined,
    artistPublicationQuarantineReason: artistPublicationSafety.reason,
    // Functions
    registerArtist,
    refreshArtistRuntime,
    clearArtistRuntime,
    registerRights,
    updateReleaseAccessMode,
    setReleaseActive,
    claimRoyalties,
    refreshArtistRoyalties,
    createRightsManifest,
    getActiveWalletClient,
    updateArtistName
  };
}
