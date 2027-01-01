import { describe, expect, it } from 'vitest';
import {
  buildSessionLink,
  getInitialRoomCode,
  listenerPeerState,
  roomHostDisplayName,
  roomListenerSyncLabel,
  roomPresenceCount,
  roomPresencePreview
} from './roomState';

describe('getInitialRoomCode', () => {
  it('reads and uppercases the preferred #/rooms/<id> form', () => {
    expect(getInitialRoomCode('#/rooms/ab12cd')).toBe('AB12CD');
  });

  it('reads the legacy #/?room=<id> form', () => {
    expect(getInitialRoomCode('#/?room=xy99')).toBe('XY99');
  });

  it('returns empty string when no code is present', () => {
    expect(getInitialRoomCode('#/listen')).toBe('');
    expect(getInitialRoomCode('')).toBe('');
  });

  it('ignores incomplete room ids', () => {
    expect(getInitialRoomCode('#/rooms/abc')).toBe('');
  });
});

describe('buildSessionLink', () => {
  it('never carries an old room in the path or query into a new invitation', () => {
    const link = buildSessionLink('XYZ789', 'https://dotify.example/app/rooms/ABC234?room=ABC234&theme=night');
    expect(link).toBe('https://dotify.example/app/?theme=night#/rooms/XYZ789');
    expect(getInitialRoomCode(link)).toBe('XYZ789');
  });

  it('does not forward user information in a shared link', () => {
    expect(buildSessionLink('ABC234', 'https://name@dotify.example/app')).toBe('https://dotify.example/app#/rooms/ABC234');
  });

  it('sets the hash route on the current origin', () => {
    expect(buildSessionLink('AB12CD', 'https://dotify.example/app?x=1')).toBe('https://dotify.example/app?x=1#/rooms/AB12CD');
  });

  it('replaces any existing hash', () => {
    expect(buildSessionLink('NEW1', 'https://dotify.example/#/rooms/OLD9')).toBe('https://dotify.example/#/rooms/NEW1');
  });

  it('builds a public Product DevNet link instead of leaking a container URL', () => {
    expect(buildSessionLink('LIVE42', 'https://dotify-test01.dev-dot.li')).toBe('https://dotify-test01.dev-dot.li/#/rooms/LIVE42');
  });

  it('returns empty string without a room id or href', () => {
    expect(buildSessionLink('', 'https://dotify.example/')).toBe('');
    expect(buildSessionLink('AB12CD', '')).toBe('');
  });
});

describe('roomPresenceCount', () => {
  it('counts listeners plus the host when in a room', () => {
    expect(roomPresenceCount(3, true)).toBe(4);
    expect(roomPresenceCount(0, true)).toBe(1);
  });

  it('is zero when not in a room', () => {
    expect(roomPresenceCount(5, false)).toBe(0);
  });
});

describe('roomPresencePreview', () => {
  it('uses only current roster names, with the signaled count instead of invented identities', () => {
    expect(
      roomPresencePreview(
        'Gaby',
        [
          { id: '1', displayName: 'Lou', status: 'connected' },
          { id: '2', displayName: 'Past guest', status: 'disconnected' }
        ],
        4
      )
    ).toEqual({ names: ['Gaby', 'Lou'], total: 5 });
  });

  it('does not retain stale guests when the signaled count falls', () => {
    expect(roomPresencePreview('Host', [{ id: '1', displayName: 'Lou', status: 'connected' }], 0)).toEqual({ names: [''], total: 1 });
    expect(roomPresencePreview('', [], Number.NaN)).toEqual({ names: [''], total: 1 });
  });
});

describe('roomHostDisplayName', () => {
  it('returns only a name the person actually chose', () => {
    expect(roomHostDisplayName('  Gaby  ')).toBe('Gaby');
    expect(roomHostDisplayName('Listener')).toBeNull();
    expect(roomHostDisplayName('Host')).toBeNull();
    expect(roomHostDisplayName('')).toBeNull();
    expect(roomHostDisplayName(undefined)).toBeNull();
  });
});

describe('listenerPeerState', () => {
  it('keeps waiting for the whole connection even when a network route exists', () => {
    expect(listenerPeerState({ connectionState: 'connecting', iceConnectionState: 'connected' })).toBe('connecting');
    expect(listenerPeerState({ connectionState: 'failed', iceConnectionState: 'completed' })).toBe('failed');
    expect(listenerPeerState({ connectionState: 'connected', iceConnectionState: 'completed' })).toBe('connected');
  });

  it('uses ICE when the WebView lacks connectionState', () => {
    expect(listenerPeerState({ iceConnectionState: 'new' })).toBe('new');
    expect(listenerPeerState({ iceConnectionState: 'checking' })).toBe('connecting');
    expect(listenerPeerState({ iceConnectionState: 'completed' })).toBe('connected');
    expect(listenerPeerState({ iceConnectionState: 'disconnected' })).toBe('disconnected');
  });
});

describe('roomListenerSyncLabel', () => {
  it('shows sync only after remote audio is ready', () => {
    expect(roomListenerSyncLabel(true, 'Host reconnecting')).toBe('In sync');
  });

  it('maps recovery and failure states to listener-safe copy', () => {
    expect(roomListenerSyncLabel(false, 'Host reconnecting')).toBe('Host reconnecting');
    expect(roomListenerSyncLabel(false, 'Retrying live audio')).toBe('Retrying audio');
    expect(roomListenerSyncLabel(false, 'Audio connection failed')).toBe('Audio interrupted');
    expect(roomListenerSyncLabel(false, 'Waiting stream')).toBe('Waiting for host');
  });
});
