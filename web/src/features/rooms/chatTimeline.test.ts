import { describe, expect, it } from 'vitest';
import { chatTimeline, continuesConversation, typingLabel } from './chatTimeline';
import { updateChatUnread } from './chatUnread';
import type { RoomActivity, RoomChatMessage } from '../../shared/types';

const message = (id: string, extra = {}): RoomChatMessage => ({ id, senderId: 'guest', senderName: 'Ada', text: 'Hello', ts: 1000, ...extra });
describe('room conversation', () => {
  it('groups adjacent presence but keeps messages and artist welcomes distinct', () => {
    const event = (id: string, kind: RoomActivity['kind'], ts: number): RoomActivity => ({ id, kind, ts, text: id });
    const events = [event('a', 'joined', 10), event('b', 'joined', 20), event('c', 'artist-joined', 30), event('d', 'joined', 1100)];
    expect(chatTimeline([message('m')], events, true).map(row => row.text ?? row.message?.text)).toEqual(['a b', 'c', 'Hello', 'd']);
    expect(chatTimeline([message('m')], events, false)).toHaveLength(1);
  });
  it.each(['joined', 'artist-joined'] as const)('places a delayed %s event before a first line in the same millisecond', kind => {
    const events: RoomActivity[] = [{ id: 'arrival', kind, text: 'Ada', ts: 1000 }];
    const messages = [message('earlier', { ts: 999 }), message('hello'), message('again')];
    expect(chatTimeline(messages, events, true).map(row => row.id)).toEqual(['earlier', 'arrival', 'hello', 'again']);
    expect(chatTimeline(messages, events, false).map(row => row.id)).toEqual(['earlier', 'hello', 'again']);
  });
  it('counts new chat and direct replies, never history, own messages or tips', () => {
    let state = updateChatUnread(null, [message('history')], 'self', false);
    expect(state.unread).toBe(0);
    const messages = [
      message('history'),
      message('new', { mentions: ['self'] }),
      message('tip', { senderId: 'dotify-confirmed-tip' }),
      message('own', { senderId: 'self' }),
      message('reply', { replyTo: { senderId: 'self' } })
    ];
    state = updateChatUnread(state, messages, 'self', false);
    expect(state).toMatchObject({ unread: 2, mentions: 2, firstUnread: 'new' });
    expect(updateChatUnread(state, messages, 'self', false).unread).toBe(2);
    expect(updateChatUnread(state, messages, 'self', true)).toMatchObject({ unread: 0, mentions: 0, firstUnread: undefined });
  });
  it('keeps typing labels bounded', () => {
    expect(typingLabel([])).toBe('');
    expect(typingLabel(['Ada'])).toBe('Ada is typing…');
    expect(typingLabel(['Ada', 'Bo'])).toBe('Ada and Bo are typing…');
    expect(typingLabel(['Ada', 'Bo', 'Cam'])).toBe('Several people are typing…');
  });
  it('keeps a speaker together briefly without extending an artist label across an identity change', () => {
    const previous = message('first');
    expect(continuesConversation(previous, message('next'))).toBe(true);
    expect(continuesConversation(undefined, message('after-an-event'))).toBe(false);
    expect(continuesConversation(previous, message('later', { ts: previous.ts + 120_000 }))).toBe(false);
    expect(continuesConversation(previous, message('namesake', { senderId: 'other' }))).toBe(false);
    expect(continuesConversation(previous, message('renamed', { senderName: 'Mina' }))).toBe(false);
    expect(continuesConversation(previous, message('reply', { replyTo: { id: 'first' } }))).toBe(false);
    const artist = { name: 'Ada', title: 'By the sea', runtime: 'one', hash: 'original' };
    const signed = message('signed', { artist });
    expect(continuesConversation(signed, message('still-signed', { artist }))).toBe(true);
    expect(continuesConversation(signed, message('new-release', { artist: { ...artist, hash: 'next' } }))).toBe(false);
    expect(continuesConversation(signed, message('cleared'))).toBe(false);
  });
});
