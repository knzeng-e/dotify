import { describe, expect, it } from 'vitest';
import { roomInvitationCode } from './roomInvitation';
import { buildSessionLink } from './roomState';

describe('pasted room invitations', () => {
  it.each([
    '  abc234 ',
    '#/rooms/abc234',
    '/rooms/abc234',
    'https://muzinga.netlify.app/rooms/abc234',
    'https://dotify-test01.dev-dot.li/#/rooms/ABC234',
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
