import { isProductGuestOrigin } from '../../../shared/product-guest-origin.mjs';
import type { RoomQualityPhase, RoomQualityTelemetrySnapshot } from '../rooms/roomQualityTelemetry';
import type { Mode } from '../../shared/types';
import type { HostedGuest } from './hostedGuest';
import type { ProductHostStatus } from './productHost';
import { normalizeIpfsCid } from '../../shared/utils/ipfsCid';

export const PRODUCT_ROOM_SMOKE_STORAGE_KEY = 'dotify:product-room-smoke-evidence:v1';
export const PRODUCT_ROOM_GUEST_CONSENT =
  'With the guest’s consent, confirm on their device that no account is connected, they hear the music and the player shows ‘In sync’.';

export type ProductRoomHostSurface = 'product-desktop' | 'product-web-gateway';

export function validProductHostVersion(value: unknown): value is string {
  return typeof value === 'string' && /^\d{1,4}(?:\.\d{1,4}){1,3}$/.test(value);
}

export function validProductRoomCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(value);
}

export type ProductRoomSmokeContext = {
  buildSha: string | null;
  productAppVersion: string | null;
  productId: string;
  publicAppUrl: string | null;
  productHostStatus: ProductHostStatus;
  hostOrigin: string;
  mode: Mode;
  roomId: string;
  sessionLink: string;
  listenerCount: number;
  // The host supplies a new in-memory token for each uninterrupted, sole guest.
  liveGuest: HostedGuest | null;
  localStreamReady: boolean;
};

export type ProductRoomSmokeCandidate = {
  gitSha: string;
  productAppVersion: string;
  deployedCid: string;
};

export type ProductRoomSmokeDraft = {
  candidate: ProductRoomSmokeCandidate;
  startedAt: string;
  roomId: string | null;
  hostSurface: ProductRoomHostSurface | null;
  hostVersion: string;
  guestOrigin: string;
  hostSharedCanonicalUrl: boolean;
};

// These confirmations belong to the visible panel only. Neither identifier is
// part of the stored draft or the exported report.
export type ProductRoomGuestCheck = {
  connection: HostedGuest['connection'];
  connectedEvent: string;
  guestWalletlessObserved: boolean;
  guestHeardAudio: boolean;
  guestInSync: boolean;
};

export type ProductRoomSmokeCheck = {
  id: string;
  label: string;
  tone: 'ok' | 'warning' | 'error';
  detail: string;
};

export type ProductRoomSmokeEvidence = {
  schemaVersion: 2;
  capturedAt: string;
  candidate: ProductRoomSmokeCandidate;
  hostSurface: ProductRoomHostSurface | null;
  hostOrigin: string;
  hostVersion: string | null;
  guestOrigin: string;
  canonicalRoomUrl: string;
  hostSharedCanonicalUrl: boolean;
  guestAccountConnected: false | null;
  guestJoined: boolean;
  guestHeardAudio: boolean;
  guestInSync: boolean;
  hostRoomCreated: boolean;
  hostStreamReady: boolean;
  hostPeerConnected: boolean;
  hostListenerCount: number;
  checks: ProductRoomSmokeCheck[];
  limitations: string[];
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const failedResets = new WeakSet<StorageLike>();
const peerTransitions = new Set<RoomQualityPhase>(['peer-connected', 'peer-disconnected', 'peer-failed', 'connection-timeout', 'offer-sent']);

const FULL_SHA = /^[0-9a-f]{40}$/i;
const PRODUCT_VERSION = /^\[\d+(?:,\s*\d+)*\]$/;

function sessionStorageOrNull(): StorageLike | null {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function cleanText(value: unknown, maxLength = 240): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function validCandidate(value: unknown): ProductRoomSmokeCandidate | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<ProductRoomSmokeCandidate>;
  const gitSha = cleanText(candidate.gitSha, 40);
  const productAppVersion = cleanText(candidate.productAppVersion, 64);
  const deployedCid = normalizeIpfsCid(cleanText(candidate.deployedCid, 160));
  if (!FULL_SHA.test(gitSha) || !PRODUCT_VERSION.test(productAppVersion) || !deployedCid) return null;
  return { gitSha, productAppVersion, deployedCid };
}

function candidateFromContext(context: ProductRoomSmokeContext, deployedCid: string): ProductRoomSmokeCandidate | null {
  return validCandidate({
    gitSha: context.buildSha,
    productAppVersion: context.productAppVersion,
    deployedCid
  });
}

function sameCandidate(left: ProductRoomSmokeCandidate, right: ProductRoomSmokeCandidate): boolean {
  return left.gitSha === right.gitSha && left.productAppVersion === right.productAppVersion && left.deployedCid === right.deployedCid;
}

function normalizeDraft(value: unknown): ProductRoomSmokeDraft | null {
  if (!value || typeof value !== 'object') return null;
  const draft = value as Partial<ProductRoomSmokeDraft>;
  const candidate = validCandidate(draft.candidate);
  const startedAt = cleanText(draft.startedAt, 40);
  if (!candidate || !Number.isFinite(Date.parse(startedAt))) return null;
  const hostSurface = draft.hostSurface === 'product-desktop' || draft.hostSurface === 'product-web-gateway' ? draft.hostSurface : null;
  return {
    candidate,
    startedAt,
    roomId: validProductRoomCode(draft.roomId) ? draft.roomId : null,
    hostSurface,
    hostVersion: cleanText(draft.hostVersion, 120),
    guestOrigin: isProductGuestOrigin(draft.guestOrigin) ? draft.guestOrigin : '',
    hostSharedCanonicalUrl: draft.hostSharedCanonicalUrl === true
  };
}

function writeDraft(draft: ProductRoomSmokeDraft, storage: StorageLike | null): ProductRoomSmokeDraft | null {
  if (!storage) return null;
  try {
    const raw = JSON.stringify(draft);
    storage.setItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY, raw);
    if (storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY) === raw) {
      failedResets.delete(storage);
      return draft;
    }
  } catch {
    // As with an ignored write, the previous capture may still be present.
  }
  clearProductRoomSmokeDraft(storage);
  return null;
}

export function readProductRoomSmokeDraft(storage: StorageLike | null = sessionStorageOrNull()): ProductRoomSmokeDraft | null {
  try {
    if (!storage || failedResets.has(storage)) return null;
    const raw = storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const draft = normalizeDraft(saved);
    // Drop legacy guest marks and any fields outside the current allowlist.
    // Older versions also saved the entire origin input, including credentials.
    if (draft && saved.guestOrigin !== draft.guestOrigin) return writeDraft({ ...draft, hostSharedCanonicalUrl: false }, storage);
    if (draft && JSON.stringify(draft) !== raw) return writeDraft(draft, storage);
    return draft;
  } catch {
    return null;
  }
}

export function clearProductRoomSmokeDraft(storage: StorageLike | null = sessionStorageOrNull()): boolean {
  if (!storage) return false;
  // Never restore previous observations after a failed edit or reset.
  failedResets.add(storage);
  try {
    storage.removeItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY);
    if (storage.getItem(PRODUCT_ROOM_SMOKE_STORAGE_KEY) !== null) return false;
    failedResets.delete(storage);
    return true;
  } catch {
    return false;
  }
}

export function bindProductRoomSmokeCandidate(
  context: ProductRoomSmokeContext,
  deployedCid: string,
  storage: StorageLike | null = sessionStorageOrNull(),
  now = new Date()
): ProductRoomSmokeDraft | null {
  const candidate = candidateFromContext(context, deployedCid);
  if (!candidate) return null;
  const existing = readProductRoomSmokeDraft(storage);
  if (existing && sameCandidate(existing.candidate, candidate)) return existing;
  return writeDraft(
    {
      candidate,
      startedAt: now.toISOString(),
      roomId: null,
      hostSurface: null,
      hostVersion: '',
      guestOrigin: '',
      hostSharedCanonicalUrl: false
    },
    storage
  );
}

export function updateProductRoomSmokeDraft(
  patch: Partial<Omit<ProductRoomSmokeDraft, 'candidate' | 'startedAt' | 'roomId'>>,
  storage: StorageLike | null = sessionStorageOrNull()
): ProductRoomSmokeDraft | null {
  const current = readProductRoomSmokeDraft(storage);
  if (!current) return null;
  const next = normalizeDraft({ ...current, ...patch });
  if (!next) return null;
  if (next.hostSurface !== current.hostSurface || next.hostVersion !== current.hostVersion || next.guestOrigin !== current.guestOrigin) {
    return writeDraft({ ...next, hostSharedCanonicalUrl: false }, storage);
  }
  return writeDraft(next, storage);
}

export function bindCurrentProductRoom(roomId: string, storage: StorageLike | null = sessionStorageOrNull()): ProductRoomSmokeDraft | null {
  const current = readProductRoomSmokeDraft(storage);
  if (!current || !validProductRoomCode(roomId)) return null;
  return writeDraft(
    {
      ...current,
      roomId,
      hostSharedCanonicalUrl: false
    },
    storage
  );
}

function validProductOrigin(context: ProductRoomSmokeContext, surface: ProductRoomHostSurface | null): boolean {
  const { hostOrigin, productId } = context;
  if (!productId.endsWith('.dot') || !isProductGuestOrigin(`https://${productId}`)) return false;
  const name = productId.slice(0, -4);
  if (surface === 'product-desktop' && (hostOrigin === `polkadot://${productId}` || hostOrigin === `polkadot://app.${productId}`)) return true;
  return (
    isProductGuestOrigin(hostOrigin) &&
    [`https://${productId}`, `https://${name}.dev-dot.li`, `https://${name}.app.dev-dot.li`, `https://${name}.app.dot.li`].includes(hostOrigin)
  );
}

function hostTransport(snapshot: RoomQualityTelemetrySnapshot, context: ProductRoomSmokeContext, startedAt: number, capturedAt: number) {
  // Stats can arrive out of order. Preserve event order for equal timestamps.
  const events = snapshot.events
    .filter(event => event.role === 'host' && event.roomId === context.roomId && event.timestamp >= startedAt && event.timestamp <= capturedAt)
    .sort((a, b) => a.timestamp - b.timestamp);
  const liveId = context.liveGuest?.peerId;
  let connected: string | null = null;
  let roomCreated = false;
  let streamReady = false;
  for (const [index, event] of events.entries()) {
    const { phase, peerId, connectionState, listenerCount } = event;
    if (phase === 'room-created' || phase === 'room-closed') {
      roomCreated = phase === 'room-created';
      streamReady = false;
      connected = null;
    }
    if (!roomCreated) continue;
    if (phase === 'stream-ready') streamReady = true;
    if (phase === 'host-reconnecting' || (phase === 'listener-ready' && (listenerCount === 1 || peerId === liveId))) connected = null;
    if (!peerTransitions.has(phase)) continue;
    // A departed peer can remain in telemetry after leaving the roster.
    if (peerId !== undefined && peerId !== liveId) continue;
    // Redacted telemetry can corroborate an active visit only in a one-guest room.
    const attributable = Boolean(liveId) && (peerId === liveId || (peerId === undefined && listenerCount === 1));
    connected =
      attributable && phase === 'peer-connected' && (connectionState === undefined || connectionState === 'connected') ? `${event.timestamp}/${index}` : null;
  }
  return { roomCreated, streamReady, connected };
}

export function captureProductRoomSmoke(
  context: ProductRoomSmokeContext,
  draft: ProductRoomSmokeDraft,
  snapshot: RoomQualityTelemetrySnapshot,
  previous: ProductRoomGuestCheck | null,
  capturedAt = new Date()
): { evidence: ProductRoomSmokeEvidence; guest: ProductRoomGuestCheck | null } {
  const startedAt = Date.parse(draft.startedAt);
  const activeRoom = context.mode === 'host' && validProductRoomCode(draft.roomId) && context.roomId === draft.roomId;
  const expectedUrl = isProductGuestOrigin(context.publicAppUrl) ? `${context.publicAppUrl}/#/rooms/${draft.roomId}` : '';
  const canonicalRoomUrl = activeRoom && context.sessionLink === expectedUrl ? expectedUrl : '';
  const guestOrigin = isProductGuestOrigin(draft.guestOrigin) ? draft.guestOrigin : '';
  const transport = hostTransport(snapshot, context, startedAt, capturedAt.getTime());
  const hostRoomCreated = activeRoom && transport.roomCreated;
  const hostListenerCount = activeRoom && Number.isSafeInteger(context.listenerCount) ? Math.max(0, context.listenerCount) : 0;
  const hostPeerConnected = hostListenerCount === 1 && context.liveGuest?.connection.active === true && Boolean(transport.connected);
  const hostStreamReady = activeRoom && context.localStreamReady && (hostPeerConnected || transport.streamReady);
  const guestJoined = hostPeerConnected;
  const hostSurfaceReady =
    context.productHostStatus === 'available' &&
    (draft.hostSurface === 'product-desktop' || draft.hostSurface === 'product-web-gateway') &&
    validProductHostVersion(draft.hostVersion) &&
    validProductOrigin(context, draft.hostSurface);

  let guest: ProductRoomGuestCheck | null = null;
  if (guestJoined && hostStreamReady && hostSurfaceReady && guestOrigin && context.liveGuest && transport.connected) {
    const { connection } = context.liveGuest;
    // The local handle owns the visit. Snapshots can clone events and omit IDs.
    // Order fences reconnections at the same timestamp. Losing earlier history
    // can require fresh confirmation.
    guest =
      previous?.connection === connection && previous.connectedEvent === transport.connected
        ? previous
        : { connection, connectedEvent: transport.connected, guestWalletlessObserved: false, guestHeardAudio: false, guestInSync: false };
  }

  const checks: ProductRoomSmokeCheck[] = [
    {
      id: 'candidate',
      label: 'Deployed candidate',
      tone: 'ok',
      detail: `${draft.candidate.gitSha.slice(0, 8)} ${draft.candidate.productAppVersion} · ${draft.candidate.deployedCid}`
    },
    {
      id: 'surface',
      label: 'Product host surface',
      tone: hostSurfaceReady ? 'ok' : 'warning',
      detail: hostSurfaceReady
        ? `${draft.hostSurface} · ${draft.hostVersion}`
        : !draft.hostSurface || !validProductHostVersion(draft.hostVersion)
          ? 'Choose the tested surface and enter the numeric Host version from the payment check.'
          : 'This capture cannot verify a Product Desktop or Web journey.'
    },
    {
      id: 'room',
      label: 'Hosted room',
      tone: hostRoomCreated ? 'ok' : 'warning',
      detail: hostRoomCreated ? `Room ${draft.roomId} was created by this Product host.` : 'Start a room, then bind that room to this capture.'
    },
    {
      id: 'stream',
      label: 'Host stream',
      tone: hostStreamReady ? 'ok' : 'warning',
      detail: hostStreamReady ? 'The host published a live room stream.' : 'Play the track until the host stream is ready.'
    },
    {
      id: 'guest',
      label: 'Browser guest',
      tone: guestJoined ? 'ok' : 'warning',
      detail: guestJoined
        ? 'The host observed a connected media peer.'
        : hostListenerCount > 1
          ? 'Check with one guest at a time. Anyone can decline.'
          : 'Join from the shared link in an ordinary browser.'
    },
    {
      id: 'canonical-link',
      label: 'Shared room link',
      tone: canonicalRoomUrl && draft.hostSharedCanonicalUrl ? 'ok' : 'warning',
      detail: canonicalRoomUrl || 'No canonical room link is active.'
    },
    {
      id: 'guest-observation',
      label: 'Audible and in sync',
      tone: guest?.guestWalletlessObserved && guest.guestHeardAudio && guest.guestInSync ? 'ok' : 'warning',
      detail: guestOrigin ? PRODUCT_ROOM_GUEST_CONSENT : 'Enter a public HTTPS domain without a port, path, query, fragment or credentials.'
    }
  ];

  const evidence: ProductRoomSmokeEvidence = {
    schemaVersion: 2,
    capturedAt: capturedAt.toISOString(),
    candidate: draft.candidate,
    hostSurface: hostSurfaceReady ? draft.hostSurface : null,
    hostOrigin: validProductOrigin(context, draft.hostSurface) ? context.hostOrigin : '',
    hostVersion: hostSurfaceReady ? draft.hostVersion : null,
    guestOrigin,
    canonicalRoomUrl,
    hostSharedCanonicalUrl: draft.hostSharedCanonicalUrl,
    guestAccountConnected: guest?.guestWalletlessObserved ? false : null,
    guestJoined,
    guestHeardAudio: guest?.guestHeardAudio ?? false,
    guestInSync: guest?.guestInSync ?? false,
    hostRoomCreated,
    hostStreamReady,
    hostPeerConnected,
    hostListenerCount,
    checks,
    limitations: [
      'The operator enters the tested Host surface and version from the payment check. This does not authenticate a device.',
      'Guest audibility, sync, and account state are explicit operator observations on the guest device.',
      'This artifact contains no wallet address, SDP, ICE candidate, IP address, content key, signature, or audio.'
    ]
  };
  return { evidence, guest };
}

export function buildProductRoomSmokeEvidence(
  context: ProductRoomSmokeContext,
  draft: ProductRoomSmokeDraft,
  snapshot: RoomQualityTelemetrySnapshot,
  capturedAt = new Date(),
  guest: ProductRoomGuestCheck | null = null
): ProductRoomSmokeEvidence {
  return captureProductRoomSmoke(context, draft, snapshot, guest, capturedAt).evidence;
}

export function productRoomSmokeComplete(evidence: ProductRoomSmokeEvidence): boolean {
  return evidence.checks.every(check => check.tone === 'ok');
}

export function serializeProductRoomSmokeEvidence(evidence: ProductRoomSmokeEvidence): string {
  return JSON.stringify(evidence, null, 2);
}
