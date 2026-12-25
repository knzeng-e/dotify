import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mode, RoomChatMessage } from '../../shared/types';
import { RoomChatMemory, replyTarget, useRoomChatMemory } from './roomChatMemory';
import { updateChatUnread } from './chatUnread';

const host = { id: 'host', displayName: 'Maya' };
const parent: RoomChatMessage = { id: 'line', senderId: host.id, senderName: host.displayName, text: 'Hear that?', ts: 100 };
const messages = [parent];

function beginReply() {
  const memory = new RoomChatMemory();
  memory.reply(parent.id);
  memory.edit('Yes @Ma', [host]);
  memory.mention(host);
  return memory;
}

afterEach(() => vi.unstubAllGlobals());

describe('Room chat memory', () => {
  it('keeps only this membership through browsing and reconnect, even when revisiting the same room or identity', () => {
    const ownerDocument = new EventTarget();
    vi.stubGlobal('window', { document: ownerDocument, HTMLIFrameElement: class {} });
    const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
    const root = createRoot(container as unknown as HTMLElement);
    let memory: RoomChatMemory;
    function Probe({ id, mode, account }: { id: string; mode: Mode; account: string | null }) {
      memory = useRoomChatMemory(id, mode, account);
      return null;
    }
    function session(id: string, mode: Mode = 'listener', account: string | null = null) {
      flushSync(() => root.render(<Probe id={id} mode={mode} account={account} />));
      return memory;
    }
    try {
      const guest = session('ABC234');
      guest.edit('One private thought', []);
      guest.reply(parent.id);
      const bookmark = { read: updateChatUnread(null, messages, 'guest', true), anchor: { id: parent.id, top: 12, offset: -2 } };
      guest.remember(bookmark);
      expect(session('ABC234')).toBe(guest);
      expect(session('ABC234').recall()).toEqual(bookmark);
      expect(session('ABC234', 'listener', 'account').snapshot().draft).toEqual({ text: '', mentionIds: [] });
      expect(session('ABC234').recall()).toEqual({ read: null, anchor: null });
      session('ABC234').edit('Another thought', []);
      expect(session('DEF567').snapshot().draft.text).toBe('');
      expect(session('ABC234').snapshot().draft.text).toBe('');
      session('ABC234').edit('Do not reuse', []);
      session('');
      expect(session('ABC234').snapshot().draft.text).toBe('');
      session('ABC234').edit('Old role', []);
      expect(session('ABC234', 'host').snapshot().draft.text).toBe('');
    } finally {
      root.unmount();
    }
  });

  it('relocates an expired unread boundary to the first retained incoming line', () => {
    const initial = updateChatUnread(null, messages, 'guest', true);
    const received = { ...parent, id: 'new', mentions: ['guest'] };
    const recent = { ...parent, id: 'recent' };
    const away = updateChatUnread(initial, [...messages, received, recent], 'guest', false);
    expect(away).toMatchObject({ firstUnread: 'new', unread: 2, mentions: 1 });
    const rolled = updateChatUnread(away, [{ ...parent, id: 'my-line', senderId: 'guest' }, recent], 'guest', false);
    expect(rolled).toMatchObject({ firstUnread: 'recent', unread: 1, mentions: 0 });
    expect(updateChatUnread(rolled, [recent], 'guest', false)).toEqual(rolled);
  });

  it('keeps echoed messages on the sender side through reconnect, never by matching names', () => {
    const memory = new RoomChatMemory();
    const namesake = { ...parent, senderId: 'different', id: 'another-line' };
    memory.rememberOutgoing([parent, namesake], host.id);
    expect(memory.isOutgoing(parent, undefined)).toBe(true);
    memory.rememberOutgoing([parent, namesake], 'new-socket');
    expect(memory.isOutgoing(parent, 'new-socket')).toBe(true);
    expect(memory.isOutgoing(namesake, 'new-socket')).toBe(false);
    expect(new RoomChatMemory().isOutgoing(parent, 'new-socket')).toBe(false);
    memory.rememberOutgoing([], 'new-socket');
    expect(memory.isOutgoing(parent, 'new-socket')).toBe(false);
  });

  it('holds one send through unsubscribe and remount and clears a confirmed reply while away', async () => {
    const memory = beginReply();
    const visit = vi.fn();
    const leave = memory.subscribe(visit);
    let ack!: () => void;
    const send = vi.fn(() => new Promise<{ ok: true }>(resolve => (ack = () => resolve({ ok: true }))));
    const request = memory.submit(send, messages, [host]);
    leave();
    expect(memory.snapshot()).toMatchObject({ sending: true, draft: { text: 'Yes @Maya ', replyId: parent.id, mentionIds: [host.id] } });
    await memory.submit(send, messages, [host]);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('Yes @Maya', { replyTo: parent.id, mentions: [host.id] });
    ack();
    await request;
    expect(visit).toHaveBeenCalledTimes(1);
    expect(memory.snapshot()).toMatchObject({ sending: false, sendError: '', draft: { text: '', mentionIds: [] } });
    expect(memory.snapshot().draft.replyId).toBeUndefined();
  });

  it('retains rejected and uncertain messages, without sending on navigation or subscription', async () => {
    const memory = beginReply();
    const draft = memory.snapshot().draft;
    const send = vi.fn().mockResolvedValueOnce({ ok: false, message: 'Reconnecting' }).mockRejectedValueOnce(new Error('timeout'));
    await memory.submit(send, messages, [host]);
    expect(memory.snapshot()).toMatchObject({ sending: false, sendError: 'Reconnecting', draft });
    memory.subscribe(vi.fn())();
    expect(send).toHaveBeenCalledTimes(1);
    await memory.submit(send, messages, [host]);
    expect(memory.snapshot()).toMatchObject({ sending: false, sendError: expect.stringContaining('before resending'), draft });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('does not clear a newer reply when a previous message with the same text succeeds', async () => {
    const memory = beginReply();
    const request = memory.submit(async () => ({ ok: true }), messages, [host]);
    memory.reply('next');
    await request;
    expect(memory.snapshot().draft).toEqual({ text: 'Yes @Maya ', replyId: 'next', mentionIds: [host.id] });
  });

  it('uses only retained reply targets and live mention ids even if the same name reconnects', async () => {
    const memory = beginReply();
    const replacement = { ...host, id: 'replacement' };
    const send = vi.fn(async () => ({ ok: true }));
    expect(replyTarget(messages, parent.id)).toBe(parent);
    expect(replyTarget([{ ...parent, senderId: 'dotify-confirmed-tip' }], parent.id)).toBeUndefined();
    expect(replyTarget([], parent.id)).toBeUndefined();
    await memory.submit(send, [], [replacement]);
    expect(send).toHaveBeenCalledWith('Yes @Maya', { replyTo: undefined, mentions: [] });
  });
});
