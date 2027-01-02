// Wallet-signed content-key client (Sprint 0, Ticket 03).
//
// Flow: sign one SIGN_IN challenge to establish an identity session, then send
// its token for per-track content-key requests. The backend independently
// verifies a short-lived, block-bound access verdict for each key request. Session-service failures
// never switch playback to per-track wallet signatures.

import type { WalletClient } from 'viem';
import { createSessionCache, type SessionScope } from './sessionCache';
import { createSessionRevocations } from './sessionRevocations';
import { createPreparedKeys, preparedTrackKey, type PreparedTrack } from './preparedKeys';

import {
  isCurrentProductCdmObservation,
  publishProductHostKeySmokeMetric,
  startProductCdmObservation,
  type ProductHostKeySmokeMetric
} from '../features/productHost/productCdmHostSmokeEvidence';

const API_URL = (import.meta.env.VITE_DOTIFY_API_URL as string | undefined)?.replace(/\/$/, '');
const keyServiceTimeout = () => AbortSignal.timeout(15_000);

export type KeyRequestPurpose = 'individual' | 'room_host';
export const PRODUCT_SR25519_SIGNATURE_SCHEME = 'product-sr25519-v1';
export const RELEASE_BOUND_CONTENT_KEY_VERSION = 'dotify-content-key-v2';
export type ContentKeyVersion = `dotify-content-key-v${number}`;

// Access model v2 (ticket 24 P1): a denial names the reason and the action the
// listener can take. There is no degraded playback mode - the preview doctrine
// is retired.
export type ContentKeyResponse =
  | {
      access: 'allowed';
      playbackMode: 'full';
      contentKey: `0x${string}`;
      runtime: `0x${string}`;
    }
  | {
      access: 'denied';
      reason: string;
      message: string;
      hostAction: { type: 'unlock' | 'personhood' | 'none'; label: string };
    };

export class KeyServiceError extends Error {
  readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'KeyServiceError';
    this.code = code;
  }
}

/** True when the backend key service can be reached (production mode). */
export function isKeyServiceConfigured(): boolean {
  return Boolean(API_URL);
}

export type DotifySignatureHex = `0x${string}`;

export type Eip191KeyRequestSigner = {
  signatureScheme?: 'eip191';
  address: `0x${string}`;
  signMessage: (message: string) => Promise<DotifySignatureHex>;
};

export type ProductKeyRequestSigner = {
  signatureScheme: typeof PRODUCT_SR25519_SIGNATURE_SCHEME;
  address: `0x${string}`;
  productPublicKey: `0x${string}`;
  signMessage: (message: string) => Promise<DotifySignatureHex>;
};

export type KeyRequestSigner = Eip191KeyRequestSigner | ProductKeyRequestSigner;
export type DotifySessionIdentity =
  | Pick<Eip191KeyRequestSigner, 'address' | 'signatureScheme'>
  | Pick<ProductKeyRequestSigner, 'address' | 'signatureScheme' | 'productPublicKey'>;

async function parseError(res: Response, fallback: string): Promise<{ message: string; code: string }> {
  try {
    const body = (await res.json()) as { error?: string; code?: string };
    return { message: body.error ?? fallback, code: body.code ?? 'KEY_SERVICE_ERROR' };
  } catch {
    return { message: fallback, code: 'KEY_SERVICE_ERROR' };
  }
}

async function requestNonce(address: string, chainId: number): Promise<{ nonce: string; expiresAt: string }> {
  const res = await fetch(`${API_URL}/api/auth/nonce`, {
    method: 'POST',
    signal: keyServiceTimeout(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address, chainId })
  });
  if (!res.ok) {
    const { message, code } = await parseError(res, `Nonce request failed (${res.status})`);
    throw new KeyServiceError(message, code);
  }
  return (await res.json()) as { nonce: string; expiresAt: string };
}

export type ContentKeyRequest = {
  contentHash: `0x${string}`;
  purpose: KeyRequestPurpose;
  walletClient?: WalletClient;
  signer?: KeyRequestSigner;
  chainId: number;
  release?: ContentKeyReleaseIdentity;
};

export type ContentKeyReleaseIdentity = {
  releaseId: string;
  runtimeAddress: `0x${string}`;
  artistAddress: `0x${string}`;
  audioRef: string;
  keyVersion: ContentKeyVersion;
};

// ---------------------------------------------------------------------------
// Session: sign once, listen freely (ticket 24 P2).
//
// One wallet signature opens a two-hour session, renewable for up to 24h; the token (identity only,
// never access) then rides every key request instead of a fresh signature.
// The backend checks a short-lived, block-bound policy verdict per track.
// ---------------------------------------------------------------------------

const preparedKeys = createPreparedKeys();
let preparedKeyGeneration = 0;
let batchRevision = 0;

// Invalidate speculative work without interrupting an unrelated live request.
export function invalidatePreparedTrack(track: PreparedTrack) {
  batchRevision++;
  preparedKeys.invalidate(track);
}
let preparedSession: { signer: DotifySessionIdentity; chainId: number; token: string; scope: string } | null = null;
/** Called synchronously on disconnect and during wallet scope cleanup. */
export function clearPreparedContentKeys(): void {
  preparedKeyGeneration++;
  preparedKeys.clear();
  preparedSession = null;
}

const sessionRevocations = createSessionRevocations(API_URL ?? '');
const sessionCache = createSessionCache(API_URL ?? '', token => sessionRevocations.has(token));
let revocationRequest: Promise<void> | null = null;
const pendingRevocationListeners = new Set<() => void>();

/** Observe even failures from a sign-in response that arrives after disconnect. */
export function onSessionRevocationPending(listener: () => void): () => void {
  pendingRevocationListeners.add(listener);
  return () => {
    pendingRevocationListeners.delete(listener);
  };
}
let sessionCapability: { available: boolean; expiresAt: number } | null = null;
type SessionCaller = { signer: KeyRequestSigner; isCurrent?: () => boolean };
const sessionRequests = new Map<string, { callers: SessionCaller[]; request: Promise<string | null> }>();
const sessionEpochs = new Map<string, number>();
// An exchange failure after wallet approval must not turn playback retries
// into repeated prompts. Explicit sign-in or disconnect clears this latch.
const interruptedSignIns = new Map<string, { address: string; error: KeyServiceError }>();
const RENEWABLE_SESSION_CODES = new Set(['SESSION_EXPIRED', 'SESSION_REVOKED', 'SESSION_RESTARTED']);
function sessionUnavailable(): KeyServiceError {
  return new KeyServiceError('Listening sessions are temporarily unavailable. Please try again shortly.', 'SESSION_UNAVAILABLE');
}
function selectionCancelled(): KeyServiceError {
  return new KeyServiceError('Listening preparation was cancelled.', 'SESSION_CANCELLED');
}
function sessionScope(signer: DotifySessionIdentity, chainId: number): SessionScope {
  return {
    address: signer.address,
    chainId,
    identity: signer.signatureScheme === PRODUCT_SR25519_SIGNATURE_SCHEME ? `${signer.signatureScheme}:${signer.productPublicKey}` : 'eip191'
  };
}

function toWalletSigner(walletClient: WalletClient): KeyRequestSigner | null {
  const account = walletClient.account;
  if (!account) return null;

  return {
    address: account.address,
    signMessage: message => walletClient.signMessage({ account, message })
  };
}

function resolveRequestSigner(request: ContentKeyRequest): KeyRequestSigner | null {
  if (request.signer) return request.signer;
  if (request.walletClient) return toWalletSigner(request.walletClient);
  return null;
}

type ProductSignatureRequestFields = {
  signatureScheme: typeof PRODUCT_SR25519_SIGNATURE_SCHEME;
  productPublicKey: `0x${string}`;
};

function productSignatureFields(signer: KeyRequestSigner): Partial<ProductSignatureRequestFields> {
  if (signer.signatureScheme !== PRODUCT_SR25519_SIGNATURE_SCHEME) return {};
  return {
    signatureScheme: PRODUCT_SR25519_SIGNATURE_SCHEME,
    productPublicKey: signer.productPublicKey
  };
}

function isProductKeyRequestSigner(signer: KeyRequestSigner): signer is ProductKeyRequestSigner {
  return signer.signatureScheme === PRODUCT_SR25519_SIGNATURE_SCHEME;
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function validContentKey(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
}

type KeyObservation = {
  capture: symbol | null;
  isCurrent?: () => boolean;
};

function keyRequestSmokeFields(
  observation: KeyObservation,
  signer: KeyRequestSigner,
  chainId: number,
  input: Omit<ProductHostKeySmokeMetric, 'signatureScheme' | 'address' | 'productPublicKey' | 'chainId' | 'timestamp'>
): void {
  if (!isProductKeyRequestSigner(signer) || !isCurrentProductCdmObservation(observation.capture) || observation.isCurrent?.() === false) return;
  publishProductHostKeySmokeMetric({
    signatureScheme: PRODUCT_SR25519_SIGNATURE_SCHEME,
    address: signer.address,
    productPublicKey: signer.productPublicKey,
    chainId,
    timestamp: Date.now(),
    ...input
  });
}

function publishProductKeyResponseSmoke(input: {
  observation: KeyObservation;
  signer: KeyRequestSigner;
  chainId: number;
  contentHash: `0x${string}`;
  purpose: KeyRequestPurpose;
  path: ProductHostKeySmokeMetric['path'];
  response: ContentKeyResponse;
}): void {
  keyRequestSmokeFields(input.observation, input.signer, input.chainId, {
    phase: input.response.access === 'allowed' ? 'key-allowed' : 'key-denied',
    path: input.path,
    contentHash: input.contentHash,
    purpose: input.purpose,
    access: input.response.access,
    ...(input.response.access === 'allowed' ? { playbackMode: input.response.playbackMode, runtime: input.response.runtime } : { code: input.response.reason })
  });
}

export function clearStoredSession(address: string, expectedToken?: string): void {
  clearPreparedContentKeys();
  sessionCache.clear(address, expectedToken);
}

/** Reuse only the session for this exact account, chain, and signing identity. */
export function existingDotifySession(identity: DotifySessionIdentity, chainId: number): string | null {
  return sessionCache.read(sessionScope(identity, chainId))?.token ?? null;
}

async function isDotifySessionAvailable(): Promise<boolean> {
  if (!API_URL) return false;
  if (sessionCapability && sessionCapability.expiresAt > Date.now()) return sessionCapability.available;

  const res = await fetch(`${API_URL}/api/auth/session`, { method: 'GET', signal: keyServiceTimeout() });
  if (res.ok) {
    sessionCapability = { available: true, expiresAt: Date.now() + 60_000 };
    return true;
  }
  const { message, code } = await parseError(res, 'Listening is temporarily unavailable. Please try again shortly.');
  if (res.status === 404 || (res.status === 503 && code === 'SESSION_NOT_CONFIGURED')) {
    sessionCapability = { available: false, expiresAt: Date.now() + 30_000 };
    return false;
  }
  // A proxy/network 503 is not evidence that sessions are unsupported. Do not
  // turn an outage into wallet prompts; the next explicit attempt rechecks.
  sessionCapability = null;
  throw new KeyServiceError(message, code);
}

/**
 * Canonical EIP-191 sign-in message. MUST stay byte-identical with the
 * backend builder (services/api/src/services/signatures.ts).
 */
function buildSignInMessage(payload: { requester: string; chainId: number; nonce: string; expiresAt: string }): string {
  return [
    'Dotify sign-in',
    'App: Dotify',
    'Action: SIGN_IN',
    `Requester: ${payload.requester.toLowerCase()}`,
    `Chain ID: ${payload.chainId}`,
    `Nonce: ${payload.nonce}`,
    `Expires At: ${payload.expiresAt}`
  ].join('\n');
}

/**
 * Ensure a live Dotify session for the connected wallet: reuse the stored
 * token when fresh, otherwise sign the one sign-in message and exchange it.
 * A configured backend must support sessions. Missing/unavailable session
 * auth fails closed without a per-track signature.
 */
async function openDotifySessionForSigner(callers: SessionCaller[], chainId: number, epoch: number, observation: KeyObservation): Promise<string | null> {
  if (!API_URL) return null;

  const { signer } = callers[0];
  const isCurrent = () => (sessionEpochs.get(signer.address.toLowerCase()) ?? 0) === epoch;
  const assertCurrent = () => {
    if (!isCurrent()) throw new KeyServiceError('Listening session cancelled after disconnect.', 'SESSION_CANCELLED');
  };
  // Only callers for this exact account, chain, signing identity and epoch
  // share a challenge. A new selection can still need it after the first left.
  const requireCaller = () => {
    assertCurrent();
    const caller = callers.find(candidate => candidate.isCurrent?.() !== false);
    if (!caller) throw selectionCancelled();
    return caller;
  };
  const scope = sessionScope(signer, chainId);
  const stored = sessionCache.read(scope);
  // Renew during ordinary track changes before expiry, not only during the
  // final minute (which a typical song can easily span).
  if (stored && Date.parse(stored.expiresAt) > Date.now() + 15 * 60_000) return stored.token;
  const renewable = sessionCache.readRenewable(scope);
  if (renewable && Date.parse(renewable.expiresAt) > Date.now()) {
    const response = await fetch(`${API_URL}/api/auth/renew`, {
      method: 'POST',
      signal: keyServiceTimeout(),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionToken: renewable.token })
    });
    if (response.ok) {
      const renewed = (await response.json()) as { sessionToken: string; expiresAt: string; revocableUntil?: string };
      if (!isCurrent()) {
        sessionRevocations.add(signer.address, { token: renewed.sessionToken, expiresAt: renewed.expiresAt, revocableUntil: renewed.revocableUntil });
        await retryPendingSessionRevocations().catch(() => {});
        assertCurrent();
      }
      sessionCache.store(scope, { token: renewed.sessionToken, expiresAt: renewed.expiresAt, revocableUntil: renewed.revocableUntil });
      return renewed.sessionToken;
    }
    // A store outage never becomes an unexpected wallet prompt.
    if (response.status !== 401) {
      const failure = await parseError(response, 'Your listening session could not be checked. Please try again.');
      throw new KeyServiceError(failure.message, failure.code);
    }
    requireCaller();
    sessionCache.clear(signer.address, renewable.token);
  }
  try {
    if (!(await isDotifySessionAvailable())) {
      keyRequestSmokeFields(observation, signer, chainId, { phase: 'session-unavailable', path: 'session' });
      throw sessionUnavailable();
    }
  } catch (error) {
    keyRequestSmokeFields(observation, signer, chainId, {
      phase: 'session-error',
      path: 'session',
      code: error instanceof KeyServiceError ? error.code : 'SESSION_CAPABILITY_ERROR',
      error: errorText(error)
    });
    throw error;
  }

  let smokePublished = false;
  let approved = false;
  try {
    requireCaller();
    const { nonce, expiresAt } = await requestNonce(signer.address, chainId);
    const activeSigner = requireCaller().signer;
    const signature = await activeSigner.signMessage(buildSignInMessage({ requester: activeSigner.address, chainId, nonce, expiresAt }));
    // A canceled prompt has sent no exchange and must not latch a failure.
    requireCaller();
    approved = true;

    const res = await fetch(`${API_URL}/api/auth/session`, {
      method: 'POST',
      signal: keyServiceTimeout(),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: activeSigner.address,
        signature,
        nonce,
        chainId,
        expiresAt,
        ...productSignatureFields(activeSigner)
      })
    });

    // A missing session route fails closed. Never replace SIGN_IN with a
    // second, per-track signature.
    if (res.status === 404) {
      sessionCapability = { available: false, expiresAt: Date.now() + 30_000 };
      smokePublished = true;
      keyRequestSmokeFields(observation, signer, chainId, { phase: 'session-unavailable', path: 'session', status: res.status });
      throw sessionUnavailable();
    }
    if (!res.ok) {
      sessionCapability = null;
      const { message, code } = await parseError(res, `Sign-in failed (${res.status})`);
      smokePublished = true;
      keyRequestSmokeFields(observation, signer, chainId, { phase: 'session-rejected', path: 'session', status: res.status, code, error: message });
      throw new KeyServiceError(message, code);
    }

    const body = (await res.json()) as { sessionToken: string; expiresAt: string; revocableUntil?: string };
    if (!isCurrent()) {
      sessionRevocations.add(signer.address, { token: body.sessionToken, expiresAt: body.expiresAt, revocableUntil: body.revocableUntil });
      // Disconnect stays authoritative even if durable revocation must retry.
      await retryPendingSessionRevocations().catch(() => {});
      assertCurrent();
    }
    sessionCache.store(scope, { token: body.sessionToken, expiresAt: body.expiresAt, revocableUntil: body.revocableUntil });
    interruptedSignIns.delete(sessionCache.keyFor(scope));
    keyRequestSmokeFields(observation, signer, chainId, { phase: 'session-created', path: 'session' });
    return body.sessionToken;
  } catch (error) {
    let playbackError = error;
    if (approved && isCurrent()) {
      const interruption = new KeyServiceError(
        'Your listening sign-in could not be completed. Reconnect your account to confirm a new session.',
        'SESSION_SIGN_IN_INTERRUPTED'
      );
      playbackError = interruption;
      interruptedSignIns.set(sessionCache.keyFor(scope), {
        address: signer.address.toLowerCase(),
        error: interruption
      });
    }
    if (!smokePublished) {
      keyRequestSmokeFields(observation, signer, chainId, {
        phase: 'session-error',
        path: 'session',
        code: error instanceof KeyServiceError ? error.code : 'SESSION_SIGNING_ERROR',
        error: errorText(error)
      });
    }
    throw playbackError;
  }
}

/** Reuse one in-flight SIGN_IN request across simultaneous artist uploads. */
export async function ensureDotifySessionForSigner(signer: KeyRequestSigner, chainId: number, isCurrent?: () => boolean): Promise<string | null> {
  interruptedSignIns.delete(sessionCache.keyFor(sessionScope(signer, chainId)));
  return getOrCreateDotifySession(signer, chainId, { capture: startProductCdmObservation(), isCurrent });
}

async function getOrCreateDotifySession(signer: KeyRequestSigner, chainId: number, observation: KeyObservation): Promise<string | null> {
  const interrupted = interruptedSignIns.get(sessionCache.keyFor(sessionScope(signer, chainId)));
  if (interrupted) throw interrupted.error;
  const epoch = sessionEpochs.get(signer.address.toLowerCase()) ?? 0;
  const key = `${sessionCache.keyFor(sessionScope(signer, chainId))}:${epoch}`;
  const pending = sessionRequests.get(key);
  const caller = { signer, isCurrent: observation.isCurrent };
  if (pending) {
    pending.callers.push(caller);
    return pending.request;
  }

  const callers = [caller];
  const request = openDotifySessionForSigner(callers, chainId, epoch, observation).then(token => {
    if ((sessionEpochs.get(signer.address.toLowerCase()) ?? 0) !== epoch) {
      throw new KeyServiceError('Listening session cancelled after disconnect.', 'SESSION_CANCELLED');
    }
    return token;
  });
  sessionRequests.set(key, { callers, request });
  try {
    return await request;
  } finally {
    if (sessionRequests.get(key)?.request === request) sessionRequests.delete(key);
  }
}

export async function ensureDotifySession(walletClient: WalletClient, chainId: number, isCurrent?: () => boolean): Promise<string | null> {
  const signer = toWalletSigner(walletClient);
  return signer ? ensureDotifySessionForSigner(signer, chainId, isCurrent) : null;
}

/** Stop local use immediately; retain inactive credentials until durable logout. */
export async function signOutOfDotifySession(address: string): Promise<void> {
  clearPreparedContentKeys();
  const key = address.toLowerCase();
  sessionEpochs.set(key, (sessionEpochs.get(key) ?? 0) + 1);
  for (const [scope, interrupted] of interruptedSignIns) {
    if (interrupted.address === key) interruptedSignIns.delete(scope);
  }
  sessionCache.clear(address, undefined, session => sessionRevocations.add(address, session));
  await retryPendingSessionRevocations();
}

/** Also used after reload, foreground return and network recovery. Never signs. */
export async function retryPendingSessionRevocations(): Promise<void> {
  if (!API_URL) return;
  if (!revocationRequest) {
    const request = flushPendingSessionRevocations()
      .catch(error => {
        for (const listener of pendingRevocationListeners) listener();
        throw error;
      })
      .finally(() => {
        if (revocationRequest === request) revocationRequest = null;
      });
    revocationRequest = request;
  }
  // The shared worker releases its slot before settling. A successful empty
  // worker can have gained entries in the same tick; every caller must cover
  // those too. Failures reject above and never resubmit in this loop.
  await revocationRequest;
  if (sessionRevocations.entries().length) await retryPendingSessionRevocations();
}

async function flushPendingSessionRevocations(): Promise<void> {
  const attempted = new Set<string>();
  for (;;) {
    const pending = sessionRevocations
      .entries()
      .filter(session => !attempted.has(session.token))
      .slice(0, 4);
    if (!pending.length) break;
    await Promise.all(
      pending.map(async session => {
        attempted.add(session.token);
        try {
          const res = await fetch(`${API_URL}/api/auth/logout`, {
            method: 'POST',
            signal: keyServiceTimeout(),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionToken: session.token })
          });
          if (res.ok) sessionRevocations.complete(session.token);
        } catch {
          // Retain the inactive token for the next explicit/lifecycle retry.
        }
      })
    );
  }
  if (sessionRevocations.entries().length)
    throw new KeyServiceError(
      'Your account is disconnected here, but server sign-out is not confirmed. Keep Dotify open and retry when connected.',
      'SESSION_LOGOUT_PENDING'
    );
}

function releaseIdentityRequestFields(release: ContentKeyReleaseIdentity | undefined): Record<string, string> {
  if (!release) return {};
  return {
    releaseId: release.releaseId,
    runtimeAddress: release.runtimeAddress,
    artistAddress: release.artistAddress,
    audioRef: release.audioRef,
    keyVersion: release.keyVersion
  };
}

async function requestKeyWithSession(
  contentHash: `0x${string}`,
  purpose: KeyRequestPurpose,
  sessionToken: string,
  release: ContentKeyReleaseIdentity | undefined
): Promise<Response> {
  return fetch(`${API_URL}/api/tracks/${contentHash}/key-request`, {
    method: 'POST',
    signal: keyServiceTimeout(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken, purpose, ...releaseIdentityRequestFields(release) })
  });
}

/** Session tokens only: per-track requests never sign an authorization.
 * The capture governs evidence only. The caller's lifetime controls signing,
 * key submission and retries even when no capture is running.
 */
export async function requestContentKey(
  request: ContentKeyRequest,
  capture: symbol | null = startProductCdmObservation(),
  isCurrent?: () => boolean
): Promise<ContentKeyResponse> {
  if (!API_URL) throw new KeyServiceError('Backend key service is not configured.', 'KEY_SERVICE_NOT_CONFIGURED');
  const signer = resolveRequestSigner(request);
  if (!signer) throw new KeyServiceError('Connect an account before requesting protected playback.', 'WALLET_REQUIRED');
  let generation = preparedKeyGeneration;
  const selectionCurrent = () => generation === preparedKeyGeneration && isCurrent?.() !== false;
  const observation = { capture, isCurrent: selectionCurrent };
  const assertSelectionCurrent = () => {
    if (!selectionCurrent()) throw selectionCancelled();
  };
  const assertIdentityCurrent = () => {
    if (generation !== preparedKeyGeneration) throw new KeyServiceError('Listening identity changed during preparation.', 'SESSION_CANCELLED');
  };
  assertSelectionCurrent();
  let token = await getOrCreateDotifySession(signer, request.chainId, observation);
  assertIdentityCurrent();
  if (!token) throw sessionUnavailable();
  const assertRequestCurrent = () => {
    assertIdentityCurrent();
    // Observe cross-tab replacement as well as local disconnect. A rejected old
    // token must not clear or renew a different, newer identity session.
    if (sessionCache.readRenewable(sessionScope(signer, request.chainId))?.token !== token)
      throw new KeyServiceError('Listening session changed during preparation.', 'SESSION_CANCELLED');
  };
  assertRequestCurrent();
  assertSelectionCurrent();
  let preparedScope = `${sessionCache.keyFor(sessionScope(signer, request.chainId))}:${token}`;
  let preparedEpoch = preparedKeys.bind(preparedScope);
  if (request.release) {
    const prepared = preparedKeys.read(preparedScope, { contentHash: request.contentHash, release: request.release }, request.purpose);
    if (prepared) return prepared;
  }
  try {
    let res = await requestKeyWithSession(request.contentHash, request.purpose, token, request.release);
    assertRequestCurrent();
    if (res.status === 401) {
      const failure = await parseError(res.clone(), 'Listening is temporarily unavailable.');
      assertRequestCurrent();
      // Service/proxy failures are not proof that the cached identity expired.
      if (RENEWABLE_SESSION_CODES.has(failure.code)) {
        assertSelectionCurrent();
        clearStoredSession(signer.address, token);
        generation = preparedKeyGeneration;
        token = await getOrCreateDotifySession(signer, request.chainId, observation);
        assertIdentityCurrent();
        if (!token) throw sessionUnavailable();
        assertRequestCurrent();
        assertSelectionCurrent();
        preparedScope = `${sessionCache.keyFor(sessionScope(signer, request.chainId))}:${token}`;
        preparedEpoch = preparedKeys.bind(preparedScope);
        res = await requestKeyWithSession(request.contentHash, request.purpose, token, request.release);
        assertRequestCurrent();
      }
    }
    if (!res.ok) {
      const { message, code } = await parseError(res, 'Protected listening is temporarily unavailable. Please try again.');
      assertRequestCurrent();
      if (res.status === 401 && RENEWABLE_SESSION_CODES.has(code)) {
        assertSelectionCurrent();
        clearStoredSession(signer.address, token);
        const failure = new KeyServiceError('Your listening session could not be renewed. Reconnect your account to try again.', 'SESSION_SIGN_IN_INTERRUPTED');
        interruptedSignIns.set(sessionCache.keyFor(sessionScope(signer, request.chainId)), { address: signer.address.toLowerCase(), error: failure });
        throw failure;
      }
      keyRequestSmokeFields(observation, signer, request.chainId, {
        phase: 'key-error',
        path: 'session',
        contentHash: request.contentHash,
        purpose: request.purpose,
        status: res.status,
        code,
        error: message
      });
      throw new KeyServiceError(message, code);
    }
    const body = (await res.json().catch((error: unknown) => {
      // JSON parser diagnostics can include bytes from the response.
      if (error instanceof SyntaxError) return null;
      throw error;
    })) as ContentKeyResponse | null;
    assertRequestCurrent();
    if (!preparedKeys.current(preparedScope, preparedEpoch) || existingDotifySession(signer, request.chainId) !== token)
      throw new KeyServiceError('Listening session changed during preparation.', 'SESSION_CANCELLED');
    if (body?.access !== 'denied' && (body?.access !== 'allowed' || !validContentKey(body.contentKey))) {
      // An unusable grant is a service failure. Never copy response material into evidence.
      const failure = new KeyServiceError('Protected listening is temporarily unavailable. Please try again.', 'KEY_SERVICE_ERROR');
      keyRequestSmokeFields(observation, signer, request.chainId, {
        phase: 'key-error',
        path: 'session',
        contentHash: request.contentHash,
        purpose: request.purpose,
        code: failure.code
      });
      throw failure;
    }
    if (body.access === 'allowed') assertSelectionCurrent();
    publishProductKeyResponseSmoke({
      observation,
      signer,
      chainId: request.chainId,
      contentHash: request.contentHash,
      purpose: request.purpose,
      path: 'session',
      response: body
    });
    return body;
  } catch (error) {
    if (!(error instanceof KeyServiceError))
      keyRequestSmokeFields(observation, signer, request.chainId, {
        phase: 'key-error',
        path: 'session',
        contentHash: request.contentHash,
        purpose: request.purpose,
        code: 'SESSION_KEY_REQUEST_ERROR',
        error: errorText(error)
      });
    throw error;
  }
}

/** A prepared grant is useful only while its exact identity session is live. */
export function readPreparedContentKey(
  contentHash: `0x${string}`,
  release: ContentKeyReleaseIdentity | undefined,
  purpose: KeyRequestPurpose
): ContentKeyResponse | null {
  const current = preparedSession;
  if (!current || !release || existingDotifySession(current.signer, current.chainId) !== current.token) return null;
  return preparedKeys.read(current.scope, { contentHash, release }, purpose);
}

/** Speculation never opens/renews a session or invokes a wallet. Only an
 * existing identity token can prepare up to five individually checked grants. */
export async function prepareContentKeys(input: {
  signer?: KeyRequestSigner;
  walletClient?: WalletClient;
  chainId: number;
  purpose: KeyRequestPurpose;
  tracks: PreparedTrack[];
  signal?: AbortSignal;
}): Promise<void> {
  if (!API_URL || input.signal?.aborted) return;
  const signer = input.signer ?? (input.walletClient ? toWalletSigner(input.walletClient) : null);
  if (!signer) return;
  const token = existingDotifySession(signer, input.chainId);
  if (!token) return;
  const scope = `${sessionCache.keyFor(sessionScope(signer, input.chainId))}:${token}`;
  const epoch = preparedKeys.bind(scope);
  const revision = batchRevision;
  const batchCurrent = () =>
    !input.signal?.aborted && revision === batchRevision && preparedKeys.current(scope, epoch) && existingDotifySession(signer, input.chainId) === token;
  preparedSession = { signer, chainId: input.chainId, token, scope };
  const tracks = [...new Map(input.tracks.map(track => [preparedTrackKey(track, input.purpose), track])).values()]
    .filter(track => !preparedKeys.read(scope, track, input.purpose, 10_000))
    .slice(0, 5);
  if (!tracks.length) return;
  const started = Date.now();
  const response = await fetch(`${API_URL}/api/tracks/keys/prepare`, {
    method: 'POST',
    signal: input.signal ? AbortSignal.any([input.signal, keyServiceTimeout()]) : keyServiceTimeout(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionToken: token, purpose: input.purpose, tracks: tracks.map(track => ({ contentHash: track.contentHash, ...track.release })) })
  });
  if (!response.ok) {
    if (response.status === 401) {
      const failure = await parseError(response, 'Queue preparation unavailable.');
      if (RENEWABLE_SESSION_CODES.has(failure.code) && batchCurrent()) clearStoredSession(signer.address, token);
    }
    return;
  }
  const body = (await response.json()) as { expiresAt: string; tracks: Array<ContentKeyResponse & { contentHash: string; releaseId: string }> };
  if (!batchCurrent()) return;
  const until = Math.min(started + 30_000, Date.parse(body.expiresAt));
  if (!Number.isFinite(until) || !Array.isArray(body.tracks)) return;
  for (const track of tracks) {
    const result = body.tracks.find(
      result =>
        result.contentHash?.toLowerCase() === track.contentHash.toLowerCase() && result.releaseId?.toLowerCase() === track.release.releaseId.toLowerCase()
    );
    if (
      result?.access === 'allowed' &&
      result.playbackMode === 'full' &&
      validContentKey(result.contentKey) &&
      result.runtime?.toLowerCase() === track.release.runtimeAddress.toLowerCase()
    )
      preparedKeys.store(scope, epoch, track, input.purpose, result, until);
  }
}

/**
 * Request the content key for a Free track. No wallet, no signature, no
 * session: the backend verifies on-chain that the track's current access mode
 * grants access to everyone, and only then releases the key. Free must feel
 * free - a guest without a wallet can play a Free track.
 */
export async function requestFreeContentKey(
  contentHash: `0x${string}`,
  release?: ContentKeyReleaseIdentity,
  purpose: KeyRequestPurpose = 'individual'
): Promise<ContentKeyResponse> {
  if (!API_URL) {
    throw new KeyServiceError('Backend key service is not configured (VITE_DOTIFY_API_URL).', 'KEY_SERVICE_NOT_CONFIGURED');
  }

  const prepared = readPreparedContentKey(contentHash, release, purpose);
  if (prepared) return prepared;
  const res = await fetch(`${API_URL}/api/tracks/${contentHash}/free-key`, {
    method: 'POST',
    signal: keyServiceTimeout(),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(releaseIdentityRequestFields(release))
  });

  if (!res.ok) {
    const { message, code } = await parseError(res, `Free key request failed (${res.status})`);
    throw new KeyServiceError(message, code);
  }

  return (await res.json()) as ContentKeyResponse;
}
