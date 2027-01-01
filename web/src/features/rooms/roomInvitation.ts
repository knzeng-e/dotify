export const invalidRoomInvitation = 'Enter a six-character room code or an invitation link.';

type RoomInvitation = { kind: 'none' | 'invalid' | 'multiple'; code: '' } | { kind: 'hash' | 'explicit'; code: string };
const invalid = { kind: 'invalid', code: '' } as const;
const pathRoute = /\/rooms\/(.*)$/i;
const roomCode = /^[a-z0-9]{6}$/i;

function hasRoomHash(hash: string) {
  const queryStart = hash.indexOf('?');
  if (queryStart === -1) return pathRoute.test(hash);
  return pathRoute.test(hash.slice(0, queryStart)) || new URLSearchParams(hash.slice(queryStart + 1)).has('room');
}

/** Inspect the entire destination, including the page URL around a share hash.
 * Only the two original hash routes can use remembered-name Web entry. */
export function getInitialRoomInvitation(href = typeof window === 'undefined' ? '' : window.location.href): RoomInvitation {
  let url: URL;
  try {
    url = new URL(href, 'https://dotify.invalid/');
  } catch {
    return invalid;
  }
  const path = url.pathname.match(pathRoute);
  const hashPath = url.hash.match(/^#\/rooms\/(.*)$/);
  const legacy = url.hash.startsWith('#/?') ? new URLSearchParams(url.hash.slice(3)).getAll('room') : [];
  const candidates = [...url.searchParams.getAll('room'), ...legacy];
  if (path) candidates.push(path[1].replace(/\/$/, ''));
  if (hashPath) candidates.push(hashPath[1].replace(/\/$/, ''));
  if (!candidates.length) return hasRoomHash(url.hash) ? invalid : { kind: 'none', code: '' };
  if (candidates.length > 1) return { kind: 'multiple', code: '' };
  if (!['https:', 'http:', 'polkadot:'].includes(url.protocol) || !url.hostname || url.username || url.password || /[\s\\]/.test(href)) return invalid;
  if (url.hash && ((!hashPath && !legacy.length) || url.hash.includes('#', 1))) return invalid;
  const [code] = candidates;
  // Four-character IDs were shared using the legacy #/?room= route.
  if (!roomCode.test(code) && !(legacy.length && /^[a-z0-9]{4}$/i.test(code))) return invalid;
  return { kind: url.hash ? 'hash' : 'explicit', code: code.toUpperCase() };
}

/** Retire all room destinations, including malformed ones, before dismissal or sharing. */
export function roomInvitationBase(href: string): URL {
  const url = new URL(href);
  if (pathRoute.test(url.pathname)) url.pathname = url.pathname.replace(pathRoute, '/');
  if (url.searchParams.has('room')) url.searchParams.delete('room');
  if (hasRoomHash(url.hash)) url.hash = '';
  return url;
}

/** Read a single complete code from a paste. Never follow the supplied URL. */
export function roomInvitationCode(value: string, inRoom = false): string {
  const raw = value.trim();
  const bare = roomCode.test(raw);
  if (!bare && !/^(?:(?:https?|polkadot):\/\/|#\/|\/?rooms\/|\?)/i.test(raw)) return '';
  const code = bare ? raw.toUpperCase() : getInitialRoomInvitation(raw).code;

  // Preserve the stricter signaling alphabet before offering to end an active Room.
  return inRoom && !/^[a-hj-np-z2-9]{6}$/i.test(code) ? '' : code;
}
