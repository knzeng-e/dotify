import { useDraftPreparation } from '../features/artist-studio/useDraftPreparation';
import { canRehearsePersonhood, listeningOfferIssue } from '../features/artist-studio/listeningOffer';
import { releaseScopeFor, type DraftAudio } from '../features/artist-studio/releaseDraft';
import { useArtistIdentity } from '../features/artist-studio/useArtistIdentity';
import { studioLabel, studioText } from '../i18n/studio';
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
  UploadUnconfirmed,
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
import { RuntimeTransactionReverted, type RuntimeTrackRegistration } from '../features/runtime/runtimePorts';
import { readPublicationReceipt } from '../features/runtime/publicationReceipt';
import { submissionUncertain, publicationDeclined, publicationReverted, type PublicationRecovery } from '../features/artist-studio/publicationRecovery';
import { ArtistRuntimeStorageFundsError } from '../features/runtime/productCdmRuntimeAdapter';
import { resolveRuntimeAdapterConfig } from '../features/runtime/runtimeAdapterConfig';
import { ProductHostSigningAllowanceError, resolveProductHostConfig } from '../features/productHost/productHost';
import { resolveConfiguredArtistPublicationSafety } from '../shared/config/deploymentSafety';
import { normalizeReleaseMetadata } from '../features/catalog/releaseMetadata';
import { describeArtistRegistrationError, formatWeiAsDot, shorten, dotToPlanck } from '../shared/utils/format';
import {
  artistPolicyFixture,
  isArtistPublishE2eTrack,
  createArtistPublishE2eTrack,
  E2E_ARTIST_COLLISION_RUNTIME,
  E2E_ARTIST_COVER_DATA_URL,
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
import { createReleaseUpdates, type RefreshRelease, type ReleaseUpdateState } from '../features/artist-studio/releaseUpdate';
import { reviewPreparation } from '../features/artist-studio/reviewPreparation';
import { usePublicationConfirmation } from '../features/artist-studio/usePublicationConfirmation';
import { usePublicationSession } from '../features/artist-studio/usePublicationSession';
import { startPublicationTiming } from '../features/artist-studio/publicationTiming';
import { storeArtistName } from '../features/artist-studio/artistCredit';

const runtimeAdapterConfig = resolveRuntimeAdapterConfig(import.meta.env);
const productHostConfig = resolveProductHostConfig(import.meta.env);

// Feedback only needs to distinguish attempts within this page. Starting a
// publication must not depend on browser UUID support.
let publicationSequence = 0;

const runtimeBootstrapSteps = [
  {
    label: 'Claim your artist space',
    detail: 'Create a home for your music and choose how to share it.'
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
    label: 'Keep your tracks up to date',
    detail: 'Correct titles, stories, and credits without publishing the music again.'
  },
  {
    label: 'Own the artist space',
    detail: 'Make your artist account responsible for the whole space and its tracks.'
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
    throw new Error(studioText('{label} royalty share must be a number.', { label }));
  }
  const bps = Math.trunc(value);
  if (bps < 0 || bps > 10_000) {
    throw new Error(studioText('{label} royalty share must be between 0% and 100%.', { label }));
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
    if (!recipient) {
      throw new Error(studioText('{label} needs an EVM address.', { label }));
    }
    if (!isAddress(recipient)) {
      throw new Error(studioText('{label} has an invalid EVM address.', { label }));
    }
    if (bps === 0) {
      throw new Error(studioText('{label} needs a royalty share above 0%, or remove the row.', { label }));
    }
    recipients.push(getAddress(recipient));
    shares.push(bps);
  }

  if (recipients.length > 16) throw new Error('Payments for a track can be shared by up to 16 recipients, including the artist.');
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

function preparedAudioRuntimeMismatchMessage(uploadRuntime: `0x${string}`, publicationRuntime: `0x${string}`): string {
  return studioText(
    'The prepared audio upload was encrypted for {original}, but this track is being published to {target}. Dotify will not register audio under a different runtime than the one that derived its content key. Select the audio file again and retry.',
    { original: shorten(uploadRuntime, 10), target: shorten(publicationRuntime, 10) }
  );
}

export { getStoredArtistName, storeArtistName } from '../features/artist-studio/artistCredit';

export type UseArtistConsoleDeps = {
  activeEvmAddress: `0x${string}`;
  connectedWallet: ConnectedWallet | null;
  ethRpcUrl: string;
  currentChainId: number | null;
  factoryAddress: `0x${string}` | undefined;
  directoryAddress: `0x${string}` | undefined;
  draftAudio: DraftAudio | null;
  draftBlocked: boolean;
  title: string;
  artistName: string;
  description: string;
  releaseMetadata: ReleaseEditorialMetadata;
  durationSeconds: number | null;
  accessMode: AccessMode | null;
  priceDot: string;
  personhoodLevel: PersonhoodLevel;
  royaltyBps: number;
  additionalRoyaltySplits: ReleaseRoyaltySplitDraft[];
  coverFile: File | null;
  artistTracks: CatalogTrack[];
  transactionFeedback?: TransactionFeedback | null;
  onReleasePublished?: (account: `0x${string}`, hash: `0x${string}`, canNavigate: boolean) => void;
  onReviewPreparedRelease?: (release: PreparedRelease) => void;
  setTransactionFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>;
  refreshCatalogFromRegistry: RefreshRelease;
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
    draftAudio,
    title,
    artistName,
    description,
    releaseMetadata,
    durationSeconds,
    accessMode: draftAccessMode,
    priceDot,
    personhoodLevel,
    royaltyBps,
    additionalRoyaltySplits,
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
  const [artistRegistrationStatus, setArtistRegistrationStatus] = useState('Checking artist registration');
  const [isRegisteringArtist, setIsRegisteringArtist] = useState(false);
  const [isRefreshingArtistRuntime, setIsRefreshingArtistRuntime] = useState(false);
  const [royaltyPayments, setRoyaltyPayments] = useState<RoyaltyPayment[]>([]);
  const [allRoyaltyPayments, setAllRoyaltyPayments] = useState<RoyaltyPayment[]>([]);
  const [royaltyHistoryState, setRoyaltyHistoryState] = useState<EarningsHistoryState>('idle');
  const [royaltyUpdatedAt, setRoyaltyUpdatedAt] = useState<number | null>(null);
  const [claimableRoyaltyWei, setClaimableRoyaltyWei] = useState(0n);
  const [royaltyRuntimeSummaries, setRoyaltyRuntimeSummaries] = useState<RoyaltyRuntimeSummary[]>([]);
  const [royaltyStatus, setRoyaltyStatus] = useState('No artist profile selected');
  const [isRefreshingRoyalties, setIsRefreshingRoyalties] = useState(false);
  const activeClaims = useRef(new Set<string>());
  const [claimingScopes, setClaimingScopes] = useState<ReadonlySet<string>>(() => new Set());
  const claimFeedback = useRef<TransactionFeedback | null>(null);
  const [expandedRoyaltyPaymentId, setExpandedRoyaltyPaymentId] = useState<string | null>(null);
  const [releaseState, setReleaseState] = useState<ReleaseUpdateState>({ releaseActionId: null, retries: new Map() });
  const latestRefresh = useRef(refreshCatalogFromRegistry);
  useLayoutEffect(() => {
    latestRefresh.current = refreshCatalogFromRegistry;
  });
  const releaseUpdates = useMemo(
    () => createReleaseUpdates((hash, options) => latestRefresh.current(hash, options), setTransactionFeedback, setReleaseState),
    [setTransactionFeedback]
  );
  const releaseScope = releaseScopeFor(deps);
  const isClaimingRoyalties = claimingScopes.has(releaseScope);
  const profileFeedback = useRef<TransactionFeedback | null>(null);
  const profileBusy = useRef(false);
  useLayoutEffect(() => {
    profileBusy.current = false;
    setIsRegisteringArtist(false);
    return () => {
      const outgoingProfile = profileFeedback.current;
      const outgoingClaim = claimFeedback.current;
      profileFeedback.current = null;
      claimFeedback.current = null;
      // Clear only this artist's dialog, never another operation that took over.
      if (outgoingProfile || outgoingClaim) setTransactionFeedback(previous => (previous === outgoingProfile || previous === outgoingClaim ? null : previous));
    };
  }, [releaseScope, setTransactionFeedback]);
  const artistIdentity = useArtistIdentity(releaseScope);
  const { address: artistRuntimeAddress, setAddress: setArtistRuntimeAddress } = artistIdentity;
  useLayoutEffect(() => {
    setArtistRegistrationStatus('Checking artist registration');
    setIsRefreshingArtistRuntime(false);
  }, [releaseScope]);
  useLayoutEffect(() => () => releaseUpdates.reset(), [releaseUpdates, releaseScope]);
  const { rightsStatus, setRightsStatus, isRegistering, begin: beginPublication } = usePublicationSession(releaseScope);
  const preparation = useDraftPreparation(releaseScope, deps.draftBlocked, draftAudio?.file, coverFile, setTransactionFeedback, setRightsStatus);
  const publication = usePublicationConfirmation({
    scope: releaseScope,
    refresh: refreshCatalogFromRegistry,
    setFeedback: setTransactionFeedback,
    setStatus: setRightsStatus,
    activeFeedback: transactionFeedback,
    onPublished: deps.onReleasePublished
  });

  // Earnings combine public EVM events with verified native receipts. This reader
  // cannot sign, grant access, or replace the configured contract writer.
  const [nativeHistoryApiUrl] = useState(nativeRoyaltyApiUrl);
  const royaltyHistoryReader = useMemo(
    () =>
      createViemRuntimeReader({
        ethRpcUrl,
        nativeHistoryApiUrl
      }),
    [ethRpcUrl, nativeHistoryApiUrl]
  );
  const royaltyScope = JSON.stringify([
    releaseScope,
    artistRuntimeAddress,
    listKnownRoyaltyRuntimeCandidates(artistTracks, activeEvmAddress, artistRuntimeAddress).map(candidate => candidate.runtimeAddress.toLowerCase())
  ]);
  const latestRegisterRights = useRef(registerRights);
  useLayoutEffect(() => {
    latestRegisterRights.current = registerRights;
  });
  const currentRoyaltyScope = useRef(royaltyScope);
  const royaltyAttemptRef = useRef<object | null>(null);
  const royaltyRefreshGateRef = useRef<RefreshGate>({ current: null });
  useLayoutEffect(() => {
    currentRoyaltyScope.current = royaltyScope;
    royaltyAttemptRef.current = null;
    royaltyRefreshGateRef.current.current = null;
    setRoyaltyPayments([]);
    setAllRoyaltyPayments([]);
    setClaimableRoyaltyWei(0n);
    setRoyaltyRuntimeSummaries([]);
    setExpandedRoyaltyPaymentId(null);
    setRoyaltyStatus('No artist profile selected');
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
  const personhoodRehearsal = canRehearsePersonhood(currentChainId, ethRpcUrl);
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
    if (!artistIdentity.isCurrent()) throw new Error('Reconnect your artist account');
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
    if (!connectedWallet) throw new Error('Connect your artist account before uploading track assets.');
    const chainId = currentChainId ?? connectedWallet.chainId ?? (await resolveEvmChain(ethRpcUrl)).id;
    if (!preparation.ready()) return undefined;
    if (connectedWallet.keyRequestSigner) return { chainId, signer: connectedWallet.keyRequestSigner, isCurrent: preparation.ready };
    return { chainId, walletClient: await getActiveWalletClient(), isCurrent: preparation.ready };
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
    if (!artistIdentity.isCurrent()) return null;
    if (isArtistPublishE2e) {
      if (showBusy) {
        setIsRefreshingArtistRuntime(true);
      }
      setArtistRegistrationStatus('Checking your artist space');
      await new Promise(resolve => window.setTimeout(resolve, 10));
      if (!artistIdentity.isCurrent()) return null;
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
      if (!artistIdentity.isCurrent()) return null;
      if (!directoryExists) {
        setArtistRuntimeAddress(null);
        setArtistRegistrationStatus('Artist registration is unavailable');
        return null;
      }

      const runtimeAddress = await runtimeReader.resolveArtistRuntime(directoryAddress!, activeEvmAddress);
      if (!artistIdentity.isCurrent()) return null;

      if (!runtimeAddress) {
        setArtistRuntimeAddress(null);
        setArtistRegistrationStatus(artistPublicationQuarantined ? artistPublicationSafety.reason : 'Artist space not created yet');
        return null;
      }

      setArtistRuntimeAddress(runtimeAddress);
      setArtistRegistrationStatus('Artist space ready');
      return runtimeAddress;
    } catch (runtimeError) {
      if (!artistIdentity.isCurrent()) return null;
      const message = runtimeError instanceof Error ? runtimeError.message : 'Unable to check your artist space';
      setArtistRuntimeAddress(null);
      setArtistRegistrationStatus(message);
      return null;
    } finally {
      if (showBusy && artistIdentity.isCurrent()) {
        setIsRefreshingArtistRuntime(false);
      }
    }
  }

  async function registerArtist() {
    if (!artistIdentity.isCurrent() || profileBusy.current) return;
    function showSetup(feedback: TransactionFeedback) {
      if (!artistIdentity.isCurrent()) return;
      profileFeedback.current = feedback;
      setTransactionFeedback(feedback);
    }
    function markRegistering(busy: boolean) {
      if (!artistIdentity.isCurrent()) return;
      profileBusy.current = busy;
      setIsRegisteringArtist(busy);
    }
    if (artistPublicationQuarantined) {
      setArtistRegistrationStatus(artistPublicationSafety.reason);
      showSetup({ tone: 'error', title: 'Artist publishing paused', message: artistPublicationSafety.reason });
      return;
    }

    if (!connectedWallet || connectedWallet.evmAddress.toLowerCase() !== activeEvmAddress.toLowerCase()) {
      showSetup({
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
        showSetup({
          tone: 'error',
          title: 'Network mismatch',
          message: networkError
        });
        return;
      }

      markRegistering(true);
      try {
        setArtistRegistrationStatus('Creating your artist space');
        await new Promise(resolve => window.setTimeout(resolve, 20));
        if (!artistIdentity.isCurrent()) return;
        markArtistPublishRuntimeCreated();
        setArtistRuntimeAddress(E2E_ARTIST_RUNTIME);
        setArtistRegistrationStatus('Artist space ready');
        setRightsStatus('Artist space ready. Add music to publish your first track.');
        showSetup({
          tone: 'success',
          title: 'Artist registered',
          message: 'Your artist space is ready. You can now prepare and publish music.',
          technicalFacts: artistSpaceTechnicalFacts(E2E_ARTIST_RUNTIME),
          txHash: E2E_ARTIST_PROFILE_TX_HASH
        });
      } finally {
        markRegistering(false);
      }
      return;
    }

    if (!artistRegistrationAvailable) {
      showSetup({
        tone: 'error',
        title: 'Artist registration unavailable',
        message: 'The publishing service is not configured yet. Technical details are available to the operator.'
      });
      return;
    }

    markRegistering(true);
    let pendingRuntime: `0x${string}` | null = null;

    try {
      const existingRuntime = await refreshArtistRuntime();
      if (!artistIdentity.isCurrent()) return;
      if (existingRuntime) {
        showSetup({
          tone: 'success',
          title: 'Artist already registered',
          message: 'This account already has an artist space and can publish music.'
        });
        return;
      }

      const factoryExists = await runtimeReader.ensureContract(factoryAddress!);
      if (!artistIdentity.isCurrent()) return;
      if (!factoryExists) {
        showSetup({
          tone: 'error',
          title: 'Publishing service unavailable',
          message: 'Dotify cannot reach the artist publishing service. Try again later or check Advanced for technical details.'
        });
        return;
      }

      const runtimeWriter = getRuntimeWriter();

      pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);
      if (!artistIdentity.isCurrent()) return;

      let txHash: `0x${string}` | undefined;
      const confirmedBootstrapTxHashes: Partial<Record<number, `0x${string}`>> = {};

      if (!pendingRuntime) {
        setArtistRegistrationStatus(runtimeBootstrapSteps[0].label);
        showSetup({
          tone: 'pending',
          title: 'Review artist registration',
          message: studioText(
            'Your artist space is created through {count} clear approvals. Each one adds a precise commitment you can review before continuing.',
            { count: runtimeBootstrapSteps.length }
          ),
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(0, 'active')
        });

        txHash = await runtimeWriter.createRuntime(factoryAddress!);
        if (!artistIdentity.isCurrent()) return;

        showSetup({
          tone: 'pending',
          title: 'Registering artist',
          message: 'Your artist space is being created. The next approval will appear after confirmation.',
          txHash,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(0, 'submitted', confirmedBootstrapTxHashes)
        });

        await runtimeWriter.waitForTransaction(txHash);
        if (!artistIdentity.isCurrent()) return;
        confirmedBootstrapTxHashes[0] = txHash;
      } else {
        const pendingStage = await runtimeReader.pendingRuntimeStageOf(factoryAddress!, activeEvmAddress);
        if (!artistIdentity.isCurrent()) return;
        const pendingStepIndex = Math.max(1, Math.min(runtimeBootstrapSteps.length - 1, pendingStage));
        showSetup({
          tone: 'pending',
          title: 'Resuming artist registration',
          message: studioText('Continuing setup for {address}. The next commitment is shown below.', { address: shorten(pendingRuntime, 10) }),
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(pendingStepIndex, 'active')
        });
      }

      pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);
      if (!artistIdentity.isCurrent()) return;

      while (pendingRuntime) {
        const currentStage = await runtimeReader.pendingRuntimeStageOf(factoryAddress!, activeEvmAddress);
        if (!artistIdentity.isCurrent()) return;
        const stepIndex = Math.max(1, Math.min(runtimeBootstrapSteps.length - 1, currentStage));
        const step = runtimeBootstrapSteps[stepIndex];

        setArtistRegistrationStatus(step.label);
        showSetup({
          tone: 'pending',
          title: 'Review artist registration',
          message: studioText('Approval {index}/{total}: {detail}', {
            index: stepIndex + 1,
            total: runtimeBootstrapSteps.length,
            detail: studioLabel(step.detail)
          }),
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(stepIndex, 'active', confirmedBootstrapTxHashes)
        });

        txHash = await runtimeWriter.installRuntimeStep(factoryAddress!);
        if (!artistIdentity.isCurrent()) return;

        showSetup({
          tone: 'pending',
          title: 'Registering artist',
          message: studioText('{label} is being confirmed. The next approval will appear when this is done.', { label: studioLabel(step.label) }),
          txHash,
          technicalFacts: artistSpaceTechnicalFacts(pendingRuntime),
          steps: artistRuntimeBootstrapRoadmap(stepIndex, 'submitted', confirmedBootstrapTxHashes)
        });

        await runtimeWriter.waitForTransaction(txHash);
        if (!artistIdentity.isCurrent()) return;
        confirmedBootstrapTxHashes[stepIndex] = txHash;

        pendingRuntime = await runtimeReader.pendingRuntimeOf(factoryAddress!, activeEvmAddress);
        if (!artistIdentity.isCurrent()) return;
      }

      const runtimeAddress = await refreshArtistRuntime();
      if (!artistIdentity.isCurrent()) return;

      if (!runtimeAddress) {
        throw new Error('Your artist space was not available after confirmation');
      }

      setRightsStatus('Artist space ready. Add music to publish your first track.');
      showSetup({
        tone: 'success',
        title: 'Artist registered',
        message: 'Your artist space is ready. You can now prepare and publish music.',
        txHash,
        technicalFacts: artistSpaceTechnicalFacts(runtimeAddress),
        steps: artistRuntimeBootstrapRoadmap(runtimeBootstrapSteps.length - 1, 'complete', confirmedBootstrapTxHashes)
      });
    } catch (registrationError) {
      if (!artistIdentity.isCurrent()) return;
      if (registrationError instanceof ArtistRuntimeStorageFundsError) {
        const fundingAddress =
          connectedWallet.method === 'product-host' && connectedWallet.evmAddress.toLowerCase() === activeEvmAddress.toLowerCase()
            ? connectedWallet.substrateAddress
            : undefined;
        const cause = registrationError.cause;
        setArtistRegistrationStatus('Add test PAS to continue artist setup.');
        showSetup({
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
      showSetup({
        tone: 'error',
        title: 'Artist registration failed',
        message,
        technicalFacts: [
          ...(artistSpaceTechnicalFacts(pendingRuntime) ?? []),
          ...(registrationError instanceof Error ? [{ label: 'Details', value: registrationError.message }] : [])
        ]
      });
    } finally {
      markRegistering(false);
    }
  }

  function getKnownRoyaltyRuntimeCandidates() {
    return listKnownRoyaltyRuntimeCandidates(artistTracks, activeEvmAddress, artistRuntimeAddress);
  }

  async function readRoyaltyRuntimeSummaries(): Promise<RoyaltyRuntimeSummary[]> {
    const candidates = getKnownRoyaltyRuntimeCandidates();
    return readRoyaltyRuntimeBalances(candidates, runtimeAddress => runtimeReader.getRoyaltyClaimable(runtimeAddress, activeEvmAddress));
  }

  async function refreshArtistRoyalties(showBusy = false, rerunAfterActive = false, purpose: 'earnings' | 'receipts' = 'earnings') {
    const earnings = purpose === 'earnings';
    if (!connectedWallet || !artistIdentity.isCurrent()) return;
    await runSerializedRefresh(
      royaltyRefreshGateRef.current,
      async () => {
        if (!artistIdentity.isCurrent() || currentRoyaltyScope.current !== royaltyScope) return;
        const attempt = {};
        royaltyAttemptRef.current = attempt;
        const isCurrent = () => artistIdentity.isCurrent() && royaltyAttemptRef.current === attempt;
        setIsRefreshingRoyalties(true);
        if (!royaltyUpdatedAt) setRoyaltyHistoryState('loading');
        if (earnings && (showBusy || !royaltyUpdatedAt)) setRoyaltyStatus('Checking track earnings...');

        try {
          const candidates = getKnownRoyaltyRuntimeCandidates();
          if (candidates.length === 0) {
            if (!earnings) return;
            setRoyaltyPayments([]);
            setAllRoyaltyPayments([]);
            setClaimableRoyaltyWei(0n);
            setRoyaltyRuntimeSummaries([]);
            setRoyaltyHistoryState('ready');
            setRoyaltyUpdatedAt(Date.now());
            setRoyaltyStatus('No track earnings recorded for this account.');
            return;
          }

          const historyChainId = await getPublicClient(ethRpcUrl).getChainId();
          if (!isCurrent()) return;
          if (!currentChainId || historyChainId !== currentChainId) throw new Error('The earnings source could not be matched to your network.');

          const trackByRuntimeHash = new Map(
            artistTracks.flatMap(track => {
              const runtimeAddress = runtimeAddressFromTrackId(track);
              return runtimeAddress ? [[`${runtimeAddress.toLowerCase()}:${track.hash.toLowerCase()}`, track] as const] : [];
            })
          );
          const [summaries, runtimeResults] = await Promise.all([
            // The wallet needs public settled logs only. Keep account-specific
            // balance reads in the Studio and leave its last balances intact.
            earnings ? readRoyaltyRuntimeBalances(candidates, address => royaltyHistoryReader.getRoyaltyClaimable(address, activeEvmAddress)) : null,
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
          if (!summaries) return;
          const claimableWei = summaries.reduce((total, summary) => total + (summary.claimableWei ?? 0n), 0n);
          setClaimableRoyaltyWei(claimableWei);
          setRoyaltyRuntimeSummaries(summaries);
          const unavailableBalanceCount = summaries.filter(summary => summary.claimableWei === null).length;
          if (unavailableBalanceCount > 0) {
            const extra = failedHistoryRuntimeCount > 0 ? studioText('; detailed payment history is also incomplete') : '';
            setRoyaltyStatus(
              unavailableBalanceCount === 1
                ? studioText('1 royalty balance is unavailable. Refresh to check again{extra}.', { extra })
                : studioText('{count} royalty balances are unavailable. Refresh to check again{extra}.', { count: unavailableBalanceCount, extra })
            );
          } else if (failedHistoryRuntimeCount > 0) {
            setRoyaltyStatus(
              royaltyUpdatedAt ? 'Earnings could not be refreshed. Showing the last complete reading.' : 'Payment history is unavailable. Refresh to try again.'
            );
          } else {
            setRoyaltyStatus(
              payments.length > 0 || claimableWei > 0n ? 'Track payments checked against on-chain records.' : 'No access payments recorded yet.'
            );
          }
        } catch (royaltyError) {
          if (!isCurrent()) return;
          const message = royaltyError instanceof Error ? royaltyError.message : 'Unable to load royalty payments';
          setRoyaltyHistoryState(royaltyUpdatedAt ? 'stale' : 'unavailable');
          if (earnings) setRoyaltyStatus(studioText('Earnings could not be refreshed. {reason}', { reason: studioLabel(message) }));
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
    const accessMode = draftAccessMode;
    const issue = listeningOfferIssue(accessMode, personhoodRehearsal);
    if (issue || !accessMode) throw new Error(issue?.message ?? 'Choose who can listen before publishing.');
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

  function checkedOffer(mode: AccessMode | null) {
    const issue = listeningOfferIssue(mode, personhoodRehearsal);
    if (!issue) return mode;
    setTransactionFeedback({ tone: 'error', ...issue });
    return null;
  }

  async function registerRights() {
    if (!artistIdentity.isCurrent() || publication.isOutstanding() || !preparation.ready()) return;
    publication.clearFeedback();
    const accessMode = checkedOffer(draftAccessMode);
    if (!accessMode) return;
    if (artistPublicationQuarantined) {
      setRightsStatus('Artist publishing temporarily paused');
      setTransactionFeedback({ operationKind: 'publication', tone: 'error', title: 'Artist publishing paused', message: artistPublicationSafety.reason });
      return;
    }

    if (!connectedWallet) {
      setRightsStatus('Connect your account before publishing');
      setTransactionFeedback({
        operationKind: 'publication',
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before publishing a track.'
      });
      return;
    }

    if (
      !draftAudio?.file ||
      !draftAudio.hash ||
      draftAudio.scope !== releaseScope ||
      connectedWallet.evmAddress.toLowerCase() !== activeEvmAddress.toLowerCase()
    ) {
      setRightsStatus('Select an audio file');
      return;
    }

    const { file, hash: fileHash } = draftAudio;

    // Validate before runtime reads, signatures, encoding or storage. Keep any
    // prepared upload refs intact so correcting text never discards the music.
    const details = normalizeReleaseDetails({ title, artistName, description });
    const detailsError = releaseDetailsPreflightError(details);
    if (detailsError) {
      setRightsStatus(detailsError);
      setTransactionFeedback({
        operationKind: 'publication',
        tone: 'error',
        title: 'Complete your track details',
        message: studioText('{reason} Open Details to make the change. Your music and cover stay saved.', { reason: studioLabel(detailsError) })
      });
      return;
    }

    const checkPayments = (runtime: string | null, show: (feedback: TransactionFeedback) => void) => {
      const issue = releaseRoyaltySplitPreflightError(accessMode, royaltyBps, additionalRoyaltySplits, runtime, activeEvmAddress);
      if (!issue) return true;
      setRightsStatus(issue);
      show({
        operationKind: 'publication',
        tone: 'error',
        title: 'Payment split incomplete',
        message: issue,
        technicalFacts: releasePublicationTechnicalFacts(runtime),
        steps: buildReleasePublicationRoadmap('assets')
      });
      return false;
    };
    if (!checkPayments(null, setTransactionFeedback)) return;

    const finishPublication = beginPublication();
    if (!finishPublication) return;
    const timing = startPublicationTiming(isArtistPublishE2e);
    let preparingAssets = true;
    let audioSent = false;
    const operationId = `publication:${++publicationSequence}`;
    const preflightSignal = preparation.start(operationId);
    const setPublicationFeedback = (feedback: TransactionFeedback, start = false) => {
      if (!artistIdentity.isCurrent()) return;
      const action = feedback.recoveryAction;
      const recoveryAction = action && {
        ...action,
        run: () => {
          if (artistIdentity.isCurrent() && preparation.ready()) action.run();
        }
      };
      const notice = { ...feedback, recoveryAction, operationId, operationKind: 'publication' as const };
      if (feedback.tone !== 'pending' || recoveryAction || feedback.removingPreparation || feedback.checkingPreparation) {
        publication.present(notice, preparation.ready);
        return;
      }
      setTransactionFeedback(previous => {
        // Reducing this modal lets the artist use other tasks. Background
        // progress must not replace another task's approval/status dialog.
        if (!start && previous && previous.operationId !== operationId) return previous;
        return notice;
      });
    };
    let publicationStage: ReleasePublicationStage = 'assets';
    setPublicationFeedback(
      {
        tone: 'pending',
        title: 'Preparing your track',
        message: 'Dotify is checking your music and the choices you reviewed. Nothing is published yet.',
        technicalFacts: releasePublicationTechnicalFacts(),
        steps: buildReleasePublicationRoadmap(publicationStage)
      },
      true
    );

    let runtimeAddress = artistRuntimeAddress;
    let requestedApproval = false;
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
        if (!preparation.ready()) return;
        if (!resolvedRuntime) {
          setPublicationFeedback({
            tone: 'error',
            title: 'Artist space required',
            message: 'Create your artist space first, then return to publish this track.',
            technicalFacts: releasePublicationTechnicalFacts(null)
          });
          setRightsStatus('Create your artist space before publishing');
          return;
        }
        runtimeAddress = resolvedRuntime;
      }

      // Resolve the payment recipients before any upload, including a
      // second check against the artist space just read for this account.
      if (runtimeAddress && !checkPayments(runtimeAddress, setPublicationFeedback)) return;
      const {
        recipients: royaltyRecipients,
        shares: royaltyShares,
        totalBps: totalRoyaltyBps
      } = resolveReleaseRoyaltySplits(activeEvmAddress, accessMode, royaltyBps, additionalRoyaltySplits);

      if (!isArtistPublishE2e && runtimeAddress) {
        assertClassicPrice(
          encodeAccessMode(accessMode),
          dotToPlanck(priceDotForAccessMode(accessMode, priceDot)),
          await runtimeReader.getNativeTokenDecimals(runtimeAddress)
        );
      }
      publicationStage = 'assets';
      if (!preparation.ready()) return;
      const showAssetProgress = (title: string, message: string) => {
        if (!preparingAssets || !preparation.ready()) return;
        setRightsStatus(message);
        setPublicationFeedback({
          tone: 'pending',
          title,
          message,
          technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
          steps: buildReleasePublicationRoadmap('assets')
        });
      };
      showAssetProgress('Preparing your music', 'Dotify is preparing and protecting the audio for this track.');
      // Raw audio bytes feed the protected (server-encrypted) upload. Access
      // model v2: everything is encrypted at rest, no preview asset exists - the
      // access mode alone decides who gets the key.
      const rawAudioBytes = new Uint8Array(await file.arrayBuffer());
      if (!preparation.ready()) return;
      const uploadIdentity = await getUploadIdentity();
      if (!preparation.ready()) return;
      const serial = Boolean(uploadIdentity);
      timing.mark('prepared');
      let audioResolved = false;
      const uploadAudioForCurrentRuntime = () =>
        preparation.ready()
          ? uploadProtectedAudio({ bytes: rawAudioBytes, name: title || 'audio', mime: file.type }, fileHash, {
              ...uploadIdentity!,
              preparationRuntime: runtimeAddress ?? undefined,
              preflightSignal,
              onAudioTransfer: stage => {
                // A runtime mismatch can require another authorization within this Publish.
                if (stage === 'send') audioSent = true;
                timing.transfer(stage);
              },
              onAudioPreparation: (phase, progress) => {
                if (audioResolved) return;
                const title = phase === 'publishing' || phase === 'ready' ? 'Saving your audio' : 'Preparing your music';
                const label = audioPreparationLabel(phase, progress);
                const confirmed = label.match(/^(\d+)% of audio blocks confirmed$/);
                showAssetProgress(title, confirmed ? studioText('{percent}% of audio blocks confirmed', { percent: confirmed[1] }) : label);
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
            canRetry: true,
            onBeforeRetry: () =>
              showAssetProgress(
                'Refreshing protected audio',
                'The prepared audio belongs to another artist space. Dotify is preparing it again for this track.'
              ),
            mismatchMessage: preparedAudioRuntimeMismatchMessage
          });
          // A delayed audio update must leave the cover status in place.
          audioResolved = true;
          timing.mark('audio');
          if (serial && coverFile && protectedAudioUploadToRef(audio)) {
            showAssetProgress('Saving your cover', 'Your audio is saved. Dotify is uploading the cover for this track.');
          }
          return audio;
        },
        cover: () => {
          if (!preparation.ready()) return Promise.resolve('');
          return resolvePreparedUpload(coverUploadRef, () => {
            if (!coverFile || !preparation.ready()) return Promise.resolve('');
            timing.postingCover();
            return uploadFileToPinata(coverFile, coverFile.name, { app: 'dotify', type: 'cover' }, { ...uploadIdentity!, contentHash: fileHash });
          });
        }
      });

      preparingAssets = false;
      if (!preparation.ready()) return;
      const resolvedAudioRef = resolvedAudioUpload ? protectedAudioUploadToRef(resolvedAudioUpload) : '';
      if (!resolvedAudioRef.trim()) {
        throw new Error('Audio upload did not complete. Select the audio file again and retry.');
      }
      const resolvedAudioCID = resolvedAudioUpload ? protectedAudioUploadToCID(resolvedAudioUpload) : '';
      timing.assets(resolvedAudioRef, Boolean(resolvedCoverCID), serial);

      if (resolvedAudioCID) setAudioCID(resolvedAudioCID);
      if (resolvedCoverCID) setCoverCID(resolvedCoverCID);

      const manifest = createRightsManifest(fileHash, royaltyRecipients, royaltyShares, resolvedAudioCID, resolvedCoverCID, resolvedAudioRef);

      setRightsStatus('Saving track details…');
      publicationStage = 'manifest';
      setPublicationFeedback({
        tone: 'pending',
        title: 'Saving track details',
        message: 'Dotify is saving the listening and support choices attached to this track.',
        technicalFacts: releasePublicationTechnicalFacts(runtimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage)
      });
      const metadataCID = await uploadJsonToPinata(manifest, `${manifest.track.title}.json`, { app: 'dotify', type: 'track-metadata' }, uploadIdentity);
      if (!preparation.ready()) return;
      const ipfsMetadataRef = `ipfs://${metadataCID}`;
      const ipfsCoverRef = resolvedCoverCID ? `ipfs://${resolvedCoverCID}` : `dotify:cover:${fileHash}`;
      timing.mark('details');

      // The exact values sent to the writer stay with the approval. Never
      // reconstruct an approved registration from a later draft or catalog row.
      const registrationFor = (audioRef: string, imageRef = ipfsCoverRef): RuntimeTrackRegistration => ({
        contentHash: fileHash,
        ...details,
        imageRef,
        audioRef,
        metadataRef: ipfsMetadataRef,
        artistContractRef: `dotify:self-certified:${fileHash}`,
        accessMode: encodeAccessMode(accessMode),
        pricePlanck: dotToPlanck(priceDotForAccessMode(accessMode, priceDot)),
        requiredPersonhood: encodeRequiredPersonhood(accessMode, personhoodLevel),
        royaltyRecipients,
        royaltyShares
      });

      const observe = (
        registration: RuntimeTrackRegistration,
        runtime: `0x${string}`,
        proofKind: TransactionFeedback['proofKind'],
        recovery?: PublicationRecovery
      ) => {
        publication.confirm({
          timing,
          account: activeEvmAddress,
          runtime,
          registration,
          recovery,
          feedback: {
            operationId,
            operationKind: 'publication',
            tone: 'pending',
            title: recovery ? 'Waiting for confirmation' : 'Adding your track to the catalog',
            message: '',
            txHash: submittedRegistrationTxHash,
            proofKind,
            technicalFacts: releasePublicationTechnicalFacts(runtime)
          }
        });
      };

      if (isArtistPublishE2e) {
        if (!runtimeAddress) {
          throw new Error('Artist space missing');
        }
        const targetRuntimeAddress = runtimeAddress;
        const registration = registrationFor(resolvedAudioRef, resolvedCoverCID ? E2E_ARTIST_COVER_DATA_URL : ipfsCoverRef);
        const e2eScenario = getArtistPublishE2eScenario();
        if (e2eScenario === 'transaction-failure') {
          recordArtistPublishTransactionFailure();
          throw new Error('E2E registration transaction rejected.');
        }
        publicationStage = 'registry';
        timing.mark('approval');
        submittedRegistrationTxHash = E2E_ARTIST_RELEASE_TX_HASH;
        timing.mark('submitted');
        if (e2eScenario === 'transaction-timeout') {
          recordArtistPublishTrackRegistration();
          recordArtistPublishTransactionFailure();
          observe(registration, targetRuntimeAddress, 'evm-transaction', {});
          return;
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
          imageRef: ipfsCoverRef,
          metadataCID
        });
        track.active = true;
        track.royaltySplits = royaltyRecipients.map((recipient, i) => ({
          recipient,
          bps: royaltyShares[i],
          label: i ? `Split ${i + 1}` : 'Primary recipient'
        }));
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
              imageRef: ipfsCoverRef,
              metadataCID
            })
          );
        } else {
          publishArtistPublishE2eTrack(track);
        }
        registrationTransactionConfirmed = true;
        timing.mark('confirmed');
        observe(registration, targetRuntimeAddress, 'evm-transaction');
        return;
      }

      if (!factoryAddress || !directoryAddress) {
        setRightsStatus('Rights staged');
        setPublicationFeedback({
          tone: 'success',
          title: 'Track ready',
          message: 'The track draft is ready, but the publishing service must be configured before it can become visible.',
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
      if (!preparation.ready()) return;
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
          message: 'Create your artist space before publishing a track.',
          technicalFacts: releasePublicationTechnicalFacts(null),
          steps: buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }

      const targetRuntimeAddress = runtimeAddress;
      const runtimeWriter = getRuntimeWriter();
      const ipfsAudioRef = resolvedAudioRef || localAudioRef(fileHash);

      setRightsStatus('Waiting for publication approval');
      publicationStage = 'registry';
      setPublicationFeedback({
        tone: 'pending',
        title: 'Approve publication',
        message: 'Review the publication in your account. Dotify will confirm it once the track appears in the catalog.',
        technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
        steps: buildReleasePublicationRoadmap(publicationStage)
      });

      const registration = registrationFor(ipfsAudioRef);
      preparation.finish(operationId);
      requestedApproval = true;
      timing.mark('approval');
      const proofKind = runtimeWriter.contributionConfirmationMode === 'finalized-event' ? 'substrate-extrinsic' : 'evm-transaction';
      let submissionObserved = false;
      const showSubmitted = (txHash?: `0x${string}`) => {
        submissionObserved = true;
        timing.mark('submitted');
        if (!artistIdentity.isCurrent()) return;
        setRightsStatus('Waiting for confirmation');
        setPublicationFeedback({
          tone: 'pending',
          title: 'Waiting for confirmation',
          message:
            proofKind === 'substrate-extrinsic'
              ? 'Sending your approval. Dotify is waiting for confirmation.'
              : 'Your approval was submitted. Dotify is waiting for confirmation.',
          txHash,
          proofKind,
          technicalFacts: releasePublicationTechnicalFacts(targetRuntimeAddress),
          steps: buildReleasePublicationRoadmap(publicationStage, txHash, { broadcastObserved: true })
        });
      };
      let sending = false;
      try {
        const beforeSending = () => {
          if (!artistIdentity.isCurrent()) throw new Error('Artist account changed');
          sending = true;
        };
        const txHash =
          proofKind === 'substrate-extrinsic'
            ? await runtimeWriter.registerTrack(targetRuntimeAddress, registration, beforeSending, () => showSubmitted())
            : await runtimeWriter.registerTrack(targetRuntimeAddress, registration, beforeSending);
        submittedRegistrationTxHash = txHash;
        // The Product writer already waited for finality. Without an observed
        // broadcast the sample stays incomplete, even on a successful receipt.
        if (proofKind === 'evm-transaction') showSubmitted(txHash);
        await runtimeWriter.waitForTransaction(txHash, 'publication');
      } catch (error) {
        const hash = submittedRegistrationTxHash;
        if (error instanceof RuntimeTransactionReverted) {
          setRightsStatus(publicationReverted);
          // A receipt can arrive after an account switch. Keep only the
          // submitted operation's result, without the previous draft's actions.
          publication.present({
            operationId,
            operationKind: 'publication',
            tone: 'error',
            title: 'Publication needs attention',
            message: publicationReverted,
            proofKind,
            txHash: hash,
            ...(!artistIdentity.isCurrent() && { resumeMinimized: true as const })
          });
          return;
        }
        if (!submissionUncertain(error, sending, submissionObserved || Boolean(hash))) {
          if (!publicationDeclined(error)) throw error;
          setRightsStatus('Publication declined');
          publication.present({
            operationId,
            operationKind: 'publication',
            tone: 'error',
            title: 'Publication declined',
            message: 'Close to review your draft.',
            ...(!artistIdentity.isCurrent() && { resumeMinimized: true as const })
          });
          return;
        }
        // Keep only a public read for this exact Web reference. A lost
        // Product reply has no Web receipt and can only check the catalog.
        observe(
          registration,
          targetRuntimeAddress,
          proofKind,
          hash && proofKind === 'evm-transaction' ? { receipt: () => readPublicationReceipt(ethRpcUrl, hash) } : {}
        );
        return;
      }
      timing.mark('confirmed');
      registrationTransactionConfirmed = true;
      observe(registration, targetRuntimeAddress, proofKind);
    } catch (registrationError) {
      preparingAssets = false;
      if (!requestedApproval && (preflightSignal.aborted || !preparation.ready())) return;
      if (!requestedApproval && publicationDeclined(registrationError)) {
        setRightsStatus('Sign-in declined');
        setPublicationFeedback({ tone: 'error', title: 'Sign-in declined', message: 'Close to review your draft.' });
        return;
      }
      if (!requestedApproval && registrationError instanceof UploadUnconfirmed) {
        setRightsStatus(registrationError.message);
        setPublicationFeedback({
          tone: 'error',
          title: 'Upload unconfirmed',
          message: registrationError.message,
          recoveryAction: { label: 'Resume preparation', run: () => void latestRegisterRights.current() }
        });
        return;
      }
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
        const preflightUnavailable = registrationError.capacity.kind === 'preflight-unavailable';
        setPublicationFeedback({
          tone: 'error',
          ...publicationCapacityFeedback(registrationError, { runtimeAddress, contentHash: fileHash, audioSent }),
          recoveryAction: {
            label: preflightUnavailable ? 'Retry with this draft' : 'Check capacity and retry',
            run: () => {
              void latestRegisterRights.current();
            }
          },
          steps: preflightUnavailable ? undefined : buildReleasePublicationRoadmap(publicationStage)
        });
        return;
      }
      if (registrationError instanceof AudioPreparationPending && !submittedRegistrationTxHash) {
        reviewPreparation(registrationError, {
          runtimeAddress: runtimeAddress ?? null,
          contentHash: fileHash,
          begin: () => {
            const finish = beginPublication();
            if (!finish) return null;
            preparation.start(operationId);
            return () => {
              preparation.finish(operationId);
              finish();
            };
          },
          current: () => artistIdentity.isCurrent() && preparation.ready(),
          onReady: audio => {
            audioUploadRef.current = Promise.resolve(audio);
          },
          present: notice => {
            setRightsStatus(notice.checkingPreparation || notice.tone === 'success' ? notice.title : notice.message);
            setPublicationFeedback(notice);
          }
        });
        return;
      }
      // The upload is stopped before approval. Keep the decision visible on
      // small screens without suggesting a transaction is still in progress.
      let deletionStarted = false;
      const preparationStopped = registrationError instanceof AudioPreparationError && !registrationError.canRetry && !submittedRegistrationTxHash;
      setPublicationFeedback({
        tone: 'error',
        title: 'Publication needs attention',
        ...(registrationError instanceof PreparedReleaseRecoveryError && !submittedRegistrationTxHash && deps.onReviewPreparedRelease
          ? { recoveryAction: { label: 'Review prepared track', run: () => deps.onReviewPreparedRelease?.(registrationError.preparedRelease) } }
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
                    label: 'Review deletion',
                    confirmPreparationRemoval: { title: details.title },
                    run: () => {
                      if (deletionStarted) return;
                      const finishDeletion = beginPublication();
                      if (!finishDeletion) return;
                      deletionStarted = true;
                      preparation.start(operationId, 'remove');
                      setRightsStatus('Deleting preparation');
                      setPublicationFeedback({
                        tone: 'pending',
                        removingPreparation: true,
                        title: 'Deleting preparation',
                        message: 'Your track draft stays in Studio.'
                      });
                      void registrationError.discard!()
                        .then(() => {
                          if (!artistIdentity.isCurrent() || !preparation.ready()) return;
                          audioUploadRef.current = null;
                          setRightsStatus('Ready to prepare your music again');
                          setPublicationFeedback({
                            tone: 'success',
                            title: 'Ready to try again',
                            message: 'Your track draft is unchanged. Publish again to prepare your music.'
                          });
                        })
                        .catch((error: unknown) => {
                          if (!artistIdentity.isCurrent() || !preparation.ready()) return;
                          const code = (error as { code?: string } | null)?.code;
                          const saved = code === 'STREAMING_RECOVERY_REQUIRED';
                          const message = saved
                            ? 'Your prepared music is saved. A storage operation still needs checking. Please contact the Dotify operator to recover it.'
                            : code === 'STREAMING_REVIEW_CHANGED'
                              ? 'This preparation changed. Check it again before confirming removal.'
                              : 'Dotify could not confirm the deletion. Check the preparation before trying again.';
                          setRightsStatus(message);
                          setPublicationFeedback({ tone: 'error', title: saved ? 'Preparation is still saved' : 'Check preparation', message });
                        })
                        .finally(() => {
                          preparation.finish(operationId);
                          finishDeletion();
                        });
                    }
                  }
                }
              : {}),
        message: buildReleaseRegistrationFailureMessage({
          error: message,
          submittedTxHash: submittedRegistrationTxHash,
          registrationConfirmed: registrationTransactionConfirmed
        }),
        txHash: submittedRegistrationTxHash,
        technicalFacts: preparationStopped ? undefined : releasePublicationTechnicalFacts(runtimeAddress),
        steps: preparationStopped
          ? undefined
          : buildReleasePublicationRoadmap(registrationTransactionConfirmed ? 'catalog' : publicationStage, submittedRegistrationTxHash)
      });
    } finally {
      preparingAssets = false;
      preparation.finish(operationId);
      finishPublication();
    }
  }

  function policyWriter(track: CatalogTrack) {
    return import.meta.env.DEV && isArtistPublishE2eTrack(track) ? artistPolicyFixture(track).writer : getRuntimeWriter();
  }

  async function updateReleaseAccessMode(track: CatalogTrack, nextAccessMode: AccessMode, nextPriceDot: string, nextPersonhoodLevel: PersonhoodLevel) {
    if (!checkedOffer(nextAccessMode)) return;
    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before updating this track.'
      });
      return;
    }
    if (track.active === false) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Track inactive',
        message: 'Reactivate this track before changing its access policy.'
      });
      return;
    }

    return releaseUpdates.submit(track, { kind: 'access', mode: nextAccessMode, priceDot: nextPriceDot, level: nextPersonhoodLevel }, () =>
      policyWriter(track)
    );
  }

  async function setReleaseActive(track: CatalogTrack, active: boolean) {
    if (!connectedWallet) {
      setTransactionFeedback({
        tone: 'error',
        title: 'Account required',
        message: 'Connect your artist account before updating this track.'
      });
      return;
    }
    return releaseUpdates.submit(track, { kind: 'active', active }, () => policyWriter(track));
  }

  async function claimRoyalties() {
    // A visit ends on disconnect, account or network change. Even switching
    // back to the same address cannot resume a prior approval sequence.
    if (!artistIdentity.isCurrent() || activeClaims.current.has(releaseScope)) return;
    function showClaim(feedback: TransactionFeedback) {
      if (!artistIdentity.isCurrent()) return;
      claimFeedback.current = feedback;
      setTransactionFeedback(feedback);
    }
    if (!connectedWallet || connectedWallet.evmAddress.toLowerCase() !== activeEvmAddress.toLowerCase()) {
      showClaim({
        tone: 'error',
        title: 'Account required',
        message: 'Connect the recipient account before collecting pending support.'
      });
      return;
    }

    // Keep an outstanding submission locked only for its original signer.
    // A second artist may still review their own balance in the meantime.
    activeClaims.current.add(releaseScope);
    setClaimingScopes(new Set(activeClaims.current));
    let lastTxHash: `0x${string}` | undefined;
    try {
      const summaries = await readRoyaltyRuntimeSummaries();
      if (!artistIdentity.isCurrent()) return;
      const claimTargets = summaries.filter(
        (summary): summary is RoyaltyRuntimeSummary & { claimableWei: bigint } => summary.claimableWei !== null && summary.claimableWei > 0n
      );
      const unreadableBalanceCount = summaries.filter(summary => summary.claimableWei === null).length;
      const totalClaimableWei = summaries.reduce((total, summary) => total + (summary.claimableWei ?? 0n), 0n);
      setRoyaltyRuntimeSummaries(summaries);
      setClaimableRoyaltyWei(totalClaimableWei);

      if (summaries.length === 0) {
        showClaim({
          tone: 'error',
          title: 'No support record found',
          message: 'Dotify found no support balance for this account.'
        });
        return;
      }

      if (claimTargets.length === 0) {
        if (unreadableBalanceCount > 0) {
          showClaim({
            tone: 'error',
            title: 'Royalty balance unavailable',
            message: studioText('Dotify could not read {count} known runtime balance{plural}. Nothing was submitted. Refresh the ledger before trying again.', {
              count: unreadableBalanceCount,
              plural: unreadableBalanceCount === 1 ? '' : 's'
            })
          });
          return;
        }
        showClaim({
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

      showClaim({
        tone: 'pending',
        title: 'Claiming royalties',
        message: studioText('Submitting {count} pending support claim{plural}.', { count: claimTargets.length, plural: claimTargets.length === 1 ? '' : 's' })
      });

      for (const target of claimTargets) {
        if (!artistIdentity.isCurrent()) return;
        const txHash = await runtimeWriter.claimRoyalty(target.runtimeAddress, activeEvmAddress);
        lastTxHash = txHash;
        showClaim({
          tone: 'pending',
          title: 'Royalty claim submitted',
          message: studioText('Waiting for {address} before refreshing the settlement ledger.', { address: shorten(target.runtimeAddress, 10) }),
          txHash
        });
        // The write may already have gone through when the wallet changes.
        // Always finish observing it, without exposing its proof or prompting
        // another signature after the original visit ends.
        await runtimeWriter.waitForTransaction(txHash);
        if (!artistIdentity.isCurrent()) return;
        const warning = runtimeWriter.getRoyaltyReceiptWarning?.(txHash);
        if (warning) historyWarnings.push({ hash: txHash, block: warning.block?.number });
        const remainingClaimableWei = await royaltyHistoryReader.getRoyaltyClaimable(target.runtimeAddress, activeEvmAddress).catch(() => null);
        if (!artistIdentity.isCurrent()) return;
        if (remainingClaimableWei === null) {
          unreadableRuntimes.push(target.runtimeAddress);
        } else if (remainingClaimableWei > 0n) {
          unresolvedRuntimes.push(target.runtimeAddress);
        }
      }

      await refreshArtistRoyalties(false, true);
      if (!artistIdentity.isCurrent()) return;

      if (unreadableRuntimes.length > 0) {
        showClaim({
          tone: 'error',
          title: 'Royalty claim readback unavailable',
          message:
            'One or more transactions were included, but Dotify could not confirm every pending balance. Refresh the ledger before treating it as received.',
          txHash: lastTxHash
        });
        return;
      }

      if (unresolvedRuntimes.length > 0) {
        showClaim({
          tone: 'error',
          title: 'Royalty claim still pending',
          message: 'At least one support balance could not be transferred yet. The amount remains available to collect.',
          txHash: lastTxHash
        });
        return;
      }

      if (unreadableBalanceCount > 0) {
        showClaim({
          tone: 'error',
          title: 'Some balances still need checking',
          message: studioText(
            'Available royalties were claimed, but Dotify could not read {count} other runtime balance{plural}. Refresh the ledger before considering the settlement complete.',
            { count: unreadableBalanceCount, plural: unreadableBalanceCount === 1 ? '' : 's' }
          ),
          txHash: lastTxHash
        });
        return;
      }

      showClaim({
        tone: 'success',
        title: historyWarnings.length ? 'Royalties claimed; history needs attention' : 'Royalties claimed',
        message: historyWarnings.length
          ? 'All known pending balances were cleared. Keep these receipts: history could not be saved; sync it without submitting another claim.'
          : 'All known pending royalty balances were cleared.',
        technicalFacts: historyWarnings.map(warning => ({
          label: warning.block === undefined ? 'Finalized receipt' : studioText('Finalized receipt · block {block}', { block: warning.block }),
          value: warning.hash
        })),
        txHash: lastTxHash
      });
    } catch (claimError) {
      const message = claimError instanceof Error ? claimError.message : 'Royalty claim failed';
      showClaim({ tone: 'error', title: lastTxHash ? 'Some royalty claims need checking' : 'Royalty claim failed', message, txHash: lastTxHash });
    } finally {
      activeClaims.current.delete(releaseScope);
      setClaimingScopes(new Set(activeClaims.current));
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
    publicationVisibility: publication.pending
      ? { checking: publication.checking, unconfirmed: publication.unconfirmed, check: publication.checkVisibility, schedule: publication.schedule }
      : null,
    releaseActionId: releaseState.releaseActionId,
    checkReleaseUpdate: (trackId: string) => releaseState.retries.get(trackId.toLowerCase()) ?? null,
    artistRegistrationAvailable,
    artistRegistrationConfigured,
    artistPublicationQuarantined,
    personhoodRehearsal,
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
    refreshReceivedRoyalties: () => refreshArtistRoyalties(false, false, 'receipts'),
    createRightsManifest,
    getActiveWalletClient,
    updateArtistName
  };
}
