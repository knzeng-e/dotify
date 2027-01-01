import { describe, expect, it } from 'vitest';
import { getInitialRoomInvitation, roomInvitationCode } from './roomInvitation';
import { buildSessionLink, getInitialRoomCode } from './roomState';

describe('pasted room invitations', () => {
  it.each([
    '  abc234 ',
    '#/rooms/abc234',
    '/rooms/abc234',
    'https://muzinga.netlify.app/rooms/abc234',
    'https://dotify-test01.dev-dot.li/#/rooms/ABC234',
    'polkadot://dotify-test01.dot/?app=dotify-test01.dot#/rooms/ABC234',
    'https://dotify.example/app/?room=abc234',
    '#/?room=abc234',
    buildSessionLink('ABC234', 'https://dotify.example/ipfs/site/?theme=' + 'a'.repeat(240))
  ])('accepts a complete invitation %s', value => {
    expect(roomInvitationCode(value)).toBe('ABC234');
    expect(roomInvitationCode(value, true)).toBe('ABC234');
  });

  it.each([
    '',
    'bad',
    'ABC-234',
    'ABC2345',
    'abc234!',
    'https://dotify.example',
    'https://dotify.example/#/rooms/ABC234!',
    'https://dotify.example/?room=ABC234&room=XYZ789',
    'https://dotify.example/rooms/ABC2345?room=XYZ789',
    'https://dotify.example/rooms/ABC234/rooms/XYZ789',
    '#/?room=ABC234&room=XYZ789',
    'https://dotify.example/?room=ABC234#/rooms/XYZ789',
    'https://dotify.example/?next=/rooms/ABC234',
    'javascript:noop#/rooms/ABC234',
    'polkadot:///rooms/ABC234',
    'https://name@dotify.example/#/rooms/ABC234',
    'join me at #/rooms/ABC234'
  ])('does not turn a malformed or ambiguous paste into a join %s', value => {
    expect(roomInvitationCode(value)).toBe('');
    expect(roomInvitationCode(value, true)).toBe('');
  });

  it('keeps initial code compatibility and protects switching away from a live session', () => {
    expect(roomInvitationCode('ABC123')).toBe('ABC123');
    expect(roomInvitationCode('ABC123', true)).toBe('');
  });
});

describe('opened and pasted room links', () => {
  it.each([
    '#/?room=ABC234&room=XYZ789',
    '#/?room=ABC234&room=ABC234',
    '#/?room=ABC234&room=',
    '#/?room=ABC234&%72oom=XYZ789',
    '#/?room=ABC234!',
    '#/?room=ABC234&next=x#/rooms/XYZ789',
    '#/rooms/ABC234!',
    '#/rooms/ABC234extra',
    '#/rooms/ABC234/next',
    '#/rooms/ABC234#/rooms/XYZ789',
    '#/rooms/ABC234?room=XYZ789',
    '#/rooms/ABC234/rooms/XYZ789',
    '#/other/rooms/ABC234',
    '#/listen?room=ABC234',
    'https://dotify.example/?room=ABC234&room=XYZ789',
    'https://dotify.example/?room=ABC234#/rooms/XYZ789',
    'https://dotify.example/?room=ABC234#/?room=XYZ789',
    'https://dotify.example/rooms/ABC234?room=XYZ789',
    'https://dotify.example/rooms/ABC234#/rooms/XYZ789',
    'https://dotify.example/?room=ABC234#unexpected'
  ])('refuses the whole invitation %s', href => {
    expect(getInitialRoomCode(href)).toBe('');
    expect(getInitialRoomInvitation(href).kind).toMatch(/^(invalid|multiple)$/);
    expect(roomInvitationCode(href)).toBe('');
  });

  it('only considers established hash routes for remembered-name Web entry', () => {
    expect(getInitialRoomInvitation('https://dotify.example/ipfs/site/?theme=night#/rooms/abc234/')).toEqual({ kind: 'hash', code: 'ABC234' });
    expect(getInitialRoomInvitation('polkadot://dotify-test01.dot/?app=dotify-test01.dot#/rooms/abc234')).toEqual({ kind: 'hash', code: 'ABC234' });
    expect(getInitialRoomInvitation('#/?room=xy99')).toEqual({ kind: 'hash', code: 'XY99' });
    expect(roomInvitationCode('#/?room=xy99')).toBe('XY99');
    expect(roomInvitationCode('#/?room=xy99', true)).toBe('');
    for (const href of ['https://dotify.example/rooms/abc234', '?room=abc234']) {
      expect(getInitialRoomInvitation(href)).toEqual({ kind: 'explicit', code: 'ABC234' });
      expect(roomInvitationCode(href)).toBe('ABC234');
    }
  });

  it('leaves browsing, Product routing and unrelated anchors alone', () => {
    for (const href of ['', '#/rooms', '#/listen', '#main-content', 'https://dotify.example/?app=dotify-test01.dot', '/artists']) {
      expect(getInitialRoomInvitation(href)).toEqual({ kind: 'none', code: '' });
    }
  });
});
