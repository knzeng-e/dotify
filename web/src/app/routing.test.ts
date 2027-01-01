import { describe, expect, it } from 'vitest';
import { historyStateObject, initialView, isArtistPortalPath, isDotifyView, viewFromHistoryState, withoutRoomInvitation } from './routing';

describe('isDotifyView', () => {
  it('accepts the four views and rejects anything else', () => {
    for (const view of ['listen', 'player', 'rooms', 'you']) {
      expect(isDotifyView(view)).toBe(true);
    }
    expect(isDotifyView('artists')).toBe(false);
    expect(isDotifyView(undefined)).toBe(false);
  });
});

describe('initialView', () => {
  it('opens Rooms for a share link, Now otherwise', () => {
    expect(initialView(true)).toBe('rooms');
    expect(initialView(false)).toBe('listen');
  });
});

describe('isArtistPortalPath', () => {
  it('matches /artists with or without a trailing slash', () => {
    expect(isArtistPortalPath('/artists')).toBe(true);
    expect(isArtistPortalPath('/artists/')).toBe(true);
    expect(isArtistPortalPath('/')).toBe(false);
    expect(isArtistPortalPath('/artistsx')).toBe(false);
  });
});

describe('historyStateObject', () => {
  it('returns the object as-is or an empty object for non-objects', () => {
    expect(historyStateObject({ dotifyView: 'player' })).toEqual({ dotifyView: 'player' });
    expect(historyStateObject(null)).toEqual({});
    expect(historyStateObject('nope')).toEqual({});
  });
});

describe('viewFromHistoryState', () => {
  it('uses a valid stored view, else the fallback', () => {
    expect(viewFromHistoryState({ dotifyView: 'you' }, 'listen')).toBe('you');
    expect(viewFromHistoryState({ dotifyView: 'artists' }, 'listen')).toBe('listen');
    expect(viewFromHistoryState(null, 'rooms')).toBe('rooms');
  });
});

describe('withoutRoomInvitation', () => {
  it('clears every room destination on dismissal, including malformed and ambiguous ones', () => {
    const base = 'https://example.test/ipfs/site/';
    expect(withoutRoomInvitation(base + '?app=dotify-test01.dot#/?room=ABC234&room=XYZ789')).toBe(base + '?app=dotify-test01.dot');
    expect(withoutRoomInvitation(base + 'rooms/ABC234?theme=night&room=XYZ789#/rooms/XYZ789')).toBe(base + '?theme=night');
    expect(withoutRoomInvitation(base + '#/rooms/ABC234!')).toBe(base);
    expect(withoutRoomInvitation(base + '?room=ABC234&room=XYZ789#main-content')).toBe(base + '#main-content');
  });

  it('clears current and legacy room invitations while preserving deployment paths and query values', () => {
    expect(withoutRoomInvitation('https://example.test/ipfs/build/index.html?theme=night#/rooms/ABC123')).toBe(
      'https://example.test/ipfs/build/index.html?theme=night'
    );
    expect(withoutRoomInvitation('https://example.test/?theme=night#/?room=ABC123')).toBe('https://example.test/?theme=night');
    expect(withoutRoomInvitation('https://example.test/#artist-main')).toBe('https://example.test/#artist-main');
  });
});
