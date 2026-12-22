import { getInitialRoomCode } from './roomState';

export const invalidRoomInvitation = 'Enter a six-character room code or an invitation link.';

/** Read a single complete code from a pasted invitation. Never follow the
 * supplied URL, or silently repair or truncate a malformed destination. */
export function roomInvitationCode(value: string, inRoom = false): string {
  const raw = value.trim();
  if (!raw || /[\s\\]/.test(raw)) return '';

  let code = raw;
  if (!/^[a-z0-9]{6}$/i.test(raw)) {
    if (!/^(?:https?:\/\/|#\/|\/?rooms\/|\?)/i.test(raw)) return '';
    let url: URL;
    try {
      url = new URL(raw, 'https://dotify.invalid/');
    } catch {
      return '';
    }
    const candidates = url.searchParams.getAll('room');
    const path = url.pathname.match(/\/rooms\/(.*)$/i);
    if (path) candidates.push(path[1].replace(/\/$/, ''));
    if (url.hash) {
      if (/^#\/rooms\/[A-Za-z0-9]{6}\/?$/.test(url.hash)) candidates.push(getInitialRoomCode(url.hash));
      else if (url.hash.startsWith('#/?')) {
        const legacy = new URLSearchParams(url.hash.slice(3)).getAll('room');
        if (legacy.length !== 1) return '';
        candidates.push(legacy[0]);
      } else return '';
    }
    if (candidates.length !== 1) return '';
    code = candidates[0];
  }

  // Preserve the stricter signaling alphabet before offering to end an active Room.
  const allowed = inRoom ? /^[a-hj-np-z2-9]{6}$/i : /^[a-z0-9]{6}$/i;
  return allowed.test(code) ? code.toUpperCase() : '';
}
