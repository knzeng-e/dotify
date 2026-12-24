// Room state - pure helpers for the listening-room share-link flow.
//
// Extracted from useSession so the URL parsing and link building can be unit
// tested without a DOM. Callers in the browser rely on the window.location
// defaults; tests pass explicit strings.

import { isChosenDisplayName, sanitizeDisplayName } from '../identity/walletIdentity';
import type { ListenerRecord } from '../../shared/types';

/**
 * Read the room code from a share link hash.
 * Preferred form `#/rooms/<id>`, with legacy `#/?room=<id>` still honored.
 * Returns the uppercased code, or '' when none is present.
 */
export function getInitialRoomCode(hash: string = typeof window === 'undefined' ? '' : window.location.hash): string {
  // Preferred share-link form: #/rooms/<roomId>
  const hashPath = hash.split('?')[0] ?? '';
  const roomsMatch = hashPath.match(/\/rooms\/([A-Za-z0-9]{4,12})/);
  if (roomsMatch) return roomsMatch[1].toUpperCase();

  // Legacy form: #/?room=<roomId> (older shared links keep working)
  const hashQuery = hash.split('?')[1] ?? '';
  return new URLSearchParams(hashQuery).get('room')?.toUpperCase() ?? '';
}

/**
 * Build the shareable join link for a room.
 * Uses the hash route `#/rooms/<id>` so links survive static hosting
 * (GitHub Pages, IPFS gateways) without server-side rewrites.
 */
export function buildSessionLink(roomId: string, href: string = typeof window === 'undefined' ? '' : window.location.href): string {
  if (!roomId || !href) return '';
  const url = new URL(href);
  url.hash = `/rooms/${roomId}`;
  return url.toString();
}

/** People present in a room: listeners plus the host, or 0 when not in a room. */
export function roomPresenceCount(listenerCount: number, inRoom: boolean): number {
  return inRoom ? listenerCount + 1 : 0;
}

/** Use observed names only; an incomplete roster remains a count, not invented avatars. */
export function roomPresencePreview(hostName: string, listeners: ListenerRecord[], listenerCount: number) {
  const count = Number.isFinite(listenerCount) ? Math.max(0, Math.floor(listenerCount)) : 0;
  const names = listeners
    .filter(listener => listener.status !== 'disconnected')
    .slice(0, count)
    .map(listener => sanitizeDisplayName(listener.displayName));
  return { names: [roomHostDisplayName(hostName) ?? '', ...names], total: count + 1 };
}

/** A room role or untouched seed must never be presented as a person's name. */
export function roomHostDisplayName(hostName: string | null | undefined): string | null {
  const clean = sanitizeDisplayName(hostName);
  return isChosenDisplayName(clean) && clean.toLowerCase() !== 'host' ? clean : null;
}

/** Prefer the whole peer's state. Older WebViews may expose only ICE. */
export function listenerPeerState(peer: { connectionState?: RTCPeerConnectionState; iceConnectionState: RTCIceConnectionState }): RTCPeerConnectionState {
  if (peer.connectionState) return peer.connectionState;
  if (peer.iceConnectionState === 'checking') return 'connecting';
  if (peer.iceConnectionState === 'completed') return 'connected';
  return peer.iceConnectionState;
}

/** Listener-facing host/audio state, kept short enough for the compact player roster. */
export function roomListenerSyncLabel(remoteReady: boolean, sessionStatus: string): string {
  if (remoteReady) return 'In sync';

  const normalized = sessionStatus.trim().toLowerCase();
  if (normalized.includes('browser required')) return 'Browser required';
  if (normalized.includes('host reconnecting')) return 'Host reconnecting';
  if (normalized.includes('retrying')) return 'Retrying audio';
  if (normalized.includes('reconnecting')) return 'Reconnecting';
  if (normalized.includes('audio connection failed') || normalized.includes('webrtc error') || normalized.includes('audio blocked')) return 'Audio interrupted';
  if (normalized.includes('negotiating') || normalized.includes('connecting audio')) return 'Connecting audio';
  if (normalized.includes('waiting')) return 'Waiting for host';

  return 'Waiting for host';
}
