import type { ProtectedAudioUpload } from '../features/uploads/preparedUpload';
import { parsePreparedRelease, PreparedReleaseRecoveryError } from '../features/artist-studio/preparedReleaseRecovery';
import { isBulletinMediaRoot } from '../features/catalog/streamingTransport';
import { parsePublicationCapacity, PublicationCapacityError } from '../features/uploads/publicationCapacity';
import { bulletinAssetUrl, fetchBulletinPublicAsset } from './bulletinPublicAssets';
import {
  AudioPreparationPending,
  readPreparationHandle,
  waitForAudioPreparation,
  type AudioPreparationPhase,
  type AudioPreparationProgress
} from '../features/uploads/streamingPreparation';
// ---------------------------------------------------------------------------
// Pinata / IPFS service — demo/local mode and production backend mode.
//
// Upload routing:
//   Production (VITE_DOTIFY_API_URL set) → all uploads go through the backend API.
//     - Audio:    POST /api/uploads/audio    (backend encrypts server-side)
//     - Cover:    POST /api/uploads/cover
//     - Metadata: POST /api/uploads/metadata
//
//   Demo/local (VITE_DOTIFY_API_URL absent, VITE_PINATA_JWT set) →
//     browser calls Pinata directly. For demos only.
//     Do NOT use an unrestricted Pinata JWT in production.
// ---------------------------------------------------------------------------

import { getArtistPublishE2eCid, getArtistPublishE2eScenario, isArtistPublishE2e, recordArtistPublishUploadFailure } from '../e2e/artistPublishMock';
import { contentKeyVersionForAudioRef, encryptedRefToCID, normalizeEncryptedAudioRef, streamingReference } from '../shared/utils/protectedAudio';
import { normalizeIpfsCid } from '../shared/utils/ipfsCid';
import { fetchThroughGateways } from './gatewayRace';
import { loadPublicArtwork } from './publicArtworkCache';
import { API_URL, GATEWAY, isRetiredGateway, PINATA_PUBLIC_GATEWAY, PUBLIC_GATEWAYS, READ_GATEWAYS } from './publicAssetGateways';
import { clearStoredSession, existingDotifySession, ensureDotifySession, ensureDotifySessionForSigner, type KeyRequestSigner } from './keyService';
import { getAddress, isAddress, type WalletClient } from 'viem';
import { parseReleaseEditorialMetadata } from '../features/catalog/releaseMetadata';
import type { ReleaseEditorialMetadata } from '../shared/types';

// Demo/local mode credentials — browser-side Pinata only.
// These env vars have no effect when API_URL is configured.
const JWT = import.meta.env.VITE_PINATA_JWT as string;

const PIN_FILE_URL = 'https://api.pinata.cloud/pinning/pinFileToIPFS';
const PIN_JSON_URL = 'https://api.pinata.cloud/pinning/pinJSONToIPFS';
const PIN_LIST_URL = 'https://api.pinata.cloud/data/pinList';

export type AccessMode = 'human-free' | 'classic' | 'free' | 'subscription';
export type PersonhoodLevel = 'DIM1' | 'DIM2';

export interface DotifyTrackManifest {
  schema: 'dotify.track.v2';
  createdAt: string;
  assets: {
    audioCID: string;
    coverCID: string;
    encrypted?: boolean; // audio bytes are AES-256-GCM encrypted before upload
    keyVersion?: string; // present for server-encrypted uploads that use release-bound derivation
    // previewCID existed for the retired 42% preview assets (ticket 18);
    // already-pinned manifests may still carry it, new manifests never do.
  };
  track: {
    contentHash: string;
    title: string;
    artistName: string;
    description: string;
    durationSeconds: number | null;
    accessMode: AccessMode;
    priceDot: string;
    requiredPersonhood: string;
    zone: string;
  };
  editorial: ReleaseEditorialMetadata;
  royalties: Array<{ recipient: string; bps: number }>;
  settlement: {
    target: 'evm';
    royaltyBps: number;
    pricePlanck: string;
  };
  evm?: {
    txHash: string;
    contractAddress: string;
  };
}

export async function fetchTrackManifest(metadataRef: string, options: GatewayReadOptions = {}): Promise<DotifyTrackManifest> {
  const response = await fetchAssetRef(metadataRef, options);
  if (!response.ok) throw new Error(`Release details could not be read (${response.status}).`);
  const value = (await response.json()) as Partial<DotifyTrackManifest> | null;
  if (!value || value.schema !== 'dotify.track.v2' || !value.track || !value.assets || !value.settlement || !Array.isArray(value.royalties)) {
    throw new Error('This release does not use the current Dotify metadata format.');
  }
  const editorial = parseReleaseEditorialMetadata(value.editorial);
  if (!editorial) throw new Error('The release details are incomplete or invalid.');
  return { ...value, editorial } as DotifyTrackManifest;
}

// ---------------------------------------------------------------------------
// Mode detection
// ---------------------------------------------------------------------------

/** Returns true when the backend API is configured and uploads go server-side. */
export function isBackendConfigured(): boolean {
  return Boolean(API_URL);
}

// ---------------------------------------------------------------------------
// IPFS gateway helpers (read-only; gateway reads do not require a JWT)
// ---------------------------------------------------------------------------

export function getGatewayUrl(cid: string): string {
  return getGatewayUrls(cid)[0];
}

export function getGatewayUrls(cid: string): string[] {
  const bulletin = bulletinAssetUrl(cid, API_URL);
  if (bulletin) return bulletin;
  return Array.from(new Set(PUBLIC_GATEWAYS.map(gateway => `${gateway.replace(/\/$/, '')}/ipfs/${cid}`)));
}

function isPinataGateway(gateway: string): boolean {
  try {
    const host = new URL(gateway).hostname.toLowerCase();
    return host === 'gateway.pinata.cloud' || host.endsWith('.mypinata.cloud');
  } catch {
    return false;
  }
}

export function getAudioGatewayUrls(cid: string): string[] {
  const gateways = [GATEWAY, PINATA_PUBLIC_GATEWAY, ...(READ_GATEWAYS ?? []).filter(isPinataGateway)].filter(isPinataGateway);
  return Array.from(new Set(gateways.map(gateway => `${gateway.replace(/\/$/, '')}/ipfs/${cid}`)));
}

function extractIpfsPath(ref: string): string | null {
  if (ref.startsWith('ipfs://')) {
    return ref.slice('ipfs://'.length);
  }

  const match = ref.match(/\/ipfs\/([^?#]+)/);
  return match?.[1] ?? null;
}

export function getGatewayUrlsForAssetRef(assetRef: string): string[] {
  const ipfsPath = extractIpfsPath(assetRef);
  if (!ipfsPath) return assetRef ? [assetRef] : [];

  const bulletin = bulletinAssetUrl(ipfsPath, API_URL);
  if (bulletin) return bulletin;
  const fallbackUrls = getGatewayUrls(ipfsPath);
  if (isRetiredGateway(assetRef) || (!assetRef.startsWith('http://') && !assetRef.startsWith('https://'))) return fallbackUrls;
  return Array.from(new Set([assetRef, ...fallbackUrls]));
}

type GatewayReadOptions = {
  signal?: AbortSignal;
};

function throwIfGatewayReadAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (typeof DOMException !== 'undefined') throw new DOMException('IPFS gateway read cancelled', 'AbortError');
  const error = new Error('IPFS gateway read cancelled');
  error.name = 'AbortError';
  throw error;
}

export async function fetchIpfsCid(cid: string, options: GatewayReadOptions = {}): Promise<Response> {
  throwIfGatewayReadAborted(options.signal);
  return fetchAssetRef(`ipfs://${cid}`, options);
}

export async function fetchAssetRef(assetRef: string, options: GatewayReadOptions = {}): Promise<Response> {
  throwIfGatewayReadAborted(options.signal);
  const urls = getGatewayUrlsForAssetRef(assetRef);
  if (urls[0]?.includes('/api/assets/ipfs/')) return fetchBulletinPublicAsset(urls[0], options.signal);
  return fetchThroughGateways(urls, { signal: options.signal, label: `asset ${assetRef}` });
}

// ---------------------------------------------------------------------------
// Backend upload helpers
// ---------------------------------------------------------------------------

export type BackendUploadErrorBody = {
  code?: unknown;
  capacity?: unknown;
  error?: unknown;
  issues?: Array<{
    path?: unknown;
    message?: unknown;
  }>;
};

export type BackendUploadIdentity = {
  /** Studio binds an optional removal review to its current artist space. */
  preparationRuntime?: string;
  contentHash?: string;
  chainId: number;
  // Signed sessions and grants can outlive the Studio visit that requested them.
  isCurrent?: () => boolean;
  // Leaving stops new requests, never a job the service has accepted.
  preflightSignal?: AbortSignal;
  onAudioPreparation?: (phase: AudioPreparationPhase, progress?: AudioPreparationProgress) => void;
  onAudioTransfer?: (stage: 'send' | 'accepted') => void;
  walletClient?: WalletClient;
  signer?: KeyRequestSigner;
};

function assertUploadCurrent(identity: BackendUploadIdentity | undefined) {
  identity?.preflightSignal?.throwIfAborted();
  if (identity?.isCurrent && !identity.isCurrent()) throw new DOMException('Preparation paused. Review your draft before publishing.', 'AbortError');
}

// Until the acknowledgement arrives there may be no job to resume by ID.
export class UploadUnconfirmed extends Error {
  constructor() {
    super('Keep Dotify open. Resuming may send the file again.');
    this.name = 'UploadUnconfirmed';
  }
}

async function fetchBackendUpload(identity: BackendUploadIdentity | undefined, url: string, init: RequestInit) {
  const signal = AbortSignal.timeout(5 * 60_000);
  // A stale draft has not sent anything. Only failures after dispatch are ambiguous.
  assertUploadCurrent(identity);
  try {
    const response = await fetch(url, { ...init, signal });
    // Headers alone do not give us a preparation handle or a file reference.
    const data: unknown = response.ok ? await response.json() : undefined;
    return { response, data };
  } catch {
    // A timeout, connection loss or truncated acknowledgement can all
    // follow a successful upload. Never retry a POST in the background.
    throw new UploadUnconfirmed();
  }
}

function uploadAcknowledgement(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== 'object' || Array.isArray(data) || 'error' in data || 'code' in data) throw new UploadUnconfirmed();
  return data as Record<string, unknown>;
}

function uploadedAssetRef(status: number, data: unknown, purpose: 'cover' | 'metadata'): string {
  const { ref } = uploadAcknowledgement(data);
  if (status !== 200 || typeof ref !== 'string') throw new UploadUnconfirmed();
  // Studio restores the scheme when it registers the reference. Never turn
  // an empty response for artist-selected artwork into a generated cover.
  const asset = ref.replace(/^ipfs:\/\//, '');
  const root = asset.split('/', 1)[0];
  if (asset.length + 'ipfs://'.length > 512 || normalizeIpfsCid(root) !== root) throw new UploadUnconfirmed();
  const bulletin = isBulletinMediaRoot(root);
  if (!bulletin && asset === root) return asset;
  if (purpose === 'cover' && asset === `${root}/cover/640.webp`) return asset;
  if (purpose === 'metadata' && bulletin && asset === `${root}/release.json`) return asset;
  throw new UploadUnconfirmed();
}

function uploadedJobId(data: unknown): string {
  const { id } = uploadAcknowledgement(data);
  if (typeof id !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) throw new UploadUnconfirmed();
  return id;
}

type BackendUploadRequest = { purpose: 'audio'; bytes: number; contentHash: string } | { purpose: 'cover' | 'metadata'; bytes: number };

export function formatBackendUploadError(body: BackendUploadErrorBody | null | undefined, fallback: string): string {
  const message = typeof body?.error === 'string' && body.error.trim() ? body.error : fallback;
  const issues = Array.isArray(body?.issues)
    ? body.issues
        .map(issue => {
          const path = typeof issue.path === 'string' ? issue.path.trim() : '';
          const detail = typeof issue.message === 'string' ? issue.message.trim() : '';
          if (path && detail) return `${path}: ${detail}`;
          return path || detail || '';
        })
        .filter(Boolean)
    : [];
  return issues.length > 0 ? `${message}: ${issues.join('; ')}` : message;
}

function backendUploadError(body: BackendUploadErrorBody | null, fallback: string): Error {
  // Accounting runs after the queue or storage service has accepted the work.
  if (body?.code === 'UPLOAD_ACCOUNTING_FAILED') return new UploadUnconfirmed();
  if (body?.code === 'STREAMING_PUBLICATION_CAPACITY') {
    const error = parsePublicationCapacity(body.capacity);
    if (error) return error;
  }
  if (body?.code === 'UPLOAD_PRINCIPAL_QUOTA_EXCEEDED' || body?.code === 'UPLOAD_GLOBAL_QUOTA_EXCEEDED')
    return new PublicationCapacityError({ kind: 'upload-window' });
  return new Error(formatBackendUploadError(body, fallback));
}

async function parseBackendError(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => null)) as BackendUploadErrorBody | null;
  return backendUploadError(body, fallback);
}

async function requestUploadAuthorization(identity: BackendUploadIdentity | undefined, upload: BackendUploadRequest): Promise<string> {
  if (!identity) throw new Error('Connect the artist wallet before uploading release assets.');
  const audio = upload.purpose === 'audio';
  const visit = audio ? identity.preflightSignal : undefined;
  const assertCurrent = () => assertUploadCurrent(identity);
  assertCurrent();
  const sessionAddress = identity.signer?.address ?? identity.walletClient?.account?.address;
  // A nonce can arrive after this draft was replaced or the artist left.
  // The shared session checks each caller again before opening a wallet.
  const current = () => !identity.preflightSignal?.aborted && (!identity.isCurrent || identity.isCurrent());
  const ensureSession = () =>
    identity.signer
      ? ensureDotifySessionForSigner(identity.signer, identity.chainId, current)
      : identity.walletClient
        ? ensureDotifySession(identity.walletClient, identity.chainId, current)
        : Promise.resolve(null);
  let sessionToken = await ensureSession();
  if (!sessionToken) throw new Error('The backend requires signed artist sessions for uploads. Sign in and try again.');

  const requestAuthorization = async (token: string) => {
    assertCurrent();
    const deadline = audio ? AbortSignal.timeout(45_000) : undefined;
    try {
      // Only the configured service should see the fingerprint. No audio
      // bytes or transfer event precede an issued upload authorization.
      const res = await fetch(`${API_URL}/api/uploads/authorize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        ...(deadline && {
          redirect: 'error',
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          signal: visit ? AbortSignal.any([visit, deadline]) : deadline
        }),
        body: JSON.stringify(upload)
      });
      const data = (await res.json().catch(() => null)) as (BackendUploadErrorBody & { uploadAuthorization?: unknown }) | null;
      assertCurrent();
      return { res, data };
    } catch (error) {
      assertCurrent();
      if (audio) throw new PublicationCapacityError({ kind: 'preflight-unavailable' });
      throw error;
    }
  };

  let reply = await requestAuthorization(sessionToken);
  if (reply.res.status === 401 && sessionAddress) {
    assertCurrent();
    clearStoredSession(sessionAddress, sessionToken);
    sessionToken = await ensureSession();
    if (sessionToken) reply = await requestAuthorization(sessionToken);
  }
  const { res, data } = reply;
  assertCurrent();
  if (audio) {
    // Only the typed refusal can justify asking for more capacity. Treat
    // malformed replies and an unavailable edge like an inconclusive check.
    if (res.status === 409 && data?.code === 'STREAMING_PUBLICATION_CAPACITY')
      throw parsePublicationCapacity(data.capacity) ?? new PublicationCapacityError({ kind: 'preflight-unavailable' });
    if (
      !data ||
      (res.status >= 500 && data.code !== 'STREAMING_PUBLICATION_NOT_ADMITTED') ||
      (res.ok && (data.code || typeof data.uploadAuthorization !== 'string' || !data.uploadAuthorization.trim()))
    )
      throw new PublicationCapacityError({ kind: 'preflight-unavailable' });
  }
  if (!res.ok) throw backendUploadError(data, `Upload authorization failed (${res.status})`);
  if (typeof data?.uploadAuthorization !== 'string' || !data.uploadAuthorization) {
    throw new Error('The server did not return an upload authorization.');
  }
  return data.uploadAuthorization;
}

/**
 * Upload a raw (unencrypted) audio file through the backend.
 * The backend derives a per-track key, encrypts server-side, and pins to Pinata.
 *
 * @param rawFile     The original audio file as selected by the artist.
 * @param contentHash 0x-prefixed blake2b-256 hash of the raw audio bytes.
 * @returns           Full Dotify audio ref: "dotify:enc:v3:key-v2:ipfs://<directory CID>" for new backend uploads.
 */
export async function uploadAudioToBackend(rawFile: File, contentHash: string, identity?: BackendUploadIdentity): Promise<ProtectedAudioUpload> {
  if (!API_URL) throw new Error('Backend API is not configured (VITE_DOTIFY_API_URL).');
  const principal = identity?.signer?.address ?? identity?.walletClient?.account?.address;
  const storageKey = `dotify.audio-preparation.v1:${API_URL}:${identity?.chainId}:${principal?.toLowerCase()}:${contentHash.toLowerCase()}`;
  let held = readPreparationHandle(storageKey);
  const saved = held?.slice(0, 36);
  const assertCurrent = (id: string) => {
    assertUploadCurrent(identity);
    const handle = readPreparationHandle(storageKey);
    // A failed local write leaves this visit holding null. Never adopt a
    // different tab's revision, even if it has the same server job ID.
    if (handle !== held || (handle && handle.slice(0, 36) !== id))
      throw new DOMException('Preparation may continue in the background. Review your draft before publishing.', 'AbortError');
  };
  const requestJob = async (
    id: string,
    retry: boolean | { removalReview: string; runtimeAddress: string } = false,
    lookup?: 'check' | 'sign-in'
  ): Promise<unknown> => {
    const removal = typeof retry === 'object' ? retry : null;
    if (!identity) throw new Error('Connect your artist account to resume audio preparation.');
    const current = () => {
      try {
        assertCurrent(id);
        return true;
      } catch {
        return false;
      }
    };
    const session = () =>
      identity.signer
        ? ensureDotifySessionForSigner(identity.signer, identity.chainId, current)
        : identity.walletClient
          ? ensureDotifySession(identity.walletClient, identity.chainId, current)
          : Promise.resolve(null);
    const signIn = () =>
      new AudioPreparationPending('Sign in to check this recording.', async () => complete(await requestJob(id, false, 'sign-in'), id, true), true);
    // A check only reads the exact visit's existing session. A new challenge
    // needs a separate gesture, and cannot outlive this recording.
    assertCurrent(id);
    const owner = identity.signer ?? identity.walletClient?.account;
    let token = lookup === 'check' ? owner && existingDotifySession(owner, identity.chainId) : await session();
    if (lookup && !token) throw signIn();
    if (!token) throw new Error('Sign in to resume preparing your music.');
    const send = (value: string) => {
      assertCurrent(id);
      return fetch(`${API_URL}/api/uploads/audio/jobs/${id}${removal ? '/discard' : retry ? '/retry' : ''}`, {
        method: retry ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${value}`, ...(removal ? { 'Content-Type': 'application/json' } : {}) },
        ...(removal ? { body: JSON.stringify({ ...removal, contentHash }) } : {}),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000)
      });
    };
    let response = await send(token);
    assertCurrent(id);
    if (response.status === 401 && principal) {
      clearStoredSession(principal, token);
      if (lookup) throw signIn();
      token = await session();
      if (token) response = await send(token);
      assertCurrent(id);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as BackendUploadErrorBody | null;
      assertCurrent(id);
      throw Object.assign(backendUploadError(body, 'Audio preparation could not be checked. Please try again.'), {
        status: response.status,
        code: typeof body?.code === 'string' ? body.code : undefined
      });
    }
    // Generic 2xx replies (including a still-pending operation) do not confirm removal.
    if (removal && response.status !== 204) throw new Error('Unconfirmed preparation removal.');
    const body: unknown = response.status === 204 ? null : await response.json();
    assertCurrent(id);
    return body;
  };
  const runtimeAddress = identity?.preparationRuntime;
  const discard =
    runtimeAddress && isAddress(runtimeAddress)
      ? async (id: string, removalReview: string) => {
          const reviewedHandle = held;
          await requestJob(id, { removalReview, runtimeAddress });
          assertCurrent(id);
          if (reviewedHandle === null) return;
          try {
            localStorage.removeItem(storageKey);
          } catch {
            /* No secret is stored. */
          }
        }
      : undefined;
  const complete = async (job: unknown, resumeId?: string, checkOnly = false): Promise<ProtectedAudioUpload> => {
    const id = resumeId ?? uploadedJobId(job);
    let acknowledged = Boolean(resumeId);
    const report = (phase: AudioPreparationPhase, progress?: AudioPreparationProgress) => {
      if (!acknowledged) {
        acknowledged = true;
        identity?.onAudioTransfer?.('accepted');
        assertCurrent(id);
      }
      identity?.onAudioPreparation?.(phase, progress);
    };
    const data = await waitForAudioPreparation({
      job,
      resumeId,
      checkOnly,
      retryFailed: Boolean(resumeId) && !checkOnly,
      storageKey,
      onHandleSaved: handle => {
        held = handle;
      },
      request: requestJob,
      assertCurrent,
      // The shared poller checks the job and visit before reporting a phase.
      // A 202 can also return a completed job. Check its result first.
      onProgress: (phase, progress) => {
        if (phase !== 'ready') report(phase, progress);
      },
      // A lookup can report a terminal decision. Only the separate Studio
      // confirmation calls this action, which checks the visit and receipt again.
      discard,
      assertReady: result => {
        if (typeof result.runtimeAddress !== 'string' || !isAddress(result.runtimeAddress))
          throw new Error('The backend returned an invalid audio upload runtime.');
        // Validate the same reference Studio will publish before retiring
        // the saved handle. A prefix alone cannot establish the layout.
        const audio = streamingReference(result.ref);
        if (
          !audio ||
          normalizeIpfsCid(audio.root) !== audio.root ||
          (result.keyVersion !== undefined && result.keyVersion !== audio.keyVersion) ||
          typeof result.contentHash !== 'string' ||
          !/^0x[0-9a-fA-F]{64}$/.test(result.contentHash) ||
          result.contentHash.toLowerCase() !== contentHash.toLowerCase()
        )
          throw new Error('Prepared audio does not match this release.');
        if (checkOnly && runtimeAddress && result.runtimeAddress.toLowerCase() !== runtimeAddress.toLowerCase())
          throw new Error('Prepared audio does not match this artist space.');
        report('ready');
        assertCurrent(id);
      }
    }).catch(error => {
      if (!acknowledged && error?.name !== 'AbortError') throw new UploadUnconfirmed();
      if (error instanceof AudioPreparationPending) {
        // Keep the accepted job in this visit even if storage was full. A
        // missing job on this route must never fall through to a fresh POST.
        throw new AudioPreparationPending(error.message, async () => complete(await requestJob(id, false, 'check'), id, true));
      }
      throw error;
    });
    return {
      ref: data.ref,
      runtimeAddress: getAddress(data.runtimeAddress),
      contentHash: data.contentHash.toLowerCase() as `0x${string}`,
      ...(typeof data.keyVersion === 'string' && data.keyVersion.trim() ? { keyVersion: data.keyVersion } : {})
    };
  };
  if (saved) {
    try {
      return await complete(await requestJob(saved), saved);
    } catch (error) {
      // Only a scoped job lookup can confirm expiry. A generic proxy 404
      // must not erase the handle or send a second copy of the recording.
      const reply = error as { status?: number; code?: string } | null;
      if (reply?.status !== 404 || reply.code !== 'STREAMING_JOB_NOT_FOUND') throw error;
      assertCurrent(saved);
      try {
        localStorage.removeItem(storageKey);
        held = null;
      } catch {
        /* Storage can be unavailable. */
      }
    }
  }
  const authorization = await requestUploadAuthorization(identity, { purpose: 'audio', bytes: rawFile.size, contentHash: contentHash.toLowerCase() });

  const form = new FormData();
  form.append('audio', rawFile, rawFile.name);
  form.append('contentHash', contentHash);

  assertUploadCurrent(identity);
  identity?.onAudioTransfer?.('send');
  const { response: res, data } = await fetchBackendUpload(identity, `${API_URL}/api/uploads/audio`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authorization}` },
    body: form
  });

  if (!res.ok) {
    throw await parseBackendError(res, `Audio upload failed (${res.status})`);
  }

  if (res.status !== 202) throw new UploadUnconfirmed();
  return complete(data);
}

/**
 * Upload a cover image through the backend.
 *
 * @returns CID string (without ipfs:// prefix) — matches the return format of
 *          uploadFileToPinata so callers are interchangeable.
 */
export async function uploadCoverToBackend(file: File, identity?: BackendUploadIdentity): Promise<string> {
  if (!API_URL) throw new Error('Backend API is not configured (VITE_DOTIFY_API_URL).');
  const authorization = await requestUploadAuthorization(identity, { purpose: 'cover', bytes: file.size });

  const form = new FormData();
  form.append('cover', file, file.name);
  if (identity?.contentHash) form.append('contentHash', identity.contentHash);

  const { response: res, data } = await fetchBackendUpload(identity, `${API_URL}/api/uploads/cover`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authorization}` },
    body: form
  });

  if (!res.ok) {
    throw await parseBackendError(res, `Cover upload failed (${res.status})`);
  }

  return uploadedAssetRef(res.status, data, 'cover');
}

/**
 * Upload a Dotify track manifest through the backend.
 *
 * @returns CID string (without ipfs:// prefix) — matches uploadJsonToPinata return format.
 */
export async function uploadMetadataToBackend(manifest: DotifyTrackManifest, identity?: BackendUploadIdentity): Promise<string> {
  if (!API_URL) throw new Error('Backend API is not configured (VITE_DOTIFY_API_URL).');
  const body = JSON.stringify(manifest);
  const authorization = await requestUploadAuthorization(identity, { purpose: 'metadata', bytes: new TextEncoder().encode(body).byteLength });

  const { response: res, data } = await fetchBackendUpload(identity, `${API_URL}/api/uploads/metadata`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authorization}`,
      'Content-Type': 'application/json'
    },
    body
  });

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as (BackendUploadErrorBody & { preparedRelease?: unknown }) | null;
    const message = formatBackendUploadError(body, `Metadata upload failed (${res.status})`);
    const owner = identity?.signer?.address ?? identity?.walletClient?.account?.address;
    if (res.status === 409 && body?.code === 'UPLOAD_PREPARED_RELEASE_CONFLICT' && owner && identity) {
      const prepared = parsePreparedRelease(body.preparedRelease, manifest, owner, identity.chainId);
      if (prepared) throw new PreparedReleaseRecoveryError(prepared, message);
    }
    throw backendUploadError(body, `Metadata upload failed (${res.status})`);
  }

  return uploadedAssetRef(res.status, data, 'metadata');
}

// ---------------------------------------------------------------------------
// Protected audio publication
// ---------------------------------------------------------------------------

export type ProtectedAudioSource = {
  bytes: Uint8Array;
  name: string;
  mime: string;
};

export type { ProtectedAudioUpload } from '../features/uploads/preparedUpload';

function audioUploadRef(upload: ProtectedAudioUpload): string {
  return typeof upload === 'string' ? upload : upload.ref;
}

/**
 * Upload protected audio for publication and return the encrypted audio ref.
 *
 * Production (backend configured): the RAW audio goes to the backend, which
 * derives the per-track key server-side, encrypts, and pins. The content key
 * never exists in the browser at publish time; listeners obtain it later via
 * the wallet-signed key request (services/keyService.ts).
 *
 * Demo/local: bytes are encrypted in the browser with the bundle-derived
 * demo key (best-effort, not a production boundary) and pinned directly.
 */
export async function uploadProtectedAudio(audio: ProtectedAudioSource, contentHash: string, identity?: BackendUploadIdentity): Promise<ProtectedAudioUpload> {
  // The hosted rehearsal exercises the real upload client against intercepted loopback responses.
  if (isArtistPublishE2e && !(import.meta.env.DEV && API_URL === 'http://127.0.0.1:5329' && getArtistPublishE2eScenario() === 'storage-removal')) {
    void audio;
    void contentHash;
    getArtistPublishE2eCid('audio');
    return 'dotify:enc:v3:key-v2:ipfs://Qm' + 'a'.repeat(44);
  }

  if (API_URL) {
    const rawFile = new File([audio.bytes as BlobPart], audio.name, { type: audio.mime || 'audio/mpeg' });
    return uploadAudioToBackend(rawFile, contentHash, identity);
  }

  throw new Error('The backend API is required to prepare protected streaming audio.');
}

export function protectedAudioUploadToRef(upload: ProtectedAudioUpload): string {
  const refOrCid = audioUploadRef(upload);
  return refOrCid.trim() ? normalizeEncryptedAudioRef(refOrCid) : '';
}

export function protectedAudioUploadToKeyVersion(upload: ProtectedAudioUpload): string | undefined {
  if (typeof upload !== 'string' && upload.keyVersion) return upload.keyVersion;
  return contentKeyVersionForAudioRef(protectedAudioUploadToRef(upload)) ?? undefined;
}

export function protectedAudioUploadToCID(upload: ProtectedAudioUpload): string {
  const refOrCid = audioUploadRef(upload);
  if (!refOrCid.trim()) return '';
  return refOrCid.startsWith('dotify:enc:') ? encryptedRefToCID(refOrCid) : refOrCid;
}

export function protectedAudioUploadToRuntimeAddress(upload: ProtectedAudioUpload): `0x${string}` | null {
  if (typeof upload === 'string') return null;
  return upload.runtimeAddress ?? null;
}

// ---------------------------------------------------------------------------
// Demo/local mode upload helpers (direct Pinata from browser)
//
// These require VITE_PINATA_JWT. Only use in local development with a
// restricted upload-only Pinata token. Do NOT expose an unrestricted token.
// ---------------------------------------------------------------------------

function demoPinataHeaders(): Record<string, string> {
  if (!JWT) throw new Error('VITE_PINATA_JWT is not set. Configure the backend API or set a demo Pinata JWT.');
  return { Authorization: `Bearer ${JWT}` };
}

export async function uploadFileToPinata(file: File, name: string, keyvalues: Record<string, string> = {}, identity?: BackendUploadIdentity): Promise<string> {
  if (isArtistPublishE2e && keyvalues.type === 'cover') {
    return getArtistPublishE2eCid('cover', file);
  }

  // Cover images: route through backend when API is configured.
  if (API_URL && keyvalues.type === 'cover') {
    const ref = await uploadCoverToBackend(file, identity);
    // Warm canonical public variants while the artist reviews/signs the release.
    // A local original must never be stored under a different immutable CID.
    for (const width of [160, 320, 640]) {
      const variant = ref.replace(/\/cover\/640\.webp$/, `/cover/${width}.webp`);
      void loadPublicArtwork(getGatewayUrlsForAssetRef(variant.startsWith('ipfs://') ? variant : `ipfs://${variant}`)).catch(() => {});
    }
    return ref;
  }

  // Demo/local path — requires VITE_PINATA_JWT.
  const form = new FormData();
  form.append('file', file, name);
  form.append('pinataMetadata', JSON.stringify({ name, keyvalues }));

  const res = await fetch(PIN_FILE_URL, {
    method: 'POST',
    headers: demoPinataHeaders(),
    body: form
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Pinata file upload failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { IpfsHash: string };
  return data.IpfsHash;
}

export async function uploadJsonToPinata(
  json: unknown,
  name: string,
  keyvalues: Record<string, string> = {},
  identity?: BackendUploadIdentity
): Promise<string> {
  if (isArtistPublishE2e && keyvalues.type === 'track-metadata') {
    void json;
    void name;
    if (getArtistPublishE2eScenario() === 'upload-failure') {
      recordArtistPublishUploadFailure();
      throw new Error('E2E metadata upload failed.');
    }
    return getArtistPublishE2eCid('metadata');
  }

  // Route through backend when API is configured.
  if (API_URL) {
    return uploadMetadataToBackend(json as DotifyTrackManifest, identity);
  }

  // Demo/local path — requires VITE_PINATA_JWT.
  const res = await fetch(PIN_JSON_URL, {
    method: 'POST',
    headers: {
      ...demoPinataHeaders(),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ pinataContent: json, pinataMetadata: { name, keyvalues } })
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Pinata JSON upload failed (${res.status}): ${text}`);
  }

  const data = (await res.json()) as { IpfsHash: string };
  return data.IpfsHash;
}

// ---------------------------------------------------------------------------
// Catalog fetch (read-only, always via IPFS gateways + Pinata list)
// ---------------------------------------------------------------------------

interface PinListRow {
  ipfs_pin_hash: string;
  date_pinned: string;
}

export async function fetchCatalogFromPinata(): Promise<DotifyTrackManifest[]> {
  const query = new URLSearchParams({
    status: 'pinned',
    'metadata[keyvalues][app]': JSON.stringify({ value: 'dotify', op: 'eq' }),
    'metadata[keyvalues][type]': JSON.stringify({ value: 'track-metadata', op: 'eq' })
  });

  const res = await fetch(`${PIN_LIST_URL}?${query}`, {
    headers: { Authorization: `Bearer ${JWT}` }
  });

  if (!res.ok) {
    throw new Error(`Failed to fetch Pinata catalog: ${res.statusText}`);
  }

  const data = (await res.json()) as { rows: PinListRow[] };

  const sorted = [...data.rows].sort((a, b) => a.date_pinned.localeCompare(b.date_pinned));

  const manifests = await Promise.allSettled(
    sorted.map(async pin => {
      const r = await fetchIpfsCid(pin.ipfs_pin_hash);
      const manifest = (await r.json()) as DotifyTrackManifest;
      if (manifest.schema !== 'dotify.track.v2') throw new Error('Unknown schema');
      return manifest;
    })
  );

  return manifests.filter((r): r is PromiseFulfilledResult<DotifyTrackManifest> => r.status === 'fulfilled').map(r => r.value);
}
