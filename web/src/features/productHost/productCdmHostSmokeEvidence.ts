import { observedRecovery } from '../../../shared/observed-recovery.mjs';
import { normalizeIpfsCid } from '../../shared/utils/ipfsCid';
import { readProductHostInfo, sanitizeHostSoftwareObservation, type HostSoftwareObservation } from './productHostInfo';
import { validProductHostVersion, type ProductRoomHostSurface } from './productRoomSmokeEvidence';

export const PRODUCT_CDM_PAYMENT_SMOKE_EVENT = 'dotify:product-cdm-payment-smoke';
export const PRODUCT_HOST_KEY_SMOKE_EVENT = 'dotify:product-host-key-smoke';
export const PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT = 'dotify:product-cdm-host-smoke-evidence';
export const PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY = 'dotify:product-cdm-host-smoke-evidence:v2';

const PRODUCT_SR25519_SIGNATURE_SCHEME = 'product-sr25519-v1';
const MAX_STORED_EVENTS = 40;

export type ProductCdmHostSmokeTone = 'ok' | 'warning' | 'error' | 'unknown';
export type ProductHostKeySmokePhase =
  | 'session-created'
  | 'session-unavailable'
  | 'session-rejected'
  | 'session-error'
  | 'key-allowed'
  | 'key-denied'
  | 'key-error';

export type ProductCdmPaymentSmokeMetric = {
  txHash: `0x${string}`;
  runtimeAddress: `0x${string}`;
  contentHash: `0x${string}`;
  listenerAddress: `0x${string}`;
  amountPlanck: string;
  hasPaid: boolean | null;
  canAccess: boolean | null;
  attempts: number;
  ok: boolean;
  error: string | null;
  timestamp: number;
};

export type ProductHostKeySmokeMetric = {
  phase: ProductHostKeySmokePhase;
  path: 'session' | 'per-request';
  signatureScheme: typeof PRODUCT_SR25519_SIGNATURE_SCHEME;
  address: `0x${string}`;
  productPublicKey: `0x${string}`;
  chainId: number;
  purpose?: 'individual' | 'room_host';
  contentHash?: `0x${string}`;
  access?: 'allowed' | 'denied';
  playbackMode?: 'full';
  runtime?: `0x${string}`;
  status?: number;
  code?: string;
  error?: string | null;
  timestamp: number;
};

// An entitlement read proves neither a new transfer nor host approval.
export type ProductAccessReadbackMetric = {
  recoveredTxHash?: `0x${string}`;
  runtimeAddress: `0x${string}`;
  contentHash: `0x${string}`;
  listenerAddress: `0x${string}`;
  chainId: number;
  hasPaid: boolean | null;
  canAccess: boolean | null;
  timestamp: number;
};

export type ProductCdmHostOperatorObservation = {
  kind: 'operator-observation';
  observation: 'host-approval-explicit';
  ok: boolean;
  timestamp: number;
};

export type ProductCdmHostSmokeEvent =
  | ({ kind: 'payment' } & ProductCdmPaymentSmokeMetric)
  | ({ kind: 'access-readback' } & ProductAccessReadbackMetric)
  | ({ kind: 'key' } & ProductHostKeySmokeMetric)
  | ProductCdmHostOperatorObservation;

export type ProductCdmHostSmokeContext = {
  buildSha: string | null;
  productAppVersion: string | null;
  deployedCid: string | null;
  productId: string;
  publicAppUrl: string | null;
  cdmRegistry: string | null;
  productHostMode: string;
  productHostStatus: string;
  runtimeAdapterKind: string;
  walletMethod: string | null;
  listenerAddress: string | null;
  substrateAddress: string | null;
  productPublicKey: string | null;
  expectedChainId: number | null;
  apiConfigured: boolean;
};

export type ProductCdmHostSmokeCheck = {
  id: string;
  label: string;
  tone: ProductCdmHostSmokeTone;
  detail: string;
};

export type ProductCdmHostSmokeCandidate = {
  gitSha: string | null;
  productAppVersion: string | null;
  deployedCid: string | null;
};

export type ProductCdmHostSmokeEvidence = {
  schemaVersion: 2;
  capturedAt: string;
  candidate: ProductCdmHostSmokeCandidate;
  hostSurface: ProductRoomHostSurface | null;
  hostVersion: string | null;
  summary: { tone: ProductCdmHostSmokeTone; label: string; problemCount: number };
  context: ProductCdmHostSmokeContext;
  checks: ProductCdmHostSmokeCheck[];
  events: ProductCdmHostSmokeEvent[];
  limitations: string[];
};

export type ProductCdmHostSmokeSessionCandidate = {
  gitSha: string;
  productAppVersion: string;
  deployedCid: string;
  host?: { surface: ProductRoomHostSurface; version: string };
};

export type ProductCdmHostSmokeSession = {
  schemaVersion: 2;
  startedAt: string;
  candidate: ProductCdmHostSmokeSessionCandidate;
  events: ProductCdmHostSmokeEvent[];
};

type SmokeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

// sessionStorage survives reloads and may be copied into a new tab. Only an
// explicit bind in this document activates the saved evidence for collection.
let activeCapture: { target: SmokeStorage; raw: string; session: ProductCdmHostSmokeSession } | null = null;
let captureGeneration = Symbol();
const failedResets = new WeakSet<SmokeStorage>();

/** Stop collection immediately without removing the private, tab-scoped draft. */
export function suspendProductCdmCapture(): void {
  activeCapture = null;
  captureGeneration = Symbol();
}

function beginBinding(): symbol {
  suspendProductCdmCapture();
  // A page returning from the back-forward cache keeps its module state.
  if (typeof window !== 'undefined') window.addEventListener?.('pagehide', suspendProductCdmCapture, { once: true });
  return captureGeneration;
}

function getSmokeStorage(storage?: SmokeStorage | null): SmokeStorage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isHexString(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[0-9a-fA-F]+$/.test(value);
}

function isFullGitSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
}

function isProductAppVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\[\d+(?:, \d+)*\]$/.test(value);
}

function text(value: unknown, maxLength = 240): string | undefined {
  if (typeof value !== 'string') return undefined;
  const redacted = value
    .replace(/0x[0-9a-fA-F]{64,}/g, '<redacted-hex>')
    .replace(/[A-Za-z0-9_-]{48,}/g, '<redacted-token>')
    .trim();
  return redacted.length > maxLength ? `${redacted.slice(0, maxLength - 1)}...` : redacted;
}

function nullableBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function optionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function validTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function optionalPurpose(value: unknown): ProductHostKeySmokeMetric['purpose'] | undefined {
  return value === 'individual' || value === 'room_host' ? value : undefined;
}

function optionalAccess(value: unknown): ProductHostKeySmokeMetric['access'] | undefined {
  return value === 'allowed' || value === 'denied' ? value : undefined;
}

function optionalPlaybackMode(value: unknown): ProductHostKeySmokeMetric['playbackMode'] | undefined {
  return value === 'full' ? value : undefined;
}

function optionalPath(value: unknown): ProductHostKeySmokeMetric['path'] | null {
  return value === 'session' || value === 'per-request' ? value : null;
}

function optionalKeyPhase(value: unknown): ProductHostKeySmokePhase | null {
  if (
    value === 'session-created' ||
    value === 'session-unavailable' ||
    value === 'session-rejected' ||
    value === 'session-error' ||
    value === 'key-allowed' ||
    value === 'key-denied' ||
    value === 'key-error'
  ) {
    return value;
  }
  return null;
}

function amountPlanckText(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.trunc(value)).toString();
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  return '0';
}

export function normalizeProductCdmPaymentSmokeDetail(detail: unknown): ProductCdmPaymentSmokeMetric | null {
  if (!isRecord(detail)) return null;
  if (!isHexString(detail.txHash) || !isHexString(detail.runtimeAddress) || !isHexString(detail.contentHash) || !isHexString(detail.listenerAddress)) {
    return null;
  }
  if (typeof detail.ok !== 'boolean' || !validTimestamp(detail.timestamp)) return null;

  return {
    txHash: detail.txHash,
    runtimeAddress: detail.runtimeAddress,
    contentHash: detail.contentHash,
    listenerAddress: detail.listenerAddress,
    amountPlanck: amountPlanckText(detail.amountPlanck),
    hasPaid: nullableBoolean(detail.hasPaid),
    canAccess: nullableBoolean(detail.canAccess),
    attempts: Math.max(0, Math.trunc(numberOr(detail.attempts, 0))),
    ok: detail.ok,
    error: text(detail.error) ?? null,
    timestamp: detail.timestamp
  };
}

export function normalizeProductHostKeySmokeDetail(detail: unknown): ProductHostKeySmokeMetric | null {
  if (!isRecord(detail)) return null;
  const phase = optionalKeyPhase(detail.phase);
  const path = optionalPath(detail.path);
  if (!phase || !path || !validTimestamp(detail.timestamp)) return null;
  if (detail.signatureScheme !== PRODUCT_SR25519_SIGNATURE_SCHEME) return null;
  if (!isHexString(detail.address) || !isHexString(detail.productPublicKey)) return null;

  return {
    phase,
    path,
    signatureScheme: PRODUCT_SR25519_SIGNATURE_SCHEME,
    address: detail.address,
    productPublicKey: detail.productPublicKey,
    chainId: Math.trunc(numberOr(detail.chainId, 0)),
    purpose: optionalPurpose(detail.purpose),
    contentHash: isHexString(detail.contentHash) ? detail.contentHash : undefined,
    access: optionalAccess(detail.access),
    playbackMode: optionalPlaybackMode(detail.playbackMode),
    runtime: isHexString(detail.runtime) ? detail.runtime : undefined,
    status: optionalNumber(detail.status),
    code: text(detail.code, 80),
    error: text(detail.error) ?? null,
    timestamp: detail.timestamp
  };
}

function normalizeOperatorObservation(detail: unknown): ProductCdmHostOperatorObservation | null {
  if (!isRecord(detail) || !validTimestamp(detail.timestamp)) return null;
  if (detail.kind !== 'operator-observation' || detail.observation !== 'host-approval-explicit' || typeof detail.ok !== 'boolean') return null;
  return {
    kind: 'operator-observation',
    observation: 'host-approval-explicit',
    ok: detail.ok,
    timestamp: detail.timestamp
  };
}

function normalizeSmokeEvent(event: unknown): ProductCdmHostSmokeEvent | null {
  if (!isRecord(event)) return null;
  if (event.kind === 'access-readback') {
    if (
      typeof event.runtimeAddress !== 'string' ||
      !/^0x[\da-f]{40}$/i.test(event.runtimeAddress) ||
      typeof event.listenerAddress !== 'string' ||
      !/^0x[\da-f]{40}$/i.test(event.listenerAddress) ||
      typeof event.contentHash !== 'string' ||
      !/^0x[\da-f]{64}$/i.test(event.contentHash) ||
      typeof event.chainId !== 'number' ||
      !Number.isSafeInteger(event.chainId) ||
      event.chainId <= 0 ||
      !validTimestamp(event.timestamp)
    )
      return null;
    return {
      kind: 'access-readback',
      ...(typeof event.recoveredTxHash === 'string' && /^0x[\da-f]{64}$/i.test(event.recoveredTxHash)
        ? { recoveredTxHash: event.recoveredTxHash as `0x${string}` }
        : {}),
      runtimeAddress: event.runtimeAddress as `0x${string}`,
      contentHash: event.contentHash as `0x${string}`,
      listenerAddress: event.listenerAddress as `0x${string}`,
      chainId: event.chainId,
      hasPaid: nullableBoolean(event.hasPaid),
      canAccess: nullableBoolean(event.canAccess),
      timestamp: event.timestamp
    };
  }
  if (event.kind === 'payment') {
    const metric = normalizeProductCdmPaymentSmokeDetail(event);
    return metric ? { kind: 'payment', ...metric } : null;
  }
  if (event.kind === 'key') {
    const metric = normalizeProductHostKeySmokeDetail(event);
    return metric ? { kind: 'key', ...metric } : null;
  }
  return normalizeOperatorObservation(event);
}

export function appendProductCdmHostSmokeEvent(
  events: ProductCdmHostSmokeEvent[],
  event: ProductCdmHostSmokeEvent,
  limit = MAX_STORED_EVENTS
): ProductCdmHostSmokeEvent[] {
  return [...events, event].slice(-limit);
}

function normalizeHost(value: unknown): ProductCdmHostSmokeSessionCandidate['host'] {
  if (!isRecord(value) || (value.surface !== 'product-desktop' && value.surface !== 'product-web-gateway')) return;
  if (!validProductHostVersion(value.version)) return;
  return { surface: value.surface, version: value.version };
}

function supportsHostCapture(context: ProductCdmHostSmokeContext): boolean {
  return context.productHostMode === 'required' && context.productHostStatus === 'available' && context.runtimeAdapterKind === 'product-cdm';
}

function normalizeSessionCandidate(value: unknown): ProductCdmHostSmokeSessionCandidate | null {
  if (!isRecord(value) || !isFullGitSha(value.gitSha) || !isProductAppVersion(value.productAppVersion)) return null;
  const deployedCid = normalizeIpfsCid(value.deployedCid);
  const host = normalizeHost(value.host);
  return deployedCid ? { gitSha: value.gitSha, productAppVersion: value.productAppVersion, deployedCid, ...(host ? { host } : {}) } : null;
}

function candidateFromContext(context: ProductCdmHostSmokeContext, observation?: HostSoftwareObservation | null): ProductCdmHostSmokeSessionCandidate | null {
  // Capture software attribution at bind time only. Neither the Room draft nor
  // the browser environment can identify which Host exercised a payment.
  const info = sanitizeHostSoftwareObservation(observation);
  const reported = supportsHostCapture(context) && info?.status === 'reported' ? info : null;
  const surface = reported?.platform === 'Desktop' ? 'product-desktop' : reported?.platform === 'Web' ? 'product-web-gateway' : null;
  return normalizeSessionCandidate({
    gitSha: context.buildSha,
    productAppVersion: context.productAppVersion,
    deployedCid: context.deployedCid,
    host: { surface, version: reported?.version }
  });
}

function sameSessionCandidate(left: ProductCdmHostSmokeSessionCandidate, right: ProductCdmHostSmokeSessionCandidate): boolean {
  return (
    left.gitSha === right.gitSha &&
    left.productAppVersion === right.productAppVersion &&
    left.deployedCid === right.deployedCid &&
    left.host?.surface === right.host?.surface &&
    left.host?.version === right.host?.version
  );
}

function matchesCurrentBuild(candidate: ProductCdmHostSmokeSessionCandidate): boolean {
  const buildSha = String(import.meta.env.VITE_DOTIFY_BUILD_SHA ?? '').trim();
  const productAppVersion = String(import.meta.env.VITE_DOTIFY_PRODUCT_APP_VERSION ?? '').trim();
  if (isFullGitSha(buildSha) && candidate.gitSha !== buildSha) return false;
  if (isProductAppVersion(productAppVersion) && candidate.productAppVersion !== productAppVersion) return false;
  return true;
}

function readStoredSession(target: SmokeStorage): ProductCdmHostSmokeSession | null | undefined {
  if (failedResets.has(target)) return null;
  let raw: string | null;
  try {
    raw = target.getItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY);
  } catch {
    // Unknown storage state must not be overwritten as an empty session.
    return undefined;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !isRecord(parsed) ||
      parsed.schemaVersion !== 2 ||
      typeof parsed.startedAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.startedAt)) ||
      !Array.isArray(parsed.events)
    ) {
      return null;
    }
    const candidate = normalizeSessionCandidate(parsed.candidate);
    if (!candidate || !matchesCurrentBuild(candidate)) {
      return null;
    }
    const events = parsed.events.map(normalizeSmokeEvent);
    if (!events.every(event => event !== null)) return null;
    return {
      schemaVersion: 2,
      startedAt: parsed.startedAt,
      candidate,
      events
    };
  } catch {
    return null;
  }
}

export function getSavedProductCdmDeploymentCid(storage?: SmokeStorage | null): string | null {
  const target = getSmokeStorage(storage);
  return target ? (readStoredSession(target)?.candidate.deployedCid ?? null) : null;
}

export function getProductCdmHostSmokeSession(storage?: SmokeStorage | null): ProductCdmHostSmokeSession | null {
  if (!activeCapture) return null;
  const target = getSmokeStorage(storage);
  try {
    if (target === activeCapture.target && target.getItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY) === activeCapture.raw) return activeCapture.session;
  } catch {
    // A disconnected or replaced store needs an explicit bind before reuse.
  }
  suspendProductCdmCapture();
  return null;
}

// Hold this only in memory across an asynchronous operation. An identical
// deployment can be rebound while a payment or key response is outstanding.
export function startProductCdmObservation(storage?: SmokeStorage | null): symbol | null {
  return getProductCdmHostSmokeSession(storage) ? captureGeneration : null;
}

export function isCurrentProductCdmObservation(token: symbol | null, storage?: SmokeStorage | null): boolean {
  return token === captureGeneration && getProductCdmHostSmokeSession(storage) !== null;
}

function writeProductCdmHostSmokeSession(session: ProductCdmHostSmokeSession, target: SmokeStorage): boolean {
  activeCapture = null;
  try {
    const raw = JSON.stringify(session);
    target.setItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY, raw);
    if (target.getItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY) !== raw) return false;
    failedResets.delete(target);
    activeCapture = { target, raw, session };
    return true;
  } catch {
    return false;
  }
}

export function getProductCdmHostSmokeSessionCandidate(storage?: SmokeStorage | null): ProductCdmHostSmokeSessionCandidate | null {
  return getProductCdmHostSmokeSession(storage)?.candidate ?? null;
}

export function bindProductCdmHostSmokeCandidate(
  context: ProductCdmHostSmokeContext,
  storage?: SmokeStorage | null,
  observation?: HostSoftwareObservation | null
): ProductCdmHostSmokeSession | null {
  beginBinding();
  const target = getSmokeStorage(storage);
  const candidate = candidateFromContext(context, observation);
  if (!target || !candidate || !matchesCurrentBuild(candidate)) return null;
  const existing = readStoredSession(target);
  // An unavailable Host must neither resume nor erase a prior attributed run.
  if (existing === undefined || (existing?.candidate.host && !candidate.host)) return null;
  const session: ProductCdmHostSmokeSession =
    existing && sameSessionCandidate(existing.candidate, candidate)
      ? existing
      : { schemaVersion: 2, startedAt: new Date().toISOString(), candidate, events: [] };
  return writeProductCdmHostSmokeSession(session, target) ? session : null;
}

// Only an explicit bind reads public Host software. A reset or a closed panel
// cancels this observation without touching the shared Host transport.
export async function captureProductCdmHostSmokeCandidate(
  context: ProductCdmHostSmokeContext,
  signal: AbortSignal,
  storage?: SmokeStorage | null,
  read = readProductHostInfo
): Promise<ProductCdmHostSmokeSession | null> {
  if (signal.aborted) return null;
  const generation = beginBinding();
  const cleanBuild = import.meta.env.PROD && import.meta.env.VITE_DOTIFY_BUILD_CLEAN === 'true' && import.meta.env.VITE_E2E_READINESS_PANEL !== 'true';
  const observation = cleanBuild && supportsHostCapture(context) ? await read(signal) : null;
  if (signal.aborted || generation !== captureGeneration) return null;
  return bindProductCdmHostSmokeCandidate(context, storage, observation);
}

export function readProductCdmHostSmokeEvents(storage?: SmokeStorage | null): ProductCdmHostSmokeEvent[] {
  return getProductCdmHostSmokeSession(storage)?.events ?? [];
}

export function recordProductCdmHostSmokeEvent(event: ProductCdmHostSmokeEvent, storage?: SmokeStorage | null): ProductCdmHostSmokeEvent[] {
  const target = getSmokeStorage(storage);
  const session = getProductCdmHostSmokeSession(target);
  if (!target || !session) return [];
  const normalized = normalizeSmokeEvent(event);
  if (!normalized) return session.events;
  const next = appendProductCdmHostSmokeEvent(session.events, normalized);
  if (writeProductCdmHostSmokeSession({ ...session, events: next }, target)) return next;
  // A failed append can leave an older positive result after a denial.
  clearProductCdmHostSmokeEvents(target);
  return [];
}

export function clearProductCdmHostSmokeEvents(storage?: SmokeStorage | null): boolean {
  suspendProductCdmCapture();
  const target = getSmokeStorage(storage);
  if (!target) return false;
  failedResets.add(target);
  try {
    target.removeItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY);
    if (target.getItem(PRODUCT_CDM_HOST_SMOKE_STORAGE_KEY) !== null) return false;
    failedResets.delete(target);
    return true;
  } catch {
    return false;
  }
}

function dispatchSmokeEvent(eventName: string, detail: unknown): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent(eventName, { detail }));
}

function shouldLogSmokeMetrics(): boolean {
  return Boolean(import.meta.env.DEV && import.meta.env.MODE !== 'test');
}

export function publishProductCdmPaymentSmokeMetric(metric: ProductCdmPaymentSmokeMetric): void {
  const normalized = normalizeProductCdmPaymentSmokeDetail(metric);
  if (!normalized) return;
  recordProductCdmHostSmokeEvent({ kind: 'payment', ...normalized });
  dispatchSmokeEvent(PRODUCT_CDM_PAYMENT_SMOKE_EVENT, normalized);
  dispatchSmokeEvent(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, { kind: 'payment' });
  if (shouldLogSmokeMetrics()) {
    console.info('[dotify.product-cdm.payment-smoke]', normalized);
  }
}

export function publishProductHostKeySmokeMetric(metric: ProductHostKeySmokeMetric): void {
  const normalized = normalizeProductHostKeySmokeDetail(metric);
  if (!normalized) return;
  recordProductCdmHostSmokeEvent({ kind: 'key', ...normalized });
  dispatchSmokeEvent(PRODUCT_HOST_KEY_SMOKE_EVENT, normalized);
  dispatchSmokeEvent(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, { kind: 'key' });
  if (shouldLogSmokeMetrics()) {
    console.info('[dotify.product-host.key-smoke]', normalized);
  }
}

export function publishProductAccessReadbackMetric(metric: ProductAccessReadbackMetric): void {
  recordProductCdmHostSmokeEvent({ kind: 'access-readback', ...metric });
  dispatchSmokeEvent(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, { kind: 'access-readback' });
}

// Record a read-only retry only if this capture already observed the original
// transaction and its unsuccessful verification. Keep both facts in order.
export function recordPaymentRecovery(metric: ProductAccessReadbackMetric & { recoveredTxHash: `0x${string}` }) {
  const events = readProductCdmHostSmokeEvents();
  const read = { kind: 'access-readback' as const, ...metric };
  if (observedRecovery(latestEvent(events, 'payment'), [...events, read], metric.chainId)) publishProductAccessReadbackMetric(metric);
}

export function recordProductCdmHostApprovalObservation(ok: boolean): ProductCdmHostOperatorObservation {
  const event: ProductCdmHostOperatorObservation = {
    kind: 'operator-observation',
    observation: 'host-approval-explicit',
    ok,
    timestamp: Date.now()
  };
  recordProductCdmHostSmokeEvent(event);
  dispatchSmokeEvent(PRODUCT_CDM_HOST_SMOKE_EVIDENCE_EVENT, event);
  return event;
}

function latestEvent<T extends ProductCdmHostSmokeEvent['kind']>(
  events: ProductCdmHostSmokeEvent[],
  kind: T
): Extract<ProductCdmHostSmokeEvent, { kind: T }> | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event.kind === kind) return event as Extract<ProductCdmHostSmokeEvent, { kind: T }>;
  }
  return null;
}

function latestKeyEvent(events: ProductCdmHostSmokeEvent[]): Extract<ProductCdmHostSmokeEvent, { kind: 'key' }> | null {
  return latestEvent(events, 'key');
}

export function productCdmHostApprovalObserved(events: ProductCdmHostSmokeEvent[]): boolean {
  const payment = latestEvent(events, 'payment');
  const mark = latestEvent(events, 'operator-observation');
  return Boolean(
    payment &&
    mark?.observation === 'host-approval-explicit' &&
    mark.ok === true &&
    validTimestamp(payment.timestamp) &&
    validTimestamp(mark.timestamp) &&
    events.lastIndexOf(mark) > events.lastIndexOf(payment) &&
    mark.timestamp >= payment.timestamp
  );
}

function sameAddress(left?: string | null, right?: string | null): boolean {
  return Boolean(left && right && left.toLowerCase() === right.toLowerCase());
}

function paymentReadbackCheck(payment: Extract<ProductCdmHostSmokeEvent, { kind: 'payment' }> | null, recovered: boolean): ProductCdmHostSmokeCheck {
  if (!payment) {
    return {
      id: 'payment-readback',
      label: 'Payment read-back',
      tone: 'unknown',
      detail: 'No Product CDM payment smoke event has been captured in this browser session.'
    };
  }
  if (recovered || (payment.ok && payment.hasPaid === true && payment.canAccess === true)) {
    return {
      id: 'payment-readback',
      label: 'Payment read-back',
      tone: 'ok',
      detail: recovered
        ? 'Paid access verified on a later check of the same transaction. No new payment was sent.'
        : `Runtime read-back passed after ${payment.attempts} attempt${payment.attempts === 1 ? '' : 's'} for ${payment.contentHash}.`
    };
  }
  return {
    id: 'payment-readback',
    label: 'Payment read-back',
    tone: 'error',
    detail: payment.error ?? 'Product CDM payment was included, but runtime access was not verified.'
  };
}

function keyReleaseCheck(
  events: ProductCdmHostSmokeEvent[],
  access: Extract<ProductCdmHostSmokeEvent, { kind: 'payment' | 'access-readback' }> | null,
  context: ProductCdmHostSmokeContext
): ProductCdmHostSmokeCheck {
  const latest = latestKeyEvent(events);
  if (!latest) {
    return {
      id: 'backend-key',
      label: 'Backend key release',
      tone: 'unknown',
      detail: 'No Product sr25519 key/session result has been captured yet.'
    };
  }
  // Failures carry the requested hash but no runtime. Select the last result
  // for this track before checking the fields that only a release provides.
  const result = events
    .slice(access ? events.lastIndexOf(access) + 1 : 0)
    .reverse()
    .find(
      (event): event is Extract<ProductCdmHostSmokeEvent, { kind: 'key' }> =>
        event.kind === 'key' &&
        (event.phase === 'key-allowed' || event.phase === 'key-denied' || event.phase === 'key-error') &&
        (!access || sameAddress(event.contentHash, access.contentHash))
    );
  if (result?.phase === 'key-error' || result?.phase === 'key-denied') {
    return {
      id: 'backend-key',
      label: 'Backend key release',
      tone: 'error',
      detail: result.code ? `${result.phase} (${result.code})` : (result.error ?? result.phase)
    };
  }
  const payment = latestEvent(events, 'payment');
  if (
    result?.phase === 'key-allowed' &&
    access &&
    result.access === 'allowed' &&
    result.playbackMode === 'full' &&
    result.chainId === context.expectedChainId &&
    sameAddress(result.address, context.listenerAddress) &&
    sameAddress(result.productPublicKey, context.productPublicKey) &&
    (!payment ||
      (access.timestamp >= payment.timestamp &&
        sameAddress(access.runtimeAddress, payment.runtimeAddress) &&
        sameAddress(access.contentHash, payment.contentHash))) &&
    result.timestamp >= access.timestamp &&
    sameAddress(result.address, access.listenerAddress) &&
    sameAddress(result.runtime, access.runtimeAddress)
  ) {
    return {
      id: 'backend-key',
      label: 'Backend key release',
      tone: 'ok',
      detail: `Backend released full access through ${result.path} Product sr25519 identity.`
    };
  }
  if (events.some(event => event.kind === 'key' && event.phase === 'key-allowed')) {
    return {
      id: 'backend-key',
      label: 'Backend key release',
      tone: 'warning',
      detail: 'A key request passed, but not after a matching account, network, runtime and track read-back.'
    };
  }
  return {
    id: 'backend-key',
    label: 'Backend key release',
    tone: 'unknown',
    detail: latest.phase === 'session-created' ? 'Product session opened; play the protected track to capture key release.' : latest.phase
  };
}

export function summarizeProductCdmHostSmokeChecks(context: ProductCdmHostSmokeContext, events: ProductCdmHostSmokeEvent[]): ProductCdmHostSmokeCheck[] {
  const payment = latestEvent(events, 'payment');
  const access = [...events].reverse().find(event => event.kind === 'payment' || event.kind === 'access-readback');
  const latestKey = latestKeyEvent(events);
  const approved = productCdmHostApprovalObserved(events);
  const eventAddresses = events.flatMap(event => {
    if (event.kind === 'payment' || event.kind === 'access-readback') return [event.listenerAddress];
    if (event.kind === 'key') return [event.address];
    return [];
  });
  const hasAddressMismatch =
    Boolean(context.listenerAddress) && eventAddresses.some(address => address.toLowerCase() !== context.listenerAddress?.toLowerCase());

  const candidateComplete = isFullGitSha(context.buildSha) && isProductAppVersion(context.productAppVersion) && normalizeIpfsCid(context.deployedCid) !== null;
  const candidateInvalid = Boolean(context.deployedCid) && normalizeIpfsCid(context.deployedCid) === null;

  return [
    {
      id: 'candidate-identity',
      label: 'Deployed candidate',
      tone: candidateComplete ? 'ok' : candidateInvalid ? 'error' : 'unknown',
      detail: candidateComplete
        ? `${context.buildSha} ${context.productAppVersion} deployed as ${context.deployedCid}.`
        : candidateInvalid
          ? 'The deployed CID is not a valid IPFS CID.'
          : 'Paste the executable CID from the matching Product deployment before exporting evidence.'
    },
    {
      id: 'product-account',
      label: 'Product account',
      tone:
        context.walletMethod === 'product-host' && context.listenerAddress && context.productPublicKey
          ? 'ok'
          : context.productHostStatus === 'unavailable'
            ? 'error'
            : 'unknown',
      detail:
        context.walletMethod === 'product-host' && context.listenerAddress && context.productPublicKey
          ? `Connected ${context.listenerAddress} from Product public key ${context.productPublicKey}.`
          : 'Connect with Use Polkadot app inside the Product host before running the smoke.'
    },
    {
      id: 'product-cdm-adapter',
      label: 'Runtime adapter',
      tone: context.runtimeAdapterKind === 'product-cdm' ? 'ok' : 'warning',
      detail:
        context.runtimeAdapterKind === 'product-cdm'
          ? 'This build is using the Product CDM runtime adapter.'
          : `This build is using ${context.runtimeAdapterKind}; rebuild with VITE_DOTIFY_RUNTIME_ADAPTER=product-cdm for write smoke evidence.`
    },
    {
      id: 'host-approval',
      label: 'Host approval',
      tone: approved ? 'ok' : 'unknown',
      detail: approved
        ? 'Operator marked the host transaction approval prompt as explicit.'
        : 'Mark this after the Product host shows a transaction approval prompt.'
    },
    {
      id: 'native-value',
      label: 'Native value',
      tone: payment ? (payment.amountPlanck !== '0' ? 'ok' : 'warning') : 'unknown',
      detail: payment ? `Smoke event recorded amountPlanck=${payment.amountPlanck} for musicRoyPayAccess.` : 'No Product CDM payment amount captured yet.'
    },
    paymentReadbackCheck(payment, observedRecovery(payment, events, context.expectedChainId)),
    {
      id: 'access-readback',
      label: 'Existing paid access',
      tone: !access
        ? 'unknown'
        : access.hasPaid === true &&
            access.canAccess === true &&
            sameAddress(access.listenerAddress, context.listenerAddress) &&
            ('chainId' in access ? access.chainId === context.expectedChainId : access.ok)
          ? 'ok'
          : 'warning',
      detail: access
        ? `Runtime read-back: paid=${access.hasPaid}, access=${access.canAccess}. This alone does not prove a new payment or host approval.`
        : 'No runtime access read-back captured.'
    },
    keyReleaseCheck(events, access ?? null, context),
    {
      id: 'same-identity',
      label: 'Same identity',
      tone: hasAddressMismatch
        ? 'error'
        : eventAddresses.length > 0 && context.listenerAddress && latestKey?.productPublicKey === context.productPublicKey
          ? 'ok'
          : 'unknown',
      detail: hasAddressMismatch
        ? 'At least one captured Product event used a different H160 listener identity than the connected wallet.'
        : eventAddresses.length > 0 && context.listenerAddress
          ? 'Captured Product payment/key events use the connected H160 identity.'
          : 'No Product payment/key identity evidence has been captured yet.'
    }
  ];
}

export function summarizeProductCdmHostSmoke(checks: ProductCdmHostSmokeCheck[]): ProductCdmHostSmokeEvidence['summary'] {
  const problemCount = checks.filter(check => check.tone === 'error').length;
  if (problemCount > 0) return { tone: 'error', label: `${problemCount} failing`, problemCount };
  if (checks.every(check => check.tone === 'ok')) return { tone: 'ok', label: 'Evidence complete', problemCount: 0 };
  const pendingCount = checks.filter(check => check.tone === 'unknown' || check.tone === 'warning').length;
  return { tone: 'warning', label: `${pendingCount} pending`, problemCount: 0 };
}

function sanitizeContext(context: ProductCdmHostSmokeContext): ProductCdmHostSmokeContext {
  return {
    buildSha: context.buildSha,
    productAppVersion: context.productAppVersion,
    deployedCid: context.deployedCid,
    productId: context.productId,
    publicAppUrl: context.publicAppUrl,
    cdmRegistry: context.cdmRegistry,
    productHostMode: context.productHostMode,
    productHostStatus: context.productHostStatus,
    runtimeAdapterKind: context.runtimeAdapterKind,
    walletMethod: context.walletMethod,
    listenerAddress: context.listenerAddress,
    substrateAddress: context.substrateAddress,
    productPublicKey: context.productPublicKey,
    expectedChainId: context.expectedChainId,
    apiConfigured: context.apiConfigured
  };
}

export function buildProductCdmHostSmokeEvidence(
  context: ProductCdmHostSmokeContext,
  events: ProductCdmHostSmokeEvent[],
  capturedAt = new Date(),
  boundCandidate?: ProductCdmHostSmokeSessionCandidate | null
): ProductCdmHostSmokeEvidence {
  const safeContext = sanitizeContext(context);
  const host =
    supportsHostCapture(safeContext) &&
    boundCandidate &&
    activeCapture?.session.candidate === boundCandidate &&
    boundCandidate.gitSha === safeContext.buildSha &&
    boundCandidate.productAppVersion === safeContext.productAppVersion &&
    boundCandidate.deployedCid === safeContext.deployedCid
      ? normalizeHost(boundCandidate.host)
      : undefined;
  const safeEvents = events.map(normalizeSmokeEvent).filter((event): event is ProductCdmHostSmokeEvent => Boolean(event));
  const checks = summarizeProductCdmHostSmokeChecks(safeContext, safeEvents);
  checks.push({
    id: 'host-software',
    label: 'Host software',
    tone: host ? 'ok' : 'unknown',
    detail: host ? `${host.surface} ${host.version}` : 'This capture cannot verify a Product Desktop or Web journey.'
  });
  return {
    schemaVersion: 2,
    capturedAt: capturedAt.toISOString(),
    hostSurface: host?.surface ?? null,
    hostVersion: host?.version ?? null,
    candidate: {
      gitSha: safeContext.buildSha,
      productAppVersion: safeContext.productAppVersion,
      deployedCid: safeContext.deployedCid
    },
    summary: summarizeProductCdmHostSmoke(checks),
    context: safeContext,
    checks,
    events: safeEvents,
    limitations: [
      'Surface and version come from Product Host software at capture start. They do not authenticate a device or authorize a payment.',
      'This file is browser-side smoke evidence, not a substitute for Product host screenshots or Fly/API logs.',
      'No content keys, signatures, nonces, or session tokens are included.',
      'Host approval visibility is operator-marked because the web app cannot inspect native host UI.'
    ]
  };
}

export function serializeProductCdmHostSmokeEvidence(evidence: ProductCdmHostSmokeEvidence): string {
  return JSON.stringify(evidence, null, 2);
}
