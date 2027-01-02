import { demoTracks, pilotAccess, pilotEnabled, usePilot } from '../features/artist-month/pilot';
import { RoomAudioPreparation } from '../features/player/roomAudioPreparation';
import { roomCaptureNeedsCompatibility, streamingMediaSource } from '../features/catalog/streamingMediaSource';
import { StandbyAudio } from '../features/player/standbyAudio';
import { publishStreamingStartupMetric, type StreamingStartupMetric } from '../features/catalog/audioStartupTelemetry';
import { createStreamingPlayback } from '../features/catalog/streamingPlayback';
import { registerAudioGain, forgetAudioGain } from '../features/player/audioNormalization';
import { resolveDonationArtist } from '../features/donations/donationModel';
import type { RoomTrackEmitter } from '../features/rooms/roomRealtimePort';
import { retireHostAudio } from '../features/player/hostAudioOutput';
import { captureAudioContinuation, type AudioContinuation } from '../features/player/audioContinuation';
import { formatEther } from 'viem';
import { createSupportPaymentFlow } from '../features/payments/supportPayment';
import { browserPaymentLock, persistentPaymentJournal } from '../features/payments/paymentJournal';
import type { PaymentAccountState } from '../features/payments/paymentModel';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getGatewayUrl } from '../services/pinata';
import { resolveEvmChain } from '../shared/config/contracts';
import { hexToBytes } from '../shared/utils/crypto';
import { dotToPlanck, normalizeDisplayText, shorten, shortenAddress } from '../shared/utils/format';
import {
  invalidatePreparedTrack,
  isKeyServiceConfigured,
  requestContentKey,
  prepareContentKeys,
  readPreparedContentKey,
  requestFreeContentKey,
  type ContentKeyReleaseIdentity,
  type KeyRequestPurpose
} from '../services/keyService';
import { contentKeyVersionForAudioRef, encryptedRefToCID, isEncryptedAudioRef, isEncryptedAudioV3Ref } from '../shared/utils/protectedAudio';
import { artistReleasesForAccount, isPolicyManagedTrack } from '../features/access/accessPolicy';
import { buildAccessGate, buildClassicAccessVerifiedFeedback, buildClassicSupportFacts } from '../features/access/accessPromise';
import { catalogApiStatus, catalogLoadFailureStatus } from '../features/catalog/catalogStatus';
import { prefetchStreamingAudio } from '../features/catalog/streamingPrefetch';
import { readReleasePolicy, reconcilePolicies, sameReleasePolicy, withReleasePolicy } from '../features/catalog/releasePolicy';
import { runtimeAddressFromTrackId } from '../features/catalog/trackModel';
import {
  DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET,
  DOTIFY_PRODUCT_DEVNET_NATIVE_RUNTIME_ASSET,
  classicTrackPaymentAmountPlanck,
  createRuntimeNativeAccessPaymentIntent,
  nativeRuntimePaymentAssetFromChain
} from '../features/payments/paymentModel';
import { type RuntimeAccessPaymentVerificationResult } from '../features/payments/paymentReadback';
import { decodeAccessMode, decodePersonhood } from '../features/runtime/accessEncoding';
import { PRODUCT_DEVNET_EVM_CHAIN_ID, resolveRuntimeAdapterConfig } from '../features/runtime/runtimeAdapterConfig';
import { createRuntimeReader } from '../features/runtime/runtimeReaderProvider';
import { createRuntimeWriter } from '../features/runtime/runtimeWriterProvider';
import type { RuntimeReadPort, RuntimeTrackSnapshot } from '../features/runtime/runtimePorts';
import { resolveProductHostConfig } from '../features/productHost/productHost';
import {
  isCurrentProductCdmObservation,
  publishProductCdmPaymentSmokeMetric,
  recordPaymentRecovery,
  startProductCdmObservation,
  type ProductCdmPaymentSmokeMetric
} from '../features/productHost/productCdmHostSmokeEvidence';
import { captureProductAccessReadback } from '../features/productHost/productAccessReadback';
import { publishHostAudioStartupMetric, type HostAudioTerminalReason } from '../features/catalog/audioStartupTelemetry';
import {
  PROTECTED_PLAYBACK_RETRY_DELAYS_MS,
  ProtectedPlaybackError,
  classifyProtectedPlaybackFailure,
  isTransientProtectedPlaybackFailure,
  type ProtectedPlaybackFailure,
  type ProtectedPlaybackFailureKind
} from '../features/catalog/protectedPlaybackFailure';
import {
  fetchCatalog,
  isAuthoritativeCatalogResponse,
  isCatalogApiConfigured,
  readBundledCatalog,
  readCachedCatalog,
  type CatalogApiRelease
} from '../services/catalog';
import { createCoverFallbackDataUri } from '../features/catalog/coverArtwork';
import {
  E2E_CLASSIC_AUDIO_URL,
  E2E_CLASSIC_HASH,
  E2E_CLASSIC_TRACK,
  classicPolicyFixture,
  classicSupportE2ePorts,
  classicUnlockE2eHasAccess,
  classicUnlockE2eHasPaid,
  isClassicUnlockE2e,
  requestClassicUnlockE2eKey
} from '../e2e/classicUnlockMock';
import { artistPolicyFixture, getArtistPublishE2eTracks, isArtistPublishE2e, isArtistPublishE2eTrack } from '../e2e/artistPublishMock';
import {
  E2E_ROOM_PROTECTED_AUDIO_URL,
  getRoomJoinE2eTracks,
  isRoomJoinE2e,
  isRoomJoinE2eContext,
  isRoomJoinE2eProtectedHash,
  isRoomJoinE2eTrack,
  recordRoomJoinE2eKeyRequest,
  roomJoinE2eHostHasAccess
} from '../e2e/roomJoinMock';
import type {
  AccessGate,
  AccessMode,
  CatalogTrack,
  PlayerState,
  PublicationTarget,
  RegistryCatalogTrack,
  RoomPlaybackMode,
  TrackInfo,
  TransactionFeedback,
  TransactionFeedbackFact,
  View
} from '../shared/types';
import type { ConnectedWallet } from './useWallet';

const zeroAddress = '0x0000000000000000000000000000000000000000' as const;
const AUDIO_STARTUP_TIMEOUT_MS = 60_000;

export type TrackSelectionResult = {
  playbackMode: RoomPlaybackMode;
  audioSource: string | null;
  preparationFailed?: boolean;
};

type PlaybackOptions = {
  onPreparationFailure?: () => void;
  forRoomCapture?: boolean;
  preserveCurrentPosition?: boolean;
  mediaDeadlineMs?: number;
  currentAudience?: () => boolean;
};

type SupportPlayback = {
  forRoomCapture: boolean;
  current: () => boolean;
};

type ActiveTrackSelection = {
  id: number;
  attemptId: string;
  controller: AbortController;
  source: string;
  startedAt: number;
  pending: boolean;
  requiresAccount: boolean;
  terminalReported: boolean;
  startupDeadline?: ReturnType<typeof setTimeout>;
  mediaDeadlineMs?: number;
};

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function createAbortError(message = 'Audio selection cancelled'): Error {
  if (typeof DOMException !== 'undefined') return new DOMException(message, 'AbortError');
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError();
}

function buildProductCdmPaymentSmokeMetric(input: {
  verification: RuntimeAccessPaymentVerificationResult;
  txHash: `0x${string}`;
  runtimeAddress: `0x${string}`;
  contentHash: `0x${string}`;
  listenerAddress: `0x${string}`;
  amountPlanck: bigint;
}): ProductCdmPaymentSmokeMetric {
  return {
    txHash: input.txHash,
    runtimeAddress: input.runtimeAddress,
    contentHash: input.contentHash,
    listenerAddress: input.listenerAddress,
    amountPlanck: input.amountPlanck.toString(),
    hasPaid: input.verification.readback?.hasPaid ?? null,
    canAccess: input.verification.readback?.canAccess ?? null,
    attempts: input.verification.attempts,
    ok: input.verification.ok,
    error: input.verification.error,
    timestamp: wallTimestamp()
  };
}

function resolveVisualAssetRef(assetRef: string, title: string) {
  if (!assetRef) {
    return createCoverFallbackDataUri(title);
  }
  if (assetRef.startsWith('ipfs://')) {
    return assetRef;
  }
  if (assetRef.startsWith('http://') || assetRef.startsWith('https://') || assetRef.startsWith('data:') || assetRef.startsWith('blob:')) {
    return assetRef;
  }
  return createCoverFallbackDataUri(title, `${title}:${assetRef}`);
}

function resolveAudioAssetRef(assetRef: string) {
  if (!assetRef) return undefined;
  if (isEncryptedAudioRef(assetRef)) {
    return getGatewayUrl(encryptedRefToCID(assetRef));
  }
  if (assetRef.startsWith('ipfs://')) {
    return getGatewayUrl(assetRef.slice('ipfs://'.length));
  }
  if (assetRef.startsWith('http://') || assetRef.startsWith('https://') || assetRef.startsWith('blob:') || assetRef.startsWith('data:')) {
    return assetRef;
  }
  return undefined;
}

function createTrackInfo(
  title: string,
  artist: string,
  hash: `0x${string}` | '',
  bulletinRef: string,
  duration = 0,
  metadata: Partial<TrackInfo> = {}
): TrackInfo {
  return {
    title: normalizeDisplayText(title) || 'Untitled',
    artist: normalizeDisplayText(artist) || 'Unknown artist',
    hash,
    bulletinRef,
    duration,
    updatedAt: Date.now(),
    ...metadata
  };
}

function normalizeCatalogTrackDisplay(track: CatalogTrack): CatalogTrack {
  return {
    ...track,
    title: normalizeDisplayText(track.title) || 'Untitled',
    artist: normalizeDisplayText(track.artist) || 'Unknown artist'
  };
}

function selectionAfterRefresh(tracks: CatalogTrack[], previous: string, preferredHash?: `0x${string}`) {
  const preferredTrack = preferredHash && tracks.find(track => track.hash.toLowerCase() === preferredHash.toLowerCase());
  if (preferredTrack) return preferredTrack.id;
  return tracks.some(track => track.id === previous) ? previous : (tracks[0]?.id ?? '');
}

// A key can be granted for both Free and Classic. A prepared selection may
// already have one, so classify the solo request independently of key events.
function soloPlaybackAccessClass(track: CatalogTrack) {
  if (track.accessMode === 'free') return 'free';
  if (track.accessMode === 'classic' && track.encrypted && isPolicyManagedTrack(track)) return 'protected';
  return undefined;
}

function createTrackInfoFromCatalog(track: CatalogTrack): TrackInfo {
  return createTrackInfo(track.title, track.artist, track.hash, track.bulletinRef, track.duration ?? 0, {
    runtimeAddress: runtimeAddressFromTrackId(track) ?? undefined,
    imageRef: track.imageRef,
    audioRef: track.audioRef,
    metadataRef: track.metadataRef,
    description: track.description,
    accessMode: track.accessMode,
    priceDot: track.priceDot,
    personhoodLevel: track.personhoodLevel
  });
}

function catalogApiRecord(release: CatalogApiRelease): CatalogTrack {
  return {
    id: release.id,
    hash: release.hash,
    title: release.title,
    artist: release.artist,
    artistAddress: release.artistAddress,
    audioRef: release.audioRef,
    imageRef: release.imageRef,
    priceDot: release.priceDot,
    pricePlanck: BigInt(release.priceWei),
    localUrl: resolveAudioAssetRef(release.audioRef),
    description: release.description,
    bulletinRef: release.bulletinRef,
    metadataRef: release.metadataRef,
    artistContractRef: release.artistContractRef,
    royaltyBps: release.royaltyBps,
    durationLabel: 'ready',
    accessMode: release.accessMode,
    // Never present an artist action for an ID from a different runtime.
    active: release.active === true && release.id.toLowerCase() === `${release.runtimeAddress}:${release.hash}`.toLowerCase(),
    source: 'artist',
    royaltySplits: release.royaltySplits,
    personhoodLevel: release.personhoodLevel,
    zone: 'Registry',
    encrypted: release.encrypted,
    registeredAtBlock: release.registeredAtBlock
  };
}

function catalogRecordForDisplay(record: CatalogTrack) {
  return normalizeCatalogTrackDisplay({ ...record, imageRef: resolveVisualAssetRef(record.imageRef, record.title) });
}

function catalogApiReleaseToTrack(release: CatalogApiRelease) {
  return catalogRecordForDisplay(catalogApiRecord(release));
}

// Only catalog records corroborated by the current policy can confirm a new
// publication. Never use a retained policy as evidence or hide a duplicate
// behind the active-only filter used for browsing.
function publicationRecords(records: CatalogTrack[], displayed: CatalogTrack[], unconfirmed?: ReadonlySet<string>) {
  const disputed = new Set<string>();
  records.forEach((record, i) => {
    if (unconfirmed?.has(record.id) || !sameReleasePolicy(record, displayed[i])) disputed.add(record.id.toLowerCase());
  });
  return disputed.size ? records.filter(record => !disputed.has(record.id.toLowerCase())) : records;
}

function releaseIdentityFromTrack(track: CatalogTrack): ContentKeyReleaseIdentity | undefined {
  if (track.source !== 'artist' || !track.artistAddress || !isEncryptedAudioRef(track.audioRef)) return undefined;
  const runtimeAddress = runtimeAddressFromTrackId(track);
  const keyVersion = contentKeyVersionForAudioRef(track.audioRef);
  if (!runtimeAddress || !keyVersion) return undefined;
  return {
    releaseId: `${runtimeAddress}:${track.hash}`,
    runtimeAddress,
    artistAddress: track.artistAddress,
    audioRef: track.audioRef,
    keyVersion
  };
}

// Check the values stored by MusicRegistryPallet, before the browsing codecs
// turn an unknown mode or a missing verification level into a display default.
function validRegistrationTerms({ accessMode, requiredPersonhood, pricePlanck }: RuntimeTrackSnapshot['record']) {
  if (typeof pricePlanck !== 'bigint' || pricePlanck < 0n) return false;
  if (accessMode === 0) return (requiredPersonhood === 1 || requiredPersonhood === 2) && pricePlanck === 0n;
  if (requiredPersonhood !== 0) return false;
  if (accessMode === 1) return pricePlanck > 0n;
  if (accessMode === 2) return pricePlanck === 0n;
  return accessMode === 3;
}

export type CatalogRefreshOptions =
  | { fresh?: boolean; confirmRelease?: CatalogTrack; confirmPublication?: never }
  | { fresh: true; confirmPublication: PublicationTarget; confirmRelease?: never };

export type UseCatalogDeps = {
  ethRpcUrl: string;
  listenerEvmAddress: `0x${string}` | null;
  connectedWallet: ConnectedWallet | null;
  directoryAddress: `0x${string}` | undefined;
  openSupportWalletModal: () => void;
  setTransactionFeedback: Dispatch<SetStateAction<TransactionFeedback | null>>;
  activeView: View;
  navigateToView: (view: 'listen' | 'player' | 'rooms') => void;
  getActiveWalletClient: () => Promise<Awaited<ReturnType<typeof import('../shared/config/contracts').getWalletClient>>>;
};

// Imperative event clocks/IDs, never evaluated by the render path.
function wallTimestamp() {
  return Date.now();
}
function newOperationId() {
  return typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

export function useCatalog(deps: UseCatalogDeps) {
  const {
    ethRpcUrl,
    listenerEvmAddress,
    connectedWallet,
    directoryAddress,
    openSupportWalletModal,
    setTransactionFeedback,
    activeView,
    navigateToView,
    getActiveWalletClient
  } = deps;

  const [supportFlow] = useState(() => {
    const journal = persistentPaymentJournal(
      () => window.localStorage,
      () => window.sessionStorage
    );
    return createSupportPaymentFlow(() => journal, browserPaymentLock);
  });
  const supportBusyRef = useRef(false);
  const supportAccount = `${connectedWallet?.method ?? ''}:${listenerEvmAddress?.toLowerCase() ?? ''}`;
  const supportAccountRef = useRef(supportAccount);
  useLayoutEffect(() => {
    supportAccountRef.current = supportAccount;
  }, [supportAccount]);
  const runtimeAdapterConfig = useMemo(() => resolveRuntimeAdapterConfig(import.meta.env), []);
  const productHostConfig = useMemo(() => resolveProductHostConfig(import.meta.env), []);
  const productRuntimeAccount = useMemo(() => {
    if (connectedWallet?.method !== 'product-host') return undefined;
    const signer = connectedWallet.keyRequestSigner;
    return {
      productId: productHostConfig.productId,
      evmAddress: connectedWallet.evmAddress,
      publicKey: signer && 'productPublicKey' in signer ? signer.productPublicKey : undefined
    };
  }, [connectedWallet, productHostConfig.productId]);
  const runtimeReader = useMemo(() => createRuntimeReader({ ethRpcUrl, config: runtimeAdapterConfig }), [ethRpcUrl, runtimeAdapterConfig]);
  const runtimeWriter = useMemo(
    () => createRuntimeWriter({ ethRpcUrl, getViemWalletClient: getActiveWalletClient, config: runtimeAdapterConfig, productAccount: productRuntimeAccount }),
    [ethRpcUrl, getActiveWalletClient, productRuntimeAccount, runtimeAdapterConfig]
  );
  const pilot = usePilot();
  const usesCatalogApi = !pilotEnabled && isCatalogApiConfigured() && !isClassicUnlockE2e && !isArtistPublishE2e && !isRoomJoinE2e;
  const [initialCatalogState] = useState<{ tracks: CatalogTrack[]; source: 'cache' | 'bundle' | null }>(() => {
    const cached = usesCatalogApi ? readCachedCatalog() : null;
    if (cached) return { tracks: cached.items.map(catalogApiReleaseToTrack), source: 'cache' };
    const bundled = usesCatalogApi ? readBundledCatalog() : null;
    if (bundled) return { tracks: bundled.items.map(catalogApiReleaseToTrack), source: 'bundle' };
    return { tracks: [], source: null };
  });
  const initialCatalog = initialCatalogState.tracks;
  const [allCatalogTracks, setAllCatalogTracks] = useState<CatalogTrack[]>(initialCatalog);
  const catalogTracks = useMemo(() => allCatalogTracks.filter(track => track.active !== false), [allCatalogTracks]);
  // A late connection updates the visible action synchronously. Connecting
  // alone must never start playback, request a key or ask for a signature.
  const artistReleaseIds = useMemo(
    () => artistReleasesForAccount(allCatalogTracks, pilotEnabled ? null : listenerEvmAddress),
    [allCatalogTracks, listenerEvmAddress]
  );
  const currentTracks = useRef(allCatalogTracks);
  useLayoutEffect(() => {
    currentTracks.current = allCatalogTracks;
  }, [allCatalogTracks]);
  const catalogRevision = useRef(0);
  const policyReads = useRef(new Map<string, symbol>());
  const confirmedPolicies = useRef(new Map<string, CatalogTrack>());
  useLayoutEffect(
    () => () => {
      catalogRevision.current++;
      policyReads.current.clear();
      confirmedPolicies.current.clear();
    },
    [runtimeReader, directoryAddress]
  );
  const [catalogStatus, setCatalogStatus] = useState(
    initialCatalogState.source === 'bundle'
      ? 'Showing bundled Product catalog while new releases are checked'
      : initialCatalog.length > 0
        ? 'Showing saved catalog data while new releases are checked'
        : 'Loading registry catalog'
  );
  const [catalogIsAuthoritative, setCatalogIsAuthoritative] = useState(false);
  // A fresh page can describe individual releases without proving the
  // completeness needed by the Room attribution and payment checks.
  const [freshTerms, setFreshTerms] = useState<true | ReadonlySet<string>>(() => new Set());
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [catalogAccessByTrackId, setCatalogAccessByTrackId] = useState<Record<string, boolean>>({});
  const [catalogPaidAccessByTrackId, setCatalogPaidAccessByTrackId] = useState<Record<string, boolean>>({});
  const [nativeRuntimePaymentAsset, setNativeRuntimePaymentAsset] = useState(() =>
    runtimeAdapterConfig.kind === 'product-cdm' ? DOTIFY_PRODUCT_DEVNET_NATIVE_RUNTIME_ASSET : DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET
  );
  const [standbyAudio] = useState(() => new StandbyAudio());
  const [audioSource, setAudioSource] = useState<string | null>(null);
  const [audioSourceGeneration, setAudioSourceGeneration] = useState(0);
  const [audioContinuation, setAudioContinuation] = useState<AudioContinuation | null>(null);
  const [audioRecovery, setAudioRecovery] = useState<'recovering' | 'failed' | null>(null);
  const [audioStartupAttemptId, setAudioStartupAttemptId] = useState<string | null>(null);
  const [trackSelectionPending, setTrackSelectionPending] = useState(false);
  const [audioSourcePending, setAudioSourcePending] = useState(false);
  const [trackInfo, setTrackInfo] = useState<TrackInfo | null>(null);
  const [playerState, setPlayerState] = useState<PlayerState | null>(null);
  const [accessGate, setAccessGate] = useState<AccessGate | null>(null);
  const [audioStartupStatus, setAudioStartupStatus] = useState<string | null>(null);
  const [playbackFailure, setPlaybackFailure] = useState<ProtectedPlaybackFailure | null>(null);
  const [fileHash, setFileHashState] = useState<`0x${string}` | ''>('');
  const [coverSource, setCoverSource] = useState(() => createCoverFallbackDataUri('Dotify', 'resting'));

  const objectUrlsRef = useRef<Set<string>>(new Set());
  const resolvedAudioSourcesRef = useRef<Map<string, string>>(new Map());
  // MediaSource URLs belong to one selection; only complete Blobs are reusable.
  const mseObjectUrlsRef = useRef<Set<string>>(new Set());
  const audioSourceRef = useRef<string | null>(null);
  const pendingTrackMediaSourceRef = useRef<string | null>(null);
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const selectedTrackIdRef = useRef(selectedTrackId);
  const activeViewRef = useRef(activeView);
  const activeTrackSelectionRef = useRef<ActiveTrackSelection | null>(null);
  const nextTrackSelectionIdRef = useRef(0);
  const [roomAudioPreparation] = useState(() => new RoomAudioPreparation());
  const roomPreparationAttemptRef = useRef('');

  useEffect(() => {
    selectedTrackIdRef.current = selectedTrackId;
  }, [selectedTrackId]);

  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  const assetRead = useRef<symbol | null>(null);
  const refreshPaymentAsset = useCallback(async () => {
    const revision = Symbol();
    assetRead.current = revision;
    // The Product preset already supplies the native unit. Never call an
    // unrelated EVM RPC just to discover a label in the Host.
    if (runtimeAdapterConfig.kind === 'product-cdm') {
      setNativeRuntimePaymentAsset(DOTIFY_PRODUCT_DEVNET_NATIVE_RUNTIME_ASSET);
      return;
    }
    try {
      const chain = await resolveEvmChain(ethRpcUrl);
      if (assetRead.current === revision) setNativeRuntimePaymentAsset(nativeRuntimePaymentAssetFromChain(chain));
    } catch {
      if (assetRead.current === revision) setNativeRuntimePaymentAsset(DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET);
    }
  }, [ethRpcUrl, runtimeAdapterConfig.kind]);

  useEffect(() => {
    void refreshPaymentAsset();
    return () => {
      assetRead.current = null;
    };
  }, [refreshPaymentAsset]);

  function internalSetFileHash(hash: `0x${string}` | '') {
    setFileHashState(hash);
  }

  function setResolvedAudioSource(source: string | null, continuePlayback = false) {
    setAudioContinuation(source && continuePlayback ? captureAudioContinuation(localAudioRef.current, source) : null);
    // Capture can materialize a URL before its first canplay; readiness must
    // then follow the replacement rather than wait forever for the old URL.
    if (audioSourceRef.current && pendingTrackMediaSourceRef.current === audioSourceRef.current) {
      pendingTrackMediaSourceRef.current = source;
    }
    audioSourceRef.current = source;
    setAudioSource(source);
    // A resolved source owns one media-element lifetime. Increment even when
    // the URL is reused so an obsolete element cannot deliver a native media
    // error into a later selection of the same source.
    setAudioSourceGeneration(value => value + 1);
  }

  function retireStreamingObjectUrl(audioRef: string, objectUrl: string) {
    mseObjectUrlsRef.current.delete(objectUrl);
    if (resolvedAudioSourcesRef.current.get(audioRef) === objectUrl) {
      resolvedAudioSourcesRef.current.delete(audioRef);
    }
    if (objectUrlsRef.current.delete(objectUrl)) {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
    }
  }

  function retireActiveTrackSelection(reportCancellation: boolean) {
    const activeSelection = activeTrackSelectionRef.current;
    if (activeSelection && reportCancellation && activeSelection.pending && !activeSelection.terminalReported && !activeSelection.controller.signal.aborted) {
      activeSelection.terminalReported = true;
      publishHostAudioStartupMetric({
        phase: 'error',
        attemptId: activeSelection.attemptId,
        source: activeSelection.source,
        elapsedMs: Number((nowMs() - activeSelection.startedAt).toFixed(1)),
        timestamp: wallTimestamp(),
        terminalReason: 'selection-interrupted'
      });
    }
    clearTimeout(activeSelection?.startupDeadline);
    activeSelection?.controller.abort();
    activeTrackSelectionRef.current = null;
    pendingTrackMediaSourceRef.current = null;
  }

  function beginTrackSelection(source: string, startedAt: number, requiresAccount: boolean, mediaDeadlineMs?: number) {
    roomAudioPreparation.cancel();
    // A new choice ends the previous in-flight attempt. Publish its terminal
    // event before the next playback intent so evidence correlation does not
    // strand an interrupted attempt in "Timing active".
    retireActiveTrackSelection(true);
    setAudioRecovery(null);
    setAudioContinuation(null);
    setTrackSelectionPending(true);
    setAudioSourcePending(true);
    const id = (nextTrackSelectionIdRef.current += 1);
    const selection: ActiveTrackSelection = {
      id,
      attemptId: `selection:${id}`,
      controller: new AbortController(),
      source,
      startedAt,
      pending: true,
      requiresAccount,
      mediaDeadlineMs,
      terminalReported: false
    };
    activeTrackSelectionRef.current = selection;
    setAudioStartupAttemptId(selection.attemptId);
    return selection;
  }

  function armAudioStartupDeadline(selection: ActiveTrackSelection, retireStaleAudience: () => boolean, onTimeout: () => void) {
    if (!isTrackSelectionCurrent(selection) || selection.startupDeadline !== undefined) return;
    // Start after authorization, so waiting for a wallet signature consumes no
    // media budget. Bound retries, compatibility downloads and native readiness
    // together; a transport that keeps dribbling bytes must not trap the UI.
    selection.startupDeadline = setTimeout(
      () => {
        if (!isTrackSelectionCurrent(selection) || !selection.pending || retireStaleAudience()) return;
        selection.terminalReported = true;
        publishHostAudioStartupMetric({
          phase: 'error',
          attemptId: selection.attemptId,
          source: selection.source,
          elapsedMs: Number((nowMs() - selection.startedAt).toFixed(1)),
          timestamp: wallTimestamp(),
          terminalReason: 'selection-failed'
        });
        retireActiveTrackSelection(false);
        if (localAudioRef.current) retireHostAudio(localAudioRef.current);
        setResolvedAudioSource(null);
        setAudioSourcePending(false);
        setTrackSelectionPending(false);
        setAudioRecovery(null);
        setAudioStartupStatus(null);
        setPlaybackFailure({ trackId: selection.source, kind: 'audio-unavailable' });
        onTimeout();
      },
      Math.max(0, Math.min(AUDIO_STARTUP_TIMEOUT_MS, (selection.mediaDeadlineMs ?? nowMs() + AUDIO_STARTUP_TIMEOUT_MS) - nowMs()))
    );
  }

  function isTrackSelectionCurrent(selection: ActiveTrackSelection): boolean {
    return activeTrackSelectionRef.current?.id === selection.id && !selection.controller.signal.aborted;
  }

  function abortActiveTrackSelection() {
    roomAudioPreparation.cancel();
    retireActiveTrackSelection(true);
    setAudioSourcePending(false);
    setTrackSelectionPending(false);
  }

  function clearPlayback() {
    standbyAudio.clear();
    abortActiveTrackSelection();
    if (localAudioRef.current) retireHostAudio(localAudioRef.current);
    setResolvedAudioSource(null);
    setAudioRecovery(null);
    setAudioStartupStatus(null);
    setPlaybackFailure(null);
  }

  function cancelPlaybackPreparation() {
    roomAudioPreparation.cancel();
    if (!activeTrackSelectionRef.current?.pending || (localAudioRef.current?.readyState ?? 0) >= 3) return;
    abortActiveTrackSelection();
    setResolvedAudioSource(null);
    setAudioRecovery(null);
    setAudioStartupStatus(null);
    setPlaybackFailure(null);
  }

  function settleTrackSelectionMedia(source: string | null, terminal = false, attemptId: string | null = null) {
    if (!source) return;
    // `canplay` makes transport usable, but it is not terminal evidence: the
    // following play can still be rejected or the listener can replace the
    // track before a frame is heard. Keep cancellation armed until playing or
    // an explicit playback error closes the startup attempt.
    if (terminal && audioSourceRef.current === source && activeTrackSelectionRef.current && activeTrackSelectionRef.current.attemptId === attemptId) {
      activeTrackSelectionRef.current.pending = false;
    }
    if (pendingTrackMediaSourceRef.current !== source) return;
    clearTimeout(activeTrackSelectionRef.current?.startupDeadline);
    pendingTrackMediaSourceRef.current = null;
    setTrackSelectionPending(false);
  }

  function getDeterministicE2eCatalogTracks() {
    const tracks: CatalogTrack[] = [];
    if (isClassicUnlockE2e) tracks.push(E2E_CLASSIC_TRACK);
    if (isArtistPublishE2e) tracks.push(...getArtistPublishE2eTracks());
    // Only seed room tracks in a room context, so the classic-unlock and
    // artist-publish suites (which share the always-on flags) keep their
    // single-track catalog assumptions.
    if (isRoomJoinE2eContext()) tracks.push(...getRoomJoinE2eTracks());
    return tracks;
  }

  async function checkTrackAccess(track: CatalogTrack, listenerAddress: `0x${string}` | null): Promise<boolean> {
    if (track.active === false) return false;
    if (pilotEnabled) return pilotAccess(track);
    if (isClassicUnlockE2e && track.id === E2E_CLASSIC_TRACK.id) {
      return track.accessMode === 'free' || classicUnlockE2eHasAccess(listenerAddress);
    }
    if (isArtistPublishE2eTrack(track)) {
      return Boolean(listenerAddress && track.artistAddress?.toLowerCase() === listenerAddress.toLowerCase());
    }
    // Room-join e2e: only the protected track is policy-gated, and only the
    // host (authorized scenario) satisfies it. Public tracks fall through.
    if (isRoomJoinE2eTrack(track)) {
      return !track.id.includes(':') || roomJoinE2eHostHasAccess();
    }
    if (!isPolicyManagedTrack(track)) return true;
    const runtimeAddress = runtimeAddressFromTrackId(track);
    if (!runtimeAddress) return false;
    try {
      // Guests probe with the zero address: it is never the artist, an owner,
      // a buyer, or personhood-verified, so the read answers true only when
      // the track's current mode grants access to everyone (Free). This is
      // what lets a walletless visitor play Free tracks (access model v2).
      return await runtimeReader.canAccess(runtimeAddress, track.hash, listenerAddress ?? zeroAddress);
    } catch {
      return false;
    }
  }

  async function checkTrackPaidAccess(track: CatalogTrack, listenerAddress: `0x${string}` | null): Promise<boolean> {
    if (isClassicUnlockE2e && track.id === E2E_CLASSIC_TRACK.id) {
      return classicUnlockE2eHasPaid(listenerAddress);
    }
    if (isArtistPublishE2eTrack(track)) {
      return false;
    }
    if (isRoomJoinE2eTrack(track)) {
      return track.id.includes(':') && roomJoinE2eHostHasAccess();
    }
    if (pilotEnabled || !isPolicyManagedTrack(track) || track.accessMode !== 'classic') return false;
    if (!listenerAddress) return false;
    const runtimeAddress = runtimeAddressFromTrackId(track);
    if (!runtimeAddress) return false;
    try {
      return await runtimeReader.hasPaid(runtimeAddress, track.hash, listenerAddress);
    } catch {
      return false;
    }
  }

  // Access model v2: no preview - a locked track is an honest, clearly named
  // door (pay / verify humanity / sign in), and free tracks and rooms are the
  // discovery surface.
  function buildAccessGateInfo(track: CatalogTrack): AccessGate {
    if (pilotEnabled)
      return {
        track,
        title: 'Check your listening access',
        message: 'Open ' + track.artist + ' in You → My artists to review this title.',
        hint: 'Simulation only. Your guests can listen live once you have access.',
        actionType: 'none'
      };
    return buildAccessGate({ track, connected: Boolean(connectedWallet), nativePaymentAsset: nativeRuntimePaymentAsset });
  }

  function buildSupportAccountFacts(): TransactionFeedbackFact[] {
    if (!connectedWallet || !listenerEvmAddress) return [];

    if (connectedWallet.method === 'product-host') {
      const facts: TransactionFeedbackFact[] = [
        {
          label: 'Paying as',
          value: connectedWallet.displayName ?? connectedWallet.label
        }
      ];

      if (connectedWallet.substrateAddress) {
        facts.push({
          label: 'Fund this account',
          value: shorten(connectedWallet.substrateAddress, 10),
          code: true,
          copyValue: connectedWallet.substrateAddress,
          copyLabel: 'Copy account to fund'
        });
      }

      facts.push({
        label: 'Runtime identity',
        value: shortenAddress(listenerEvmAddress),
        code: true,
        copyValue: listenerEvmAddress,
        copyLabel: 'Copy runtime identity'
      });

      return facts;
    }

    return [
      {
        label: 'Paying wallet',
        value: shortenAddress(listenerEvmAddress),
        code: true,
        copyValue: listenerEvmAddress,
        copyLabel: 'Copy paying wallet'
      }
    ];
  }

  function buildSupportFacts(
    track: CatalogTrack,
    asset: typeof nativeRuntimePaymentAsset,
    status: Parameters<typeof buildClassicSupportFacts>[2],
    accountState?: PaymentAccountState
  ): TransactionFeedbackFact[] {
    const amount = classicTrackPaymentAmountPlanck(track);
    return [
      { label: 'Track', value: track.title },
      { label: 'Artist', value: track.artist },
      ...buildSupportAccountFacts().filter(fact => fact.label === 'Paying as' || fact.label === 'Paying wallet'),
      ...buildClassicSupportFacts(track, asset, status).filter(fact => fact.label === 'Amount'),
      ...(status === 'pending'
        ? [
            {
              label: 'Known total',
              value: `${formatEther(amount + (accountState?.estimatedFee ?? 0n))} ${asset.symbol}${accountState?.estimatedFee === undefined ? ' + network fee' : ' (estimated)'}`
            },
            {
              label: 'Network fee',
              value:
                accountState?.estimatedFee === undefined
                  ? 'Not available yet. Review the fee before signing.'
                  : `${formatEther(accountState.estimatedFee)} ${asset.symbol} (estimated)`
            },
            {
              label: 'Available balance',
              value: accountState?.availableBalance === undefined ? 'Unavailable' : `${formatEther(accountState.availableBalance)} ${asset.symbol}`
            }
          ]
        : []),
      ...buildClassicSupportFacts(track, asset, status).filter(fact => fact.label === 'Access')
    ];
  }

  function buildSupportTechnicalFacts(
    track: CatalogTrack,
    asset: typeof nativeRuntimePaymentAsset,
    status: Parameters<typeof buildClassicSupportFacts>[2]
  ): TransactionFeedbackFact[] {
    return [
      ...buildSupportAccountFacts().filter(fact => fact.label !== 'Paying as' && fact.label !== 'Paying wallet'),
      ...buildClassicSupportFacts(track, asset, status).filter(fact => fact.label === 'Recipients' || fact.label === 'Settlement'),
      { label: 'Runtime', value: runtimeAddressFromTrackId(track) ?? 'Unavailable', code: true }
    ];
  }

  /**
   * Obtain the per-track content key from the backend key service.
   * Returns null only when the backend key service is not configured.
   * Configured-service failures travel with their invocation as thrown errors;
   * concurrent requests never share mutable failure state.
   */
  async function resolveServerContentKey(
    contentHash: `0x${string}`,
    release: ContentKeyReleaseIdentity | undefined,
    purpose: KeyRequestPurpose,
    observation: symbol | null,
    isCurrent?: () => boolean
  ): Promise<Uint8Array | null> {
    if (isClassicUnlockE2e && contentHash.toLowerCase() === E2E_CLASSIC_HASH.toLowerCase()) {
      return requestClassicUnlockE2eKey(E2E_CLASSIC_TRACK.accessMode === 'free' || classicUnlockE2eHasAccess(listenerEvmAddress));
    }

    // Room-join e2e: only the host ever reaches this path for the protected
    // track. Record the request so the spec can prove listeners stay at zero.
    if (isRoomJoinE2eProtectedHash(contentHash)) {
      const authorized = roomJoinE2eHostHasAccess();
      await recordRoomJoinE2eKeyRequest(authorized, purpose);
      return authorized ? new Uint8Array(32).fill(9) : null;
    }

    if (!isKeyServiceConfigured()) return null;
    if (!connectedWallet || (!connectedWallet.createEvmClient && !connectedWallet.keyRequestSigner)) {
      throw new ProtectedPlaybackError('account-required', 'No connected account can request protected playback.');
    }

    const walletClient = connectedWallet.keyRequestSigner ? null : await getActiveWalletClient();
    const chainId = walletClient?.chain?.id ?? PRODUCT_DEVNET_EVM_CHAIN_ID;
    const request = {
      contentHash,
      purpose,
      ...(connectedWallet.keyRequestSigner ? { signer: connectedWallet.keyRequestSigner } : { walletClient: walletClient! }),
      chainId,
      release
    };
    const response = await requestContentKey(request, observation, isCurrent);
    if (response.access !== 'allowed') {
      throw new ProtectedPlaybackError('access-not-confirmed', response.message);
    }
    const keyBytes = hexToBytes(response.contentKey);
    return keyBytes;
  }

  /**
   * Obtain the content key for a Free track: no wallet, no signature. The
   * backend re-verifies the mode on-chain before releasing anything, so this
   * cannot open a paid or human-gated track.
   */
  async function resolveFreeContentKey(
    contentHash: `0x${string}`,
    release?: ContentKeyReleaseIdentity,
    purpose: KeyRequestPurpose = 'individual'
  ): Promise<Uint8Array | null> {
    if (!isKeyServiceConfigured()) return null;

    const response = await requestFreeContentKey(contentHash, release, purpose);
    if (response.access !== 'allowed') {
      throw new ProtectedPlaybackError('access-not-confirmed', response.message);
    }
    const keyBytes = hexToBytes(response.contentKey);
    return keyBytes;
  }

  async function prepareStreamingAudio(
    audioRef: string,
    contentHash: `0x${string}`,
    accessMode: AccessMode,
    release: ContentKeyReleaseIdentity | undefined,
    signal?: AbortSignal,
    isCurrent: () => boolean = () => true,
    options?: { key: Uint8Array; audio: () => HTMLAudioElement; speculative: true },
    onAuthorized?: () => void,
    evidence?: { attemptId: string; readAttempt: number; startedAt: number; observation: symbol | null },
    playback: { purpose: KeyRequestPurpose; preparingRoomSource?: boolean } = { purpose: 'individual' }
  ): Promise<string> {
    const { purpose, preparingRoomSource } = playback;
    const forRoomCapture = purpose === 'room_host';
    throwIfAborted(signal);
    if (isClassicUnlockE2e && contentHash.toLowerCase() === E2E_CLASSIC_HASH.toLowerCase()) {
      const serverKey = await resolveServerContentKey(contentHash, release, purpose, evidence?.observation ?? null);
      throwIfAborted(signal);
      if (!serverKey) throw new Error('E2E full key request denied before payment.');
      return E2E_CLASSIC_AUDIO_URL;
    }

    if (isRoomJoinE2eProtectedHash(contentHash)) {
      const serverKey = await resolveServerContentKey(contentHash, release, purpose, evidence?.observation ?? null);
      throwIfAborted(signal);
      if (!serverKey) throw new Error('E2E room host is not authorized for full playback.');
      return E2E_ROOM_PROTECTED_AUDIO_URL;
    }

    const cacheKey = audioRef;
    if (isEncryptedAudioV3Ref(audioRef)) {
      if (!release) throw new Error('The release identity is required for streaming playback.');
      const controllerSignal = signal ?? new AbortController().signal;
      const startedAt = performance.now();
      const metric = (detail: Omit<StreamingStartupMetric, 'audioRef' | 'cid' | 'elapsedMs' | 'timestamp'>) => {
        if (
          !options?.speculative &&
          isCurrent() &&
          (!controllerSignal.aborted || (detail.phase === 'error' && controllerSignal.reason?.name === 'TimeoutError'))
        )
          publishStreamingStartupMetric({
            ...detail,
            attemptId: evidence?.attemptId,
            readAttempt: evidence?.readAttempt,
            selectionElapsedMs: evidence ? nowMs() - evidence.startedAt : undefined,
            forRoomCapture,
            audioRef,
            cid: encryptedRefToCID(audioRef),
            elapsedMs: performance.now() - startedAt,
            timestamp: wallTimestamp()
          });
      };
      metric({ phase: 'preparation-started' });
      let key: Uint8Array | null;
      try {
        key =
          options?.key ??
          (accessMode === 'free'
            ? await resolveFreeContentKey(contentHash, release, purpose)
            : await resolveServerContentKey(contentHash, release, purpose, evidence?.observation ?? null, () => !controllerSignal.aborted && isCurrent()));
        controllerSignal.throwIfAborted();
        if (!key) throw new Error('The audio access check could not be completed.');
      } catch (error) {
        metric({ phase: 'error', errorKind: 'key-unavailable' });
        throw error;
      }
      if (!isCurrent()) throw createAbortError();
      onAuthorized?.();
      metric({ phase: 'key-authorized' });
      // A decoded Blob is reusable media, not an authorization grant. Recheck
      // access (or use a still-valid prepared grant) before exposing it again.
      const cached = resolvedAudioSourcesRef.current.get(cacheKey);
      if (cached) {
        metric({ phase: 'prepared-source-reused' });
        if (!options?.speculative) setAudioStartupStatus('Starting audio');
        return cached;
      }
      if (!options?.speculative) setAudioStartupStatus('Preparing audio');
      const chainId = runtimeAdapterConfig.kind === 'product-cdm' ? PRODUCT_DEVNET_EVM_CHAIN_ID : (await resolveEvmChain(ethRpcUrl)).id;
      controllerSignal.throwIfAborted();
      if (!isCurrent()) throw createAbortError();
      const prepared = await createStreamingPlayback({
        audioRef,
        cid: encryptedRefToCID(audioRef),
        key,
        scope: {
          chainId,
          runtimeAddress: release.runtimeAddress.toLowerCase(),
          contentHash: contentHash.toLowerCase(),
          keyVersion: release.keyVersion
        },
        signal: controllerSignal,
        onMetric: metric,
        audio: options?.audio ?? (() => localAudioRef.current),
        forRoomCapture,
        onPreparationProgress: progress => {
          if (!options?.speculative && isCurrent() && !controllerSignal.aborted && progress.totalBytes > 0) {
            const percent = Math.min(100, Math.floor((100 * progress.completedBytes) / progress.totalBytes));
            setAudioStartupStatus(`${forRoomCapture ? 'Preparing room audio' : 'Preparing audio'} · ${percent}%`);
          }
        },
        bufferAheadSeconds: options ? () => (options.audio().isConnected ? 30 : 4) : undefined,
        onError: () => {
          if (!preparingRoomSource && (!options?.speculative || options.audio().isConnected) && isCurrent()) {
            setAudioRecovery('failed');
            setAudioStartupStatus('Audio connection interrupted');
          }
        }
      });
      if (controllerSignal.aborted || !isCurrent()) {
        URL.revokeObjectURL(prepared.url);
        controllerSignal.throwIfAborted();
        throw new Error('Track selection changed');
      }
      registerAudioGain(prepared.url, prepared.gainDb);
      objectUrlsRef.current.add(prepared.url);
      if (prepared.progressive) mseObjectUrlsRef.current.add(prepared.url);
      else resolvedAudioSourcesRef.current.set(cacheKey, prepared.url);
      controllerSignal.addEventListener(
        'abort',
        () => {
          if (prepared.progressive) {
            forgetAudioGain(prepared.url);
            retireStreamingObjectUrl(audioRef, prepared.url);
          }
        },
        { once: true }
      );
      return prepared.url;
    }

    throw new Error('This audio format is no longer supported. Publish this track again from your artist space.');
  }

  /** Keep the current solo source alive while its authenticated Room Blob loads. */
  // A selected title changes before its URL. Only a settled selection and
  // its own media element can offer a position to a new audience.
  function currentRoomSource(track: CatalogTrack) {
    const active = activeTrackSelectionRef.current;
    const audio = localAudioRef.current;
    if (!active || active.source !== track.id || !isTrackSelectionCurrent(active) || selectedTrackIdRef.current !== track.id) return null;
    if (track.active === false || trackSelectionPending || audioSourcePending || accessGate || playbackFailure) return null;
    if (!audioSource || audioSourceRef.current !== audioSource || !audio || audio.error || audio.ended || audio.readyState < 1) return null;
    return audio.getAttribute('src') === audioSource ? audioSource : null;
  }

  async function prepareCurrentTrackForRoom(track: CatalogTrack, signal: AbortSignal) {
    const outgoing = activeTrackSelectionRef.current;
    const source = audioSourceRef.current;
    const lifetime = preparationLifetime.current;
    const identity = preparationIdentityRef.current;
    if (identity !== preparationIdentity || track.active === false) throw createAbortError();
    const current = () =>
      selectedTrackIdRef.current === track.id &&
      audioSourceRef.current === source &&
      activeTrackSelectionRef.current === outgoing &&
      preparationIdentityRef.current === identity;
    if (!source || !outgoing || !current() || !isEncryptedAudioV3Ref(track.audioRef) || !roomCaptureNeedsCompatibility(true)) return;
    // This is explicit hosting intent, not speculative individual listening.
    // Do not mutate the solo purpose or transfer the audible producer's lifetime.
    const startedAt = nowMs();
    let mediaDeadlineMs: number | undefined;
    const attemptId = `room-preparation:${++nextTrackSelectionIdRef.current}`;
    const observation = startProductCdmObservation();
    roomPreparationAttemptRef.current = attemptId;
    setAudioStartupStatus('Preparing room audio');
    try {
      await roomAudioPreparation.run({
        signals: [signal, lifetime.signal, outgoing.controller.signal],
        isCurrent: current,
        timeoutMs: AUDIO_STARTUP_TIMEOUT_MS,
        prepare: (owner, authorized) =>
          prepareStreamingAudio(
            track.audioRef,
            track.hash,
            track.accessMode,
            releaseIdentityFromTrack(track),
            owner,
            current,
            undefined,
            () => {
              mediaDeadlineMs ??= nowMs() + AUDIO_STARTUP_TIMEOUT_MS;
              authorized();
            },
            { attemptId, readAttempt: 1, startedAt, observation },
            { purpose: 'room_host', preparingRoomSource: true }
          )
      });
      return mediaDeadlineMs;
    } catch (error) {
      if (current() && classifyProtectedPlaybackFailure(error) === 'access-not-confirmed') {
        // A current denial is authoritative, unlike a failed download. Never
        // preserve an audible decoder after learning access is no longer valid.
        clearPlayback();
        setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: false }));
        if (artistReleaseIds.has(track.id)) setPlaybackFailure({ trackId: track.id, kind: 'access-not-confirmed' });
        else setAccessGate(buildAccessGateInfo(track));
      }
      throw error;
    } finally {
      if (current() && roomPreparationAttemptRef.current === attemptId) setAudioStartupStatus(null);
    }
  }

  async function selectTrackWithObservation(
    observation: symbol | null,
    track: CatalogTrack,
    socketEmit?: RoomTrackEmitter,
    setLocalStreamReady?: (ready: boolean) => void,
    closeHostPeers?: () => void,
    showAccessGateOnDenied = false,
    playbackOptions: PlaybackOptions = {}
  ): Promise<TrackSelectionResult> {
    const audienceMatches = () => playbackOptions.currentAudience?.() ?? true;
    if (
      !audienceMatches() ||
      track.active === false ||
      (isPolicyManagedTrack(track) && track.accessMode !== 'free' && preparationIdentityRef.current !== preparationIdentity)
    ) {
      return { playbackMode: 'full', audioSource: null, preparationFailed: true };
    }
    const continuation =
      playbackOptions.preserveCurrentPosition && selectedTrackIdRef.current === track.id ? captureAudioContinuation(localAudioRef.current, '') : null;
    const selectionStartedAt = nowMs();
    const selection = beginTrackSelection(
      track.id,
      selectionStartedAt,
      isPolicyManagedTrack(track) && track.accessMode !== 'free',
      playbackOptions.mediaDeadlineMs
    );
    const current = () => isTrackSelectionCurrent(selection) && audienceMatches();
    // Resolve the destination purpose before comparing a prepared identity.
    // A solo candidate cannot be adopted for a room-host request (or vice versa).
    // The emitter is available in solo mode too. Only an explicit hosting
    // request may use host grants or announce a selection to signaling.
    const forRoomCapture = playbackOptions.forRoomCapture === true;
    const purpose: KeyRequestPurpose = forRoomCapture ? 'room_host' : 'individual';
    // Called only while this selection still owns the player. Its outgoing
    // element was detached before authorization, so it cannot be resumed.
    function retireStaleAudience() {
      if (audienceMatches()) return false;
      retireActiveTrackSelection(true);
      setResolvedAudioSource(null);
      setAudioSourcePending(false);
      setTrackSelectionPending(false);
      setAudioStartupStatus(null);
      return true;
    }
    function clearRoomTrack() {
      if (!forRoomCapture) return;
      setLocalStreamReady?.(false);
      closeHostPeers?.();
      socketEmit?.('room:track', null);
    }
    function onMediaTimeout() {
      clearRoomTrack();
      playbackOptions.onPreparationFailure?.();
    }
    // Transfer ownership before pausing the outgoing element triggers speculative
    // cancellation. A protected candidate still requires a live W34 grant.
    const canAdopt =
      !isPolicyManagedTrack(track) ||
      (track.encrypted && (track.accessMode === 'free' || readPreparedContentKey(track.hash, releaseIdentityFromTrack(track), purpose)?.access === 'allowed'));
    const warmSource = canAdopt ? standbyAudio.take(standbyIdentity(track, purpose), selection.controller.signal) : null;
    if (!canAdopt) standbyAudio.clear();
    publishHostAudioStartupMetric({
      phase: 'playback-intent',
      accessClass: forRoomCapture ? undefined : soloPlaybackAccessClass(track),
      forRoomCapture,
      attemptId: selection.attemptId,
      source: track.id,
      elapsedMs: 0,
      timestamp: wallTimestamp()
    });
    if (warmSource && isEncryptedAudioV3Ref(track.audioRef))
      publishStreamingStartupMetric({
        phase: 'prepared-source-adopted',
        attemptId: selection.attemptId,
        forRoomCapture,
        selectionElapsedMs: nowMs() - selection.startedAt,
        audioRef: track.audioRef,
        cid: encryptedRefToCID(track.audioRef),
        elapsedMs: 0,
        timestamp: wallTimestamp()
      });
    let selectionFailureReported = false;
    const reportSelectionFailure = (terminalReason: HostAudioTerminalReason) => {
      if (selectionFailureReported || !current()) return;
      selectionFailureReported = true;
      selection.terminalReported = true;
      publishHostAudioStartupMetric({
        phase: 'error',
        attemptId: selection.attemptId,
        source: track.id,
        elapsedMs: Number((nowMs() - selectionStartedAt).toFixed(1)),
        timestamp: wallTimestamp(),
        terminalReason
      });
    };
    let waitsForMediaReadiness = false;

    try {
      // Stop the outgoing track immediately. Resolving the new source (access
      // check + decrypt/fetch) is async, so without this the old audio keeps
      // playing for the whole gap while the cover and title already show the new
      // track. The playback controller owns whether the new source starts.
      const outgoingAudio = localAudioRef.current;
      // Invalidate the old DOM source synchronously too: a capture fetch may
      // still resolve while the next selection is checking access.
      if (outgoingAudio) retireHostAudio(outgoingAudio);

      selectedTrackIdRef.current = track.id;
      setSelectedTrackId(track.id);
      setCoverSource(track.imageRef);
      internalSetFileHash(track.hash);
      setTrackInfo(createTrackInfoFromCatalog(track));
      setPlayerState(null);
      setAccessGate(null);
      setPlaybackFailure(null);
      setAudioStartupStatus(track.encrypted ? 'Checking your access…' : null);
      // Access model v2: access is binary. An authorized listener plays the full
      // track; an unauthorized one gets the access gate and no audio at all. The
      // 42% preview is retired.
      let audioUrl: string | null = null;
      let hasAccess = true;

      // The Free-key service checks the canonical release and current on-chain
      // policy itself. A preliminary Host query adds no authorization and can
      // stall before the bounded key request even starts.
      const freeKeyChecksAccess = Boolean(
        track.encrypted && track.accessMode === 'free' && isEncryptedAudioV3Ref(track.audioRef) && releaseIdentityFromTrack(track) && isKeyServiceConfigured()
      );
      if (freeKeyChecksAccess) setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: false }));
      const preparedGrant = track.encrypted ? readPreparedContentKey(track.hash, releaseIdentityFromTrack(track), purpose) : null;
      // Readiness is not authorization. Non-encrypted policy-managed sources
      // have no key grant and must always take the ordinary runtime check.
      if (!freeKeyChecksAccess && isPolicyManagedTrack(track) && (!track.encrypted || (!preparedGrant && !warmSource))) {
        hasAccess = await checkTrackAccess(track, listenerEvmAddress);
        if (!current()) return { playbackMode: 'full', audioSource: audioSourceRef.current, preparationFailed: true };
        const smokeRuntime = runtimeAddressFromTrackId(track);
        if (
          runtimeAdapterConfig.kind === 'product-cdm' &&
          connectedWallet?.method === 'product-host' &&
          track.accessMode === 'classic' &&
          listenerEvmAddress &&
          smokeRuntime
        ) {
          const accountAtRead = supportAccountRef.current;
          await captureProductAccessReadback({
            reader: runtimeReader,
            buildSha: import.meta.env.VITE_DOTIFY_BUILD_SHA,
            productAppVersion: import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION,
            chainId: PRODUCT_DEVNET_EVM_CHAIN_ID,
            runtimeAddress: smokeRuntime,
            contentHash: track.hash,
            listenerAddress: listenerEvmAddress,
            isCurrent: () => current() && supportAccountRef.current === accountAtRead && isCurrentProductCdmObservation(observation)
          });
          if (!current() || supportAccountRef.current !== accountAtRead)
            return { playbackMode: 'full', audioSource: audioSourceRef.current, preparationFailed: true };
        }
        setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: hasAccess }));
        if (!hasAccess) {
          // A room host has just chosen this release from the lineup, so the
          // access explanation is the direct result of that explicit action.
          // Solo browsing stays calm until the listener presses the cover CTA.
          if (usesCatalogApi) void refreshReleasePolicy(track);
          if (artistReleaseIds.has(track.id) || playbackOptions.onPreparationFailure) setPlaybackFailure({ trackId: track.id, kind: 'access-not-confirmed' });
          else if (showAccessGateOnDenied) setAccessGate(buildAccessGateInfo(track));
          setAudioStartupStatus(null);
        }
      }

      // Encrypted references are resolved by the authenticated streaming reader.
      // Bulletin roots deliberately have no direct public-asset gateway URL.
      if (hasAccess && (track.encrypted || track.localUrl)) {
        let failureKind: ProtectedPlaybackFailureKind | null = null;
        // A confirmed key grant is access evidence; an unfinished media download
        // must not turn the UI hint back into a denial. This hint grants no key.
        let freeKeyAccessConfirmed = Boolean(warmSource);
        if (warmSource) audioUrl = warmSource;
        else if (track.encrypted) {
          // Transient failures (service out of reach, access not propagated
          // yet, slow gateway) retry quietly. Failed key requests repeat
          // authorization; transport retries reuse an already authorized key.
          for (let attempt = 0; ; attempt += 1) {
            try {
              audioUrl = await prepareStreamingAudio(
                track.audioRef,
                track.hash,
                track.accessMode,
                releaseIdentityFromTrack(track),
                selection.controller.signal,
                current,
                undefined,
                () => {
                  armAudioStartupDeadline(selection, retireStaleAudience, onMediaTimeout);
                  if (freeKeyChecksAccess && current()) {
                    freeKeyAccessConfirmed = true;
                    setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: true }));
                  }
                },
                { attemptId: selection.attemptId, readAttempt: attempt + 1, startedAt: selection.startedAt, observation },
                { purpose }
              );
              failureKind = null;
              break;
            } catch (error) {
              if (isAbortError(error) || !current()) break;
              failureKind = classifyProtectedPlaybackFailure(error);
              const retryDelay = PROTECTED_PLAYBACK_RETRY_DELAYS_MS[attempt];
              if (retryDelay === undefined || !isTransientProtectedPlaybackFailure(failureKind)) break;
              setAudioStartupStatus('Still preparing');
              await new Promise(resolve => window.setTimeout(resolve, retryDelay));
              if (!current()) break;
            }
          }
        } else {
          audioUrl = track.localUrl ?? null;
        }
        if (!current()) return { playbackMode: 'full', audioSource: audioSourceRef.current, preparationFailed: true };

        if (freeKeyChecksAccess)
          setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: freeKeyAccessConfirmed && failureKind !== 'access-not-confirmed' }));

        if (!audioUrl && track.encrypted) {
          // Access is granted but the key, the audio, or decryption failed. The
          // player names the cause and offers a retry in place.
          if (failureKind === 'access-not-confirmed') {
            if (freeKeyChecksAccess) void refreshReleasePolicy(track);
            else if (artistReleaseIds.has(track.id)) setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: false }));
          }
          setPlaybackFailure({ trackId: track.id, kind: failureKind ?? 'unknown' });
          setAudioStartupStatus(null);
        }
      }

      if (!current()) return { playbackMode: 'full', audioSource: audioSourceRef.current, preparationFailed: true };
      if (!audioUrl) reportSelectionFailure(hasAccess ? 'selection-failed' : 'access-denied');
      const sourceAlreadyReady = Boolean(
        audioUrl && audioSourceRef.current === audioUrl && localAudioRef.current && localAudioRef.current.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
      );
      pendingTrackMediaSourceRef.current = sourceAlreadyReady ? null : audioUrl;
      waitsForMediaReadiness = Boolean(audioUrl && !sourceAlreadyReady);
      setResolvedAudioSource(audioUrl);
      if (audioUrl && continuation) setAudioContinuation({ ...continuation, source: audioUrl });
      setAudioSourcePending(false);
      if (audioUrl) armAudioStartupDeadline(selection, retireStaleAudience, onMediaTimeout);
      if (!audioUrl) setAudioStartupStatus(null);

      if (!audioUrl) clearRoomTrack();

      if (forRoomCapture && socketEmit) {
        if (audioUrl) socketEmit('room:track', createTrackInfoFromCatalog(track));
        // Rooms always carry the full track: a host who cannot play a track
        // streams nothing (kept on the wire for protocol compatibility).
        socketEmit('room:playback-mode', { playbackMode: 'full' });
      }
      // A host may complete a listener purchase from a gated room. The
      // original artist has no purchase step, so stay on the retry instead.
      const preparationFailed = (hasAccess || artistReleaseIds.has(track.id)) && !audioUrl;
      // Payment verification and playback are separate reads. A refused
      // second read must update this receipt without changing room gating.
      if (!audioUrl && isTrackSelectionCurrent(selection)) playbackOptions.onPreparationFailure?.();
      return { playbackMode: 'full', audioSource: audioUrl, preparationFailed };
    } catch (error) {
      if (!current()) return { playbackMode: 'full', audioSource: audioSourceRef.current, preparationFailed: true };
      reportSelectionFailure('selection-failed');
      if (playbackOptions.onPreparationFailure) {
        if (isTrackSelectionCurrent(selection)) {
          setPlaybackFailure({ trackId: track.id, kind: classifyProtectedPlaybackFailure(error) });
          setAudioStartupStatus(null);
          playbackOptions.onPreparationFailure();
        }
        return { playbackMode: 'full', audioSource: null, preparationFailed: true };
      }
      throw error;
    } finally {
      if (isTrackSelectionCurrent(selection) && !retireStaleAudience()) setAudioSourcePending(false);
      if (isTrackSelectionCurrent(selection) && !waitsForMediaReadiness) {
        clearTimeout(selection.startupDeadline);
        selection.pending = false;
        pendingTrackMediaSourceRef.current = null;
        setTrackSelectionPending(false);
      }
    }
  }

  async function openTrack(
    track: CatalogTrack,
    socketEmit?: RoomTrackEmitter,
    setLocalStreamReady?: (ready: boolean) => void,
    closeHostPeers?: () => void,
    showAccessGateOnDenied = false,
    playbackOptions: PlaybackOptions = {}
  ) {
    navigateToView('player');
    return selectTrackWithObservation(
      startProductCdmObservation(),
      track,
      socketEmit,
      setLocalStreamReady,
      closeHostPeers,
      showAccessGateOnDenied,
      playbackOptions
    );
  }

  const prefetchTrackAudio = useCallback((track: CatalogTrack): void => {
    if (!track.encrypted) return;
    void prefetchStreamingAudio(track.audioRef).catch(() => undefined);
  }, []);

  function explainRuntimeWriteWalletRequirement(): string | null {
    if (!connectedWallet) return null;
    if (runtimeAdapterConfig.kind === 'product-cdm') {
      return connectedWallet.method === 'product-host' ? null : 'Connect with "Use Polkadot app" to confirm payment in this app.';
    }
    return connectedWallet.createEvmClient
      ? null
      : 'This version cannot approve payment in Polkadot App. Open Dotify in a browser and connect a compatible wallet.';
  }

  async function payForTrackAccess(
    track: CatalogTrack,
    socketEmit?: RoomTrackEmitter,
    setLocalStreamReady?: (ready: boolean) => void,
    closeHostPeers?: () => void,
    readOnly = false,
    playback?: SupportPlayback,
    selectedAtStart = activeTrackSelectionRef.current
  ) {
    if (pilotEnabled || track.accessMode !== 'classic' || track.active === false || supportBusyRef.current) return;
    // A stale receipt must never start a payment for the account that
    // published the release, even if its latest access read failed.
    if (supportAccountRef.current !== supportAccount) return;
    if (listenerEvmAddress && track.artistAddress?.toLowerCase() === listenerEvmAddress.toLowerCase()) {
      setAccessGate(null);
      return;
    }
    supportBusyRef.current = true;
    try {
      // A receipt still belongs to this account after navigation. A playback
      // request belongs only to its original selection and listening session.
      await performTrackSupport(track, socketEmit, setLocalStreamReady, closeHostPeers, readOnly, playback, selectedAtStart);
    } finally {
      supportBusyRef.current = false;
    }
  }

  async function performTrackSupport(
    track: CatalogTrack,
    socketEmit?: RoomTrackEmitter,
    setLocalStreamReady?: (ready: boolean) => void,
    closeHostPeers?: () => void,
    readOnly = false,
    playback?: SupportPlayback,
    selectedAtStart = activeTrackSelectionRef.current
  ) {
    const operationId = newOperationId();
    const showPaymentFeedback = (feedback: TransactionFeedback) => setTransactionFeedback({ ...feedback, operationId, operationKind: 'payment' });
    const unlockStartedTrackId = track.id;
    const unlockStartedView = activeViewRef.current;
    const supportProofKind = runtimeAdapterConfig.kind === 'product-cdm' ? 'substrate-extrinsic' : 'evm-transaction';
    const accountAtStart = supportAccountRef.current;
    const currentAccount = () => supportAccountRef.current === accountAtStart;
    const shouldRestoreUnlockedTrack = () =>
      currentAccount() &&
      activeTrackSelectionRef.current === selectedAtStart &&
      (playback?.current() ?? true) &&
      selectedTrackIdRef.current === unlockStartedTrackId &&
      activeViewRef.current === unlockStartedView;

    if (!connectedWallet) {
      // The access receipt is itself a modal. Dismiss it before handing off to
      // account selection so Product hosts never render two dialogs at once.
      setAccessGate(null);
      openSupportWalletModal();
      return;
    }

    const walletRequirement = readOnly ? null : explainRuntimeWriteWalletRequirement();
    if (walletRequirement || !listenerEvmAddress) {
      setAccessGate(null);
      showPaymentFeedback({
        tone: 'error',
        title: 'Payment could not start',
        message: walletRequirement || 'Reconnect your account before paying for listening access.',
        facts: buildSupportFacts(track, nativeRuntimePaymentAsset, 'failed')
      });
      return;
    }

    const runtimeAddress = runtimeAddressFromTrackId(track);
    if (!runtimeAddress) {
      setAccessGate(null);
      showPaymentFeedback({
        tone: 'error',
        title: 'Payment setup failed',
        message: 'This track is missing its artist runtime address. Refresh the catalog and try again.'
      });
      return;
    }

    // Every subsequent state is rendered by TransactionModal. Clear the
    // receipt first, including when intent preparation fails synchronously.
    const observation = startProductCdmObservation();
    setAccessGate(null);
    let paymentIntent;
    try {
      paymentIntent = await createRuntimeNativeAccessPaymentIntent({
        runtimeAddress,
        contentHash: track.hash,
        amountPlanck: classicTrackPaymentAmountPlanck(track),
        adapterKind: runtimeAdapterConfig.kind,
        currentAsset: nativeRuntimePaymentAsset,
        resolveChain: () => resolveEvmChain(ethRpcUrl)
      });
    } catch (intentError) {
      showPaymentFeedback({
        tone: 'error',
        title: 'Payment setup failed',
        message: intentError instanceof Error ? intentError.message : 'Unable to prepare this payment.'
      });
      return;
    }

    if (!currentAccount()) {
      openSupportWalletModal();
      return;
    }
    const ports =
      isClassicUnlockE2e && track.id === E2E_CLASSIC_TRACK.id
        ? classicSupportE2ePorts(runtimeReader, runtimeWriter)
        : { reader: runtimeReader, writer: runtimeWriter };
    // Only the invocation reserving a new payment reaches approval. A saved
    // transaction may also return a verified readback and the original hash.
    let requestedApproval = false;
    const result = await supportFlow.run({
      network: `${runtimeAdapterConfig.kind}:${ethRpcUrl}`,
      intent: paymentIntent,
      listenerAddress: listenerEvmAddress!,
      ...ports,
      verifyTerms: async () => {
        const [current] = await refreshReleasePolicy(track);
        return Boolean(current && current.active && current.accessMode === 'classic' && current.pricePlanck === paymentIntent.amountPlanck);
      },
      verificationOptions: isClassicUnlockE2e ? { attempts: 1, delayMs: 0 } : undefined,
      currentAccount,
      readOnly,
      onProgress(stage, txHash, accountState) {
        if (!currentAccount()) return;
        if (stage === 'approval') requestedApproval = true;
        const titles = {
          checking: 'Checking your listening access',
          approval: connectedWallet.method === 'product-host' ? 'Confirm in Polkadot App' : 'Confirm in your wallet',
          confirming: 'Confirming your access payment',
          processing: 'Payment processing',
          finalized: 'Payment finalized; checking access',
          verifying: 'Opening your listening access'
        };
        showPaymentFeedback({
          tone: 'pending',
          title: titles[stage],
          message:
            stage === 'approval'
              ? `Review ${formatEther(paymentIntent.amountPlanck)} ${paymentIntent.asset.symbol} for “${track.title}” in the confirmation request.`
              : 'Dotify checks your listening access separately from payment confirmation.',
          txHash,
          proofKind: supportProofKind,
          facts: buildSupportFacts(track, paymentIntent.asset, 'pending', accountState),
          technicalFacts: [
            ...buildSupportTechnicalFacts(track, paymentIntent.asset, 'pending'),
            ...(accountState?.detail ? [{ label: 'Account check', value: accountState.detail }] : [])
          ]
        });
      }
    });
    if (!currentAccount()) {
      showPaymentFeedback({
        tone: 'error',
        title: 'Account changed',
        message: 'Your payment reference is saved in this browser. Reconnect the original account and check access before paying again.',
        txHash: result.txHash,
        proofKind: supportProofKind
      });
      return;
    }
    if (
      readOnly &&
      !requestedApproval &&
      result.status === 'verified' &&
      result.txHash &&
      runtimeAdapterConfig.kind === 'product-cdm' &&
      isCurrentProductCdmObservation(observation)
    ) {
      recordPaymentRecovery({
        recoveredTxHash: result.txHash,
        runtimeAddress: paymentIntent.runtimeAddress,
        contentHash: paymentIntent.contentHash,
        listenerAddress: listenerEvmAddress!,
        chainId: PRODUCT_DEVNET_EVM_CHAIN_ID,
        hasPaid: true,
        canAccess: true,
        timestamp: Date.now()
      });
    }
    if (
      !readOnly &&
      requestedApproval &&
      result.verification &&
      runtimeAdapterConfig.kind === 'product-cdm' &&
      result.txHash &&
      isCurrentProductCdmObservation(observation)
    ) {
      publishProductCdmPaymentSmokeMetric(
        buildProductCdmPaymentSmokeMetric({
          verification: result.verification,
          txHash: result.txHash,
          runtimeAddress: paymentIntent.runtimeAddress,
          contentHash: paymentIntent.contentHash,
          listenerAddress: listenerEvmAddress!,
          amountPlanck: result.amountPlanck ?? paymentIntent.amountPlanck
        })
      );
    }
    if (result.failureKind === 'terms-unconfirmed') {
      showPaymentFeedback({
        tone: 'error',
        title: 'Review listening access',
        message: 'The current price or access settings could not be confirmed. Reopen this track to check the latest terms. No payment was sent.'
      });
      return;
    }
    const receiptTrack = result.amountPlanck === undefined ? track : { ...track, pricePlanck: result.amountPlanck };
    const receiptAsset = { ...paymentIntent.asset, symbol: result.assetSymbol ?? paymentIntent.asset.symbol };
    if (result.status === 'verified' || result.verification?.readback?.hasPaid || result.hasPaid) {
      setCatalogPaidAccessByTrackId(previous => ({ ...previous, [track.id]: true }));
    }
    if (result.status === 'verified' || result.status === 'existing-access') {
      // Automatic playback continues the original operation, including when
      // it began without a capture. A fresh selection uses the active capture.
      const selectTrack = selectTrackWithObservation.bind(null, observation);
      setCatalogAccessByTrackId(previous => ({ ...previous, [track.id]: true }));
      showPaymentFeedback(
        result.status === 'verified'
          ? {
              ...buildClassicAccessVerifiedFeedback(receiptTrack, result.txHash, receiptAsset),
              proofKind: supportProofKind,
              facts: buildSupportFacts(receiptTrack, receiptAsset, 'confirmed'),
              technicalFacts: [
                ...buildSupportTechnicalFacts(receiptTrack, receiptAsset, 'confirmed'),
                ...(result.historyWarning ? [{ label: 'Payment history', value: result.historyWarning }] : [])
              ]
            }
          : { tone: 'success', title: 'Listening access available', message: 'This account can already listen. No payment was sent.' }
      );
      if (shouldRestoreUnlockedTrack()) {
        navigateToView('player');
        await selectTrack(track, socketEmit, setLocalStreamReady, closeHostPeers, false, {
          forRoomCapture: playback?.forRoomCapture,
          currentAudience: playback?.current,
          onPreparationFailure() {
            if (
              (playback && !playback.current()) ||
              !currentAccount() ||
              selectedTrackIdRef.current !== track.id ||
              preparationIdentityRef.current !== preparationIdentity
            )
              return;
            setTransactionFeedback(current =>
              current?.operationId === operationId && current.tone === 'success'
                ? {
                    ...current,
                    tone: 'error',
                    title: 'Playback unavailable',
                    message:
                      result.status === 'verified'
                        ? 'Payment confirmed. Playback couldn’t start. You won’t need to pay again.'
                        : 'Playback couldn’t start. No payment was sent.'
                  }
                : current
            );
          }
        });
      }
      return;
    }
    const recoverable = result.status === 'unverified' || result.status === 'uncertain';
    const retryApproval = result.failureKind === 'approval-expired';
    showPaymentFeedback({
      tone: 'error',
      title:
        result.status === 'canceled'
          ? 'Access payment canceled'
          : retryApproval
            ? 'Confirmation request expired'
            : result.failureKind === 'funding-required'
              ? `Add ${receiptAsset.symbol} to continue`
              : result.status === 'unverified'
                ? 'Listening access not verified'
                : result.status === 'uncertain'
                  ? 'Payment status needs checking'
                  : 'Access payment could not start',
      message:
        result.status === 'uncertain'
          ? 'Confirmation was interrupted. Your payment may still complete. Check access here and your account activity in Polkadot App or your wallet before paying again.'
          : result.message || 'Listening is not available yet.',
      txHash: result.txHash,
      proofKind: supportProofKind,
      facts: buildSupportFacts(receiptTrack, receiptAsset, recoverable ? 'included-unverified' : result.status === 'canceled' ? 'canceled' : 'failed'),
      technicalFacts: [
        ...buildSupportTechnicalFacts(receiptTrack, receiptAsset, recoverable ? 'included-unverified' : result.status === 'canceled' ? 'canceled' : 'failed'),
        ...(result.errorDetail ? [{ label: 'Payment error', value: result.errorDetail }] : [])
      ],
      recoveryAction:
        recoverable || retryApproval
          ? {
              label: retryApproval ? 'Try payment again' : 'Check access again',
              run: () => {
                if (!currentAccount()) {
                  setTransactionFeedback({
                    tone: 'error',
                    title: 'Account changed',
                    message: 'Reconnect the account used for this payment before checking its access.'
                  });
                  return;
                }
                void payForTrackAccess(track, socketEmit, setLocalStreamReady, closeHostPeers, !retryApproval, playback, selectedAtStart);
              }
            }
          : undefined
    });
  }

  async function fetchRuntimeCatalog(
    reader: RuntimeReadPort,
    artistAddress: `0x${string}`,
    runtimeAddress: `0x${string}`,
    confirming = false
  ): Promise<RegistryCatalogTrack[]> {
    const snapshots = await reader.listRuntimeTracks(runtimeAddress);
    const tracks = snapshots.map((snapshot: RuntimeTrackSnapshot): RegistryCatalogTrack => {
      const { hash, record: track } = snapshot;
      if (track.artist?.toLowerCase() !== artistAddress.toLowerCase()) throw new Error('The release artist does not match the registered account.');
      if (confirming && !validRegistrationTerms(track)) throw new Error('The registered listening terms could not be verified.');
      const encrypted = isEncryptedAudioRef(track.audioRef);
      const localUrl = resolveAudioAssetRef(track.audioRef);

      return {
        id: `${runtimeAddress}:${hash}`,
        hash,
        title: track.title,
        artist: track.artistName,
        artistAddress: track.artist,
        audioRef: track.audioRef,
        imageRef: track.imageRef,
        priceDot: formatEther(track.pricePlanck),
        pricePlanck: track.pricePlanck,
        localUrl,
        description: track.description,
        bulletinRef: track.metadataRef.startsWith('paseo-bulletin:') ? track.metadataRef : '',
        metadataRef: track.metadataRef,
        artistContractRef: track.artistContractRef,
        royaltyBps: Number(track.royaltyBps),
        txHash: undefined,
        durationLabel: 'ready',
        accessMode: decodeAccessMode(Number(track.accessMode)),
        active: track.active,
        source: 'artist' as const,
        royaltySplits: snapshot.royaltySplits.map((split, splitIndex) => ({
          label: splitIndex === 0 ? 'Primary recipient' : `Split ${splitIndex + 1}`,
          ...split
        })),
        personhoodLevel: decodePersonhood(Number(track.requiredPersonhood)),
        zone: 'Registry',
        encrypted,
        registeredAtBlock: Number(track.registeredAtBlock)
      };
    });

    return tracks;
  }

  function commitCatalog(
    allTracks: CatalogTrack[],
    preferredTrackHash: `0x${string}` | undefined,
    status: string,
    authoritative = false,
    preserveSelection = false
  ): CatalogTrack[] {
    const normalizedTracks = allTracks.map(normalizeCatalogTrackDisplay);
    const nextCatalog = normalizedTracks.filter(track => track.active !== false);
    setAllCatalogTracks(normalizedTracks);
    // A background publication read never chooses a song, even if a fresh
    // snapshot no longer lists the one already playing.
    if (!preserveSelection) setSelectedTrackId(previous => selectionAfterRefresh(nextCatalog, previous, preferredTrackHash));
    setCatalogStatus(status);
    setCatalogIsAuthoritative(authoritative);
    return nextCatalog;
  }

  // Read only the exact artist record after a write or an unexpected denial.
  // Never reselect another release (including one with the same audio hash).
  async function refreshReleasePolicy(track: CatalogTrack, inspection = false): Promise<CatalogTrack[]> {
    const attempt = Symbol();
    policyReads.current.set(track.id, attempt);
    const reader =
      import.meta.env.DEV && isArtistPublishE2eTrack(track)
        ? artistPolicyFixture(track)
        : import.meta.env.DEV && isClassicUnlockE2e && track.id === E2E_CLASSIC_TRACK.id
          ? classicPolicyFixture
          : runtimeReader;
    const verified = await readReleasePolicy(reader, track);
    if (policyReads.current.get(track.id) !== attempt) return [];
    policyReads.current.delete(track.id);
    if (!verified) return [];
    const previous = currentTracks.current.find(item => item.id === track.id);
    if (!previous || previous.hash !== verified.hash || previous.artistAddress?.toLowerCase() !== verified.artistAddress?.toLowerCase()) return [];
    const unchanged = sameReleasePolicy(previous, verified);
    // Inspecting an offer must not steal an active source. A conflicting
    // policy on the current work stays unconfirmed until a playback check.
    if (inspection && !unchanged && selectedTrackIdRef.current === track.id && (audioSourceRef.current || activeTrackSelectionRef.current?.pending)) return [];
    if (usesCatalogApi) setFreshTerms(current => (current === true || current.has(verified.id) ? current : new Set([...current, verified.id])));
    if (unchanged) return [verified];
    confirmedPolicies.current.set(track.id, verified);
    const release = releaseIdentityFromTrack(track);
    if (release) invalidatePreparedTrack({ contentHash: track.hash, release });
    setAccessGate(gate => (gate?.track.id === track.id ? null : gate));
    if (selectedTrackIdRef.current === track.id) {
      if (activeTrackSelectionRef.current?.source === track.id) clearPlayback();
      setTrackInfo(info =>
        info?.hash === track.hash && info.runtimeAddress?.toLowerCase() === runtimeAddressFromTrackId(track)?.toLowerCase()
          ? { ...info, accessMode: verified.accessMode, priceDot: verified.priceDot, personhoodLevel: verified.personhoodLevel }
          : info
      );
    }
    setAllCatalogTracks(current => current.map(item => withReleasePolicy(item, verified)));
    return [verified];
  }

  async function refreshCatalogFromRegistry(preferredTrackHash?: `0x${string}`, options: CatalogRefreshOptions = {}) {
    if (options.confirmRelease) return refreshReleasePolicy(options.confirmRelease);
    const request = ++catalogRevision.current;
    const superseded = () => request !== catalogRevision.current;
    if (pilot)
      return options.confirmPublication ? [] : commitCatalog(demoTracks(pilot), preferredTrackHash, 'Listening rehearsal · simulated CASH and synthetic audio');
    setCatalogIsAuthoritative(false);
    if (isClassicUnlockE2e || isArtistPublishE2e || isRoomJoinE2e) {
      const records = getDeterministicE2eCatalogTracks();
      const nextCatalog = records.map(normalizeCatalogTrackDisplay);
      setAllCatalogTracks(nextCatalog);
      if (!options.confirmPublication) setSelectedTrackId(previous => selectionAfterRefresh(nextCatalog, previous, preferredTrackHash));
      setCatalogAccessByTrackId(
        Object.fromEntries(
          nextCatalog.map(track => [
            track.id,
            track.id === E2E_CLASSIC_TRACK.id
              ? classicUnlockE2eHasAccess(listenerEvmAddress)
              : Boolean(listenerEvmAddress && track.artistAddress?.toLowerCase() === listenerEvmAddress.toLowerCase())
          ])
        )
      );
      setCatalogPaidAccessByTrackId(
        Object.fromEntries(nextCatalog.map(track => [track.id, track.id === E2E_CLASSIC_TRACK.id && classicUnlockE2eHasPaid(listenerEvmAddress)]))
      );
      setCatalogStatus(
        nextCatalog.length > 0 ? `Loaded ${nextCatalog.length} deterministic e2e track${nextCatalog.length === 1 ? '' : 's'}` : 'No e2e tracks registered yet'
      );
      setCatalogIsAuthoritative(true);
      // The local rehearsal stores its amounts as decimal strings in JSON.
      if (options.confirmPublication)
        return records.map(track => (isArtistPublishE2eTrack(track) ? { ...track, pricePlanck: dotToPlanck(track.priceDot) } : track));
      return nextCatalog;
    }

    if (usesCatalogApi) {
      setFreshTerms(new Set());
      if (allCatalogTracks.length === 0) setCatalogStatus('Loading registry catalog');
      try {
        const response = await fetchCatalog({
          includeInactive: true,
          limit: 100,
          fresh: options.fresh,
          allPages: options.fresh,
          ...(options.confirmPublication && { storage: null })
        });
        if (superseded()) return [];
        const authoritative = isAuthoritativeCatalogResponse(response);
        if (
          options.confirmPublication &&
          (!authoritative || response.meta.state !== 'fresh' || response.items.some(item => typeof item.priceWei !== 'string' || !/^\d+$/.test(item.priceWei)))
        ) {
          setCatalogStatus(catalogLoadFailureStatus(null));
          return [];
        }
        // An edge may still serve the pre-write policy. Recheck only conflicts
        // until indexing catches up, leaving normal browsing at one request.
        const snapshot = new Map(confirmedPolicies.current);
        const records = response.items.map(catalogApiRecord);
        const { tracks: apiTracks, unconfirmed } = await reconcilePolicies(records.map(catalogRecordForDisplay), snapshot, runtimeReader);
        if (superseded()) return [];
        for (const [index, track] of apiTracks.entries()) {
          const latest = confirmedPolicies.current.get(track.id);
          if (!latest) continue;
          if (snapshot.get(track.id) !== latest) {
            apiTracks[index] = withReleasePolicy(track, latest);
            unconfirmed.delete(track.id);
          } else confirmedPolicies.current.set(track.id, track);
        }
        const usesApiResponse = response.meta.cacheAvailable || allCatalogTracks.length === 0;
        const allTracks = usesApiResponse ? apiTracks : currentTracks.current;
        const freshPage = usesApiResponse && response.meta.state === 'fresh';
        setFreshTerms(
          freshPage ? (unconfirmed.size ? new Set(apiTracks.filter(track => !unconfirmed.has(track.id)).map(track => track.id)) : true) : new Set()
        );
        const visible = commitCatalog(
          allTracks,
          preferredTrackHash,
          catalogApiStatus(response.meta, allTracks.filter(track => track.active !== false).length),
          usesApiResponse && authoritative,
          Boolean(options.confirmPublication)
        );
        if (!options.confirmPublication) return visible;
        return publicationRecords(records, apiTracks, unconfirmed);
      } catch (catalogError) {
        if (superseded()) return [];
        console.warn('Failed to load catalog API', catalogError);
        setCatalogStatus(allCatalogTracks.length > 0 ? 'Showing saved catalog while the catalog API reconnects' : catalogLoadFailureStatus(catalogError));
        return options.confirmPublication ? [] : catalogTracks;
      }
    }

    // Preserve the last browsing list and the mounted player if a background
    // confirmation cannot read the full directory. It has no new evidence.
    function unavailable(status: string, empty = false) {
      if (!options.confirmPublication) {
        setAllCatalogTracks([]);
        setSelectedTrackId('');
        setCatalogIsAuthoritative(empty);
      }
      setCatalogStatus(status);
      return [];
    }

    if (!directoryAddress) return unavailable('Registry directory not configured');
    setCatalogStatus('Loading registry catalog');

    try {
      const directoryExists = await runtimeReader.ensureContract(directoryAddress);
      if (superseded()) return [];
      if (!directoryExists) return unavailable('Registry directory unavailable');

      const artistCount = await runtimeReader.getArtistCount(directoryAddress);

      if (superseded()) return [];
      if (artistCount === 0n) return unavailable('No tracks registered on this directory yet', true);

      const snapshot = new Map(confirmedPolicies.current);
      const entries = await runtimeReader.listArtistRuntimes(directoryAddress, artistCount);
      if (superseded()) return [];
      const target = options.confirmPublication;
      const directoryComplete = BigInt(entries.length) === artistCount;
      let targetIndex = -1;
      if (target) {
        const owner = target.account.toLowerCase();
        const runtime = target.runtime.toLowerCase();
        targetIndex = entries.findIndex(entry => entry.artist.toLowerCase() === owner && entry.runtime.toLowerCase() === runtime);
        const conflict = entries.some((entry, i) => i !== targetIndex && (entry.artist.toLowerCase() === owner || entry.runtime.toLowerCase() === runtime));
        if (!directoryComplete || targetIndex < 0 || conflict) return unavailable(catalogLoadFailureStatus(null));
      }
      const runtimeCatalogs = await Promise.all(
        entries.map(async entry => {
          try {
            return { tracks: await fetchRuntimeCatalog(runtimeReader, entry.artist, entry.runtime, Boolean(target)), complete: true };
          } catch (runtimeError) {
            console.warn(`Failed to load runtime catalog for ${entry.runtime}`, runtimeError);
            return { tracks: [], complete: false };
          }
        })
      );
      if (superseded()) return [];
      const complete = directoryComplete && runtimeCatalogs.every(result => result.complete);
      // An unreadable second artist must not block confirmation of the
      // requested artist. A partial read cannot replace the shared list.
      if (target && !runtimeCatalogs[targetIndex].complete) return unavailable(catalogLoadFailureStatus(null));
      const records = (target && !complete ? [runtimeCatalogs[targetIndex]] : runtimeCatalogs)
        .flatMap(result => result.tracks)
        .sort((left, right) => {
          if (left.registeredAtBlock !== right.registeredAtBlock) {
            return right.registeredAtBlock - left.registeredAtBlock;
          }
          return left.title.localeCompare(right.title);
        });
      const allTracks = records.map(record => {
        const track = catalogRecordForDisplay(record);
        const latest = confirmedPolicies.current.get(track.id);
        return latest && snapshot.get(track.id) !== latest ? withReleasePolicy(track, latest) : track;
      });
      if (target && !complete) {
        const verified = publicationRecords(records, allTracks);
        // Keep the new track discoverable in Studio and Music without
        // dropping another artist’s rows or changing the active player.
        const ids = new Set(verified.map(track => track.id.toLowerCase()));
        if (ids.size !== verified.length) return unavailable(catalogLoadFailureStatus(null));
        const additions = allTracks.filter(track => ids.has(track.id.toLowerCase()));
        if (additions.length) {
          setAllCatalogTracks(previous => [...additions, ...previous.filter(track => !ids.has(track.id.toLowerCase()))]);
        }
        setCatalogStatus(catalogLoadFailureStatus(null));
        return verified;
      }
      const nextCatalog = allTracks.filter(track => track.active !== false);

      const visible = commitCatalog(
        allTracks,
        preferredTrackHash,
        nextCatalog.length > 0
          ? `Loaded ${nextCatalog.length} registered track${nextCatalog.length > 1 ? 's' : ''}`
          : 'No tracks registered on this directory yet',
        complete,
        Boolean(target)
      );
      if (!options.confirmPublication) return visible;
      return publicationRecords(records, allTracks);
    } catch (catalogError) {
      if (superseded()) return [];
      console.warn('Failed to load registry catalog', catalogError);
      return unavailable(catalogLoadFailureStatus(catalogError));
    }
  }

  const preparationSigner = connectedWallet?.keyRequestSigner;
  const preparationIdentity = `${connectedWallet?.method}:${listenerEvmAddress?.toLowerCase()}:${connectedWallet?.chainId}:${ethRpcUrl}:${preparationSigner?.signatureScheme}:${preparationSigner?.signatureScheme === 'product-sr25519-v1' ? preparationSigner.productPublicKey : ''}`;
  const preparationLifetime = useRef(new AbortController());
  const preparationIdentityRef = useRef(preparationIdentity);
  useLayoutEffect(() => {
    const identityChanged = preparationIdentityRef.current !== preparationIdentity;
    preparationIdentityRef.current = preparationIdentity;
    standbyAudio.clear();
    if (identityChanged) {
      policyReads.current.clear();
      // Receipts belong to the previous listener even if no audio is open.
      // Retire both indications before painting the next account's collection.
      setCatalogAccessByTrackId({});
      setCatalogPaidAccessByTrackId({});
      if (listenerEvmAddress) setAccessGate(null);
      // Prepared grants are cleared by WalletProvider. A URL/decoder already
      // opened by the old account must end too, before a late key can attach.
      const selection = activeTrackSelectionRef.current;
      if (selection?.requiresAccount && (selection.pending || audioSourceRef.current)) {
        if (localAudioRef.current) retireHostAudio(localAudioRef.current);
        clearObjectUrls(); // Aborts the producer, retires decoded URLs and standby.
        setResolvedAudioSource(null);
        setAudioRecovery(null);
        setAudioStartupStatus(null);
        setAccessGate(null);
        setPlaybackFailure(
          artistReleaseIds.has(selection.source) ? null : { trackId: selection.source, kind: listenerEvmAddress ? 'account-changed' : 'account-required' }
        );
      } else if (listenerEvmAddress) {
        setPlaybackFailure(previous => {
          if (previous && artistReleaseIds.has(previous.trackId)) return null;
          return previous?.kind === 'account-required' ? { ...previous, kind: 'account-changed' } : previous;
        });
      }
    }
    const lifetime = new AbortController();
    preparationLifetime.current = lifetime;
    return () => {
      lifetime.abort();
      roomAudioPreparation.cancel();
      standbyAudio.clear();
    };
    // Identity primitives own this lifetime; profile labels and render closures do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preparationIdentity, standbyAudio, roomAudioPreparation]);

  async function prepareQueuedContentKeys(tracks: CatalogTrack[], signal: AbortSignal, purpose: KeyRequestPurpose = 'individual') {
    if (
      !connectedWallet ||
      (!connectedWallet.keyRequestSigner && !connectedWallet.createEvmClient) ||
      signal.aborted ||
      preparationIdentityRef.current !== preparationIdentity
    )
      return;
    const lifetime = preparationLifetime.current;
    const candidates = tracks
      .filter(track => track.active !== false)
      .flatMap(track => {
        const release = releaseIdentityFromTrack(track);
        return release ? [{ contentHash: track.hash, release }] : [];
      })
      .slice(0, 5);
    if (!candidates.length) return;
    const walletClient = connectedWallet.keyRequestSigner ? undefined : await getActiveWalletClient();
    if (signal.aborted || lifetime.signal.aborted) return;
    await prepareContentKeys({
      ...(connectedWallet.keyRequestSigner ? { signer: connectedWallet.keyRequestSigner } : { walletClient }),
      chainId: walletClient?.chain?.id ?? PRODUCT_DEVNET_EVM_CHAIN_ID,
      purpose,
      tracks: candidates,
      signal: AbortSignal.any([signal, lifetime.signal])
    });
  }

  function standbyIdentity(track: CatalogTrack, purpose: KeyRequestPurpose = 'individual') {
    return JSON.stringify([
      preparationIdentityRef.current,
      purpose,
      track.source,
      track.encrypted,
      track.id,
      track.hash,
      track.artistAddress?.toLowerCase(),
      track.audioRef,
      track.localUrl,
      track.active,
      track.priceDot,
      track.personhoodLevel,
      track.accessMode
    ]);
  }

  async function prepareNextPlayback(track: CatalogTrack, signal: AbortSignal) {
    const identity = standbyIdentity(track);
    const current = () => !signal.aborted && standbyIdentity(track) === identity;
    if (!current() || track.active === false || (!track.encrypted && !track.localUrl)) return;
    // Do not expose even a paused media URL before its runtime policy passes.
    // These sources use the authoritative check on explicit selection instead.
    if (!track.encrypted && isPolicyManagedTrack(track)) return;
    if (track.encrypted && !streamingMediaSource()) return;
    const expires = Date.now() + 30_000;
    let key: Uint8Array | null = null;
    if (track.encrypted) {
      if (track.accessMode === 'free') key = await resolveFreeContentKey(track.hash, releaseIdentityFromTrack(track));
      else {
        await prepareQueuedContentKeys([track], signal);
        const grant = readPreparedContentKey(track.hash, releaseIdentityFromTrack(track), 'individual');
        if (grant?.access === 'allowed') key = hexToBytes(grant.contentKey);
      }
      if (!key || !current()) return;
    }
    await standbyAudio.prepare(identity, expires, signal, (owner, audio) =>
      track.encrypted
        ? prepareStreamingAudio(
            track.audioRef,
            track.hash,
            track.accessMode,
            releaseIdentityFromTrack(track),
            owner,
            () => !owner.aborted && standbyIdentity(track) === identity,
            { key: key!, audio: () => audio, speculative: true }
          )
        : Promise.resolve(track.localUrl!)
    );
  }

  function clearObjectUrls() {
    standbyAudio.clear();
    abortActiveTrackSelection();
    for (const url of objectUrlsRef.current.values()) {
      forgetAudioGain(url);
      URL.revokeObjectURL(url);
    }
    objectUrlsRef.current.clear();
    mseObjectUrlsRef.current.clear();
    resolvedAudioSourcesRef.current.clear();
  }

  return {
    resolveArtistForDonation: (track: CatalogTrack) =>
      isClassicUnlockE2e && track.id === E2E_CLASSIC_TRACK.id
        ? Promise.resolve({ name: track.artist, recipient: E2E_CLASSIC_TRACK.artistAddress!, releaseTitle: track.title })
        : resolveDonationArtist(track, runtimeReader),
    prepareQueuedContentKeys,
    currentRoomSource,
    prepareCurrentTrackForRoom,
    prepareNextPlayback,
    cancelNextPlayback: () => standbyAudio.clear(),
    adoptPreparedAudio: (url: string | null) => standbyAudio.adopt(url),
    // State
    catalogTracks,
    allCatalogTracks,
    artistReleaseIds,
    catalogStatus,
    catalogIsAuthoritative,
    freshTerms: usesCatalogApi ? freshTerms : (true as const),
    // Read only this release. A full catalog refresh can reselect the first
    // available track if the playing release disappears in the meantime.
    inspectTerms: (track: CatalogTrack) =>
      Promise.all([
        track.accessMode === 'classic' && nativeRuntimePaymentAsset === DOTIFY_FALLBACK_NATIVE_RUNTIME_ASSET ? refreshPaymentAsset() : undefined,
        usesCatalogApi ? refreshReleasePolicy(track, true) : undefined
      ]),
    selectedTrackId,
    setSelectedTrackId,
    catalogAccessByTrackId,
    setCatalogAccessByTrackId,
    catalogPaidAccessByTrackId,
    setCatalogPaidAccessByTrackId,
    nativeRuntimePaymentAsset,
    usesCatalogApi,
    audioSource,
    audioSourceGeneration,
    audioContinuation,
    audioRecovery,
    audioStartupAttemptId,
    trackSelectionPending,
    audioSourcePending,
    settleTrackSelectionMedia,
    setAudioSource: (source: string | null) => setResolvedAudioSource(source, true),
    audioStartupStatus,
    playbackFailure,
    trackInfo,
    setTrackInfo,
    coverSource,
    playerState,
    setPlayerState,
    accessGate,
    setAccessGate,
    fileHash,
    // Refs
    objectUrlsRef,
    resolvedAudioSourcesRef,
    localAudioRef,
    // Functions
    selectTrack: (...args: Parameters<typeof openTrack>) => selectTrackWithObservation(startProductCdmObservation(), ...args),
    openTrack,
    prefetchTrackAudio,
    checkTrackAccess,
    checkTrackPaidAccess,
    buildAccessGateInfo,
    payForTrackAccess,
    prepareStreamingAudio,
    refreshCatalogFromRegistry,
    fetchRuntimeCatalog,
    clearObjectUrls,
    cancelPlaybackPreparation,
    clearPlayback
  };
}
