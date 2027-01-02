import { PublicationCapacityError } from '../features/uploads/publicationCapacity';
import type { RuntimeWritePort } from '../features/runtime/runtimePorts';
import { decodeAccessMode, decodePersonhood, encodeAccessMode, encodeRequiredPersonhood } from '../features/runtime/accessEncoding';
import type { Chain } from 'viem';
import { createWalletClient, formatEther, parseEther, http } from 'viem';
import type { ConnectedWallet } from '../hooks/useWallet';
import type { AccessMode, CatalogTrack, PersonhoodLevel } from '../shared/types';

export const isArtistPublishE2e = import.meta.env.VITE_E2E_ARTIST_PUBLISH === 'true';

// SPA navigation removes fixture query parameters when opening /artists.
// Keep the explicitly selected fixture active for this document, just like the
// mock wallet initialized from that URL. A fresh document starts a new context.
const initiallyRequested = isArtistPublishE2e && typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('e2eArtist');

export type ArtistPublishE2eScenario =
  | 'happy'
  | 'missing-wallet'
  | 'network-mismatch'
  | 'storage-check'
  | 'storage-removal'
  | 'upload-failure'
  | 'animated-cover'
  | 'transaction-failure'
  | 'transaction-timeout'
  | 'catalog-long-delay'
  | 'catalog-delay'
  | 'catalog-hash-collision';

export const E2E_ARTIST_CHAIN_ID = 420420417;
export const E2E_ARTIST_ADDRESS = '0x000000000000000000000000000000000000a711' as const;
export const E2E_ARTIST_RUNTIME = '0x000000000000000000000000000000000000a712' as const;
export const E2E_ARTIST_COLLISION_RUNTIME = '0x000000000000000000000000000000000000b712' as const;
export const E2E_ARTIST_PROFILE_TX_HASH = '0xa711000000000000000000000000000000000000000000000000000000000001' as const;
export const E2E_ARTIST_RELEASE_TX_HASH = '0xa711000000000000000000000000000000000000000000000000000000000002' as const;
export const E2E_ARTIST_COVER_DATA_URL =
  'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20viewBox%3D%220%200%20640%20640%22%3E%3Crect%20width%3D%22640%22%20height%3D%22640%22%20fill%3D%22%23050D1A%22/%3E%3Ccircle%20cx%3D%22194%22%20cy%3D%22218%22%20r%3D%22208%22%20fill%3D%22%2300E5A0%22%20opacity%3D%22.62%22/%3E%3Ccircle%20cx%3D%22470%22%20cy%3D%22438%22%20r%3D%22224%22%20fill%3D%22%23E6007A%22%20opacity%3D%22.42%22/%3E%3C/svg%3E';

const STORAGE_KEY = 'dotify:e2e:artist-publish';

export type ArtistPublishE2eState = {
  runtimeCreated: boolean;
  uploadRequests: {
    audio: number;
    cover: number;
    metadata: number;
  };
  uploadFailures: number;
  registerArtistTransactions: number;
  registerTrackTransactions: number;
  transactionFailures: number;
  devAccountFallbackUsed: boolean;
  tracks: CatalogTrack[];
};

type ArtistPublishTrackInput = {
  artistAddress: `0x${string}`;
  runtimeAddress: `0x${string}`;
  hash: `0x${string}`;
  title: string;
  artistName: string;
  description: string;
  accessMode: AccessMode;
  priceDot: string;
  personhoodLevel: PersonhoodLevel;
  royaltyBps: number;
  audioCID: string;
  imageRef: string;
  metadataCID: string;
};

declare global {
  interface Window {
    __DOTIFY_E2E_ARTIST_PUBLISH__?: ArtistPublishE2eState;
  }
}

function defaultState(): ArtistPublishE2eState {
  return {
    runtimeCreated: false,
    uploadRequests: {
      audio: 0,
      cover: 0,
      metadata: 0
    },
    uploadFailures: 0,
    registerArtistTransactions: 0,
    registerTrackTransactions: 0,
    transactionFailures: 0,
    devAccountFallbackUsed: false,
    tracks: []
  };
}

function parseState(raw: string | null): ArtistPublishE2eState {
  if (!raw) return defaultState();
  try {
    return { ...defaultState(), ...(JSON.parse(raw) as Partial<ArtistPublishE2eState>) };
  } catch {
    return defaultState();
  }
}

function persistArtistPublishE2eState(state: ArtistPublishE2eState) {
  if (typeof window === 'undefined') return;
  window.__DOTIFY_E2E_ARTIST_PUBLISH__ = state;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function getArtistPublishE2eScenario(): ArtistPublishE2eScenario {
  if (!isArtistPublishE2e || typeof window === 'undefined') return 'happy';
  const requested = new URLSearchParams(window.location.search).get('e2eArtist');
  if (
    requested === 'missing-wallet' ||
    requested === 'network-mismatch' ||
    requested === 'storage-check' ||
    requested === 'storage-removal' ||
    requested === 'upload-failure' ||
    requested === 'animated-cover' ||
    requested === 'transaction-failure' ||
    requested === 'transaction-timeout' ||
    requested === 'catalog-long-delay' ||
    requested === 'catalog-delay' ||
    requested === 'catalog-hash-collision' ||
    requested === 'happy'
  ) {
    return requested;
  }
  return 'happy';
}

export function getArtistPublishE2eState(): ArtistPublishE2eState {
  if (typeof window === 'undefined') return defaultState();
  if (!window.__DOTIFY_E2E_ARTIST_PUBLISH__) {
    window.__DOTIFY_E2E_ARTIST_PUBLISH__ = parseState(window.localStorage.getItem(STORAGE_KEY));
  }
  return window.__DOTIFY_E2E_ARTIST_PUBLISH__;
}

export function resetArtistPublishE2eState() {
  if (typeof window === 'undefined') return;
  persistArtistPublishE2eState(defaultState());
}

export function isArtistPublishE2eScenarioRequested() {
  if (!isArtistPublishE2e || typeof window === 'undefined') return false;
  return initiallyRequested || new URLSearchParams(window.location.search).has('e2eArtist');
}

export function shouldAutoConnectArtistPublishE2eWallet() {
  return isArtistPublishE2e && getArtistPublishE2eScenario() !== 'missing-wallet';
}

export function createArtistPublishE2eWallet(): ConnectedWallet {
  const scenario = getArtistPublishE2eScenario();
  const chainId = scenario === 'network-mismatch' ? 1 : E2E_ARTIST_CHAIN_ID;

  return {
    method: 'extension',
    label: 'Demo wallet',
    evmAddress: E2E_ARTIST_ADDRESS,
    chainId,
    createEvmClient: (chain: Chain, rpcUrl: string) =>
      createWalletClient({
        account: E2E_ARTIST_ADDRESS,
        chain,
        transport: http(rpcUrl)
      })
  };
}

export function getArtistPublishE2eNetworkError(wallet: ConnectedWallet | null) {
  if (!isArtistPublishE2e || !wallet?.chainId || wallet.chainId === E2E_ARTIST_CHAIN_ID) return null;
  return `Switch your wallet to chain ${E2E_ARTIST_CHAIN_ID}. Your wallet is currently on chain ${wallet.chainId}.`;
}

export function markArtistPublishRuntimeCreated() {
  const state = getArtistPublishE2eState();
  state.runtimeCreated = true;
  state.registerArtistTransactions += 1;
  persistArtistPublishE2eState(state);
}

export function recordArtistPublishUpload(kind: keyof ArtistPublishE2eState['uploadRequests']) {
  const state = getArtistPublishE2eState();
  state.uploadRequests[kind] += 1;
  persistArtistPublishE2eState(state);
}

export function recordArtistPublishUploadFailure() {
  const state = getArtistPublishE2eState();
  state.uploadFailures += 1;
  persistArtistPublishE2eState(state);
}

export function getArtistPublishE2eCid(kind: keyof ArtistPublishE2eState['uploadRequests'], file?: File) {
  if (kind === 'audio' && getArtistPublishE2eScenario() === 'storage-check' && !getArtistPublishE2eState().uploadFailures) {
    recordArtistPublishUploadFailure();
    throw new PublicationCapacityError({ kind: 'preflight-unavailable' });
  }
  recordArtistPublishUpload(kind);
  if (kind === 'cover' && getArtistPublishE2eScenario() === 'animated-cover' && file?.name === 'two-frames.gif') {
    recordArtistPublishUploadFailure();
    throw new Error('Animated covers are not supported. Save the frame you want to share as a still image.');
  }
  return `e2e-artist-${kind}-cid`;
}

export function recordArtistPublishTransactionFailure() {
  const state = getArtistPublishE2eState();
  state.transactionFailures += 1;
  persistArtistPublishE2eState(state);
}

export function recordArtistPublishTrackRegistration() {
  const state = getArtistPublishE2eState();
  state.registerTrackTransactions += 1;
  persistArtistPublishE2eState(state);
}

export function createArtistPublishE2eTrack(input: ArtistPublishTrackInput): CatalogTrack {
  return {
    id: `${input.runtimeAddress}:${input.hash}`,
    zone: 'Studio',
    title: input.title.trim() || 'Untitled',
    artist: input.artistName.trim() || 'Unknown artist',
    artistAddress: input.artistAddress,
    audioRef: input.audioCID ? `dotify:enc:v3:key-v2:ipfs://${input.audioCID}` : `dotify:local:${input.hash}`,
    // Keep uploaded artwork local during browser checks. Pass the real
    // generated-cover registration through to the catalog unchanged.
    imageRef: input.imageRef.startsWith('ipfs://') ? E2E_ARTIST_COVER_DATA_URL : input.imageRef,
    priceDot: input.accessMode === 'classic' ? input.priceDot : '0',
    duration: 42,
    hash: input.hash,
    description: input.description.trim(),
    bulletinRef: '',
    metadataRef: `ipfs://${input.metadataCID}`,
    artistContractRef: `dotify:self-certified:${input.hash}`,
    royaltyBps: input.royaltyBps,
    txHash: E2E_ARTIST_RELEASE_TX_HASH,
    durationLabel: '0:42',
    accessMode: input.accessMode,
    source: 'artist',
    royaltySplits: [
      {
        label: 'Primary recipient',
        recipient: input.artistAddress,
        bps: input.royaltyBps
      }
    ],
    personhoodLevel: input.personhoodLevel,
    encrypted: true,
    registeredAtBlock: 2
  };
}

export function publishArtistPublishE2eTrack(track: CatalogTrack, recordTransaction = true) {
  const state = getArtistPublishE2eState();
  if (recordTransaction) state.registerTrackTransactions += 1;
  state.tracks = [track, ...state.tracks.filter(existing => existing.hash.toLowerCase() !== track.hash.toLowerCase())];
  persistArtistPublishE2eState(state);
}

export function getArtistPublishE2eTracks() {
  return getArtistPublishE2eState().tracks;
}

// Precise marker for tracks minted by the artist-publish e2e flow. Their ids are
// `${E2E_ARTIST_RUNTIME}:${hash}`, so this never matches a real artist-source track
// — letting access guards short-circuit only on deterministic e2e fixtures.
export function isArtistPublishE2eTrack(track: Pick<CatalogTrack, 'id'>) {
  if (!isArtistPublishE2e) return false;
  return track.id.toLowerCase().startsWith(`${E2E_ARTIST_RUNTIME.toLowerCase()}:`);
}

// Separate the runtime answer from the initial catalog snapshot to exercise
// Studio's production record readback, including exact base units.
export function artistPolicyFixture(track: CatalogTrack) {
  function current() {
    const item = getArtistPublishE2eTracks().find(item => item.id === track.id);
    if (!import.meta.env.DEV || !item || !isArtistPublishE2eTrack(item)) throw new Error('Missing Studio fixture.');
    return item;
  }
  const writer: Pick<RuntimeWritePort, 'setAccessMode' | 'setReleaseActive' | 'waitForTransaction' | 'contributionConfirmationMode'> = {
    contributionConfirmationMode: 'evm-receipt',
    async setAccessMode(runtime, update) {
      if (`${runtime}:${update.contentHash}` !== track.id) throw new Error('Unexpected release');
      publishArtistPublishE2eTrack(
        {
          ...current(),
          accessMode: decodeAccessMode(update.accessMode),
          priceDot: formatEther(update.pricePlanck),
          personhoodLevel: decodePersonhood(update.requiredPersonhood)
        },
        false
      );
      return E2E_ARTIST_RELEASE_TX_HASH;
    },
    async setReleaseActive(runtime, hash, active) {
      if (`${runtime}:${hash}` !== track.id) throw new Error('Unexpected release');
      publishArtistPublishE2eTrack({ ...current(), active }, false);
      return E2E_ARTIST_RELEASE_TX_HASH;
    },
    async waitForTransaction() {}
  };
  return {
    writer,
    async readTrack() {
      const item = current();
      return {
        artist: item.artistAddress!,
        active: item.active !== false,
        accessMode: encodeAccessMode(item.accessMode),
        pricePlanck: parseEther(item.priceDot),
        requiredPersonhood: encodeRequiredPersonhood(item.accessMode, item.personhoodLevel)
      };
    }
  };
}
