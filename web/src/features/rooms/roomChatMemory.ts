import { useMemo } from 'react';
import { CHAT_TEXT_MAX_LENGTH } from '../../shared/social';
import type { Mode, RoomChatMessage } from '../../shared/types';
import type { ChatReadState } from './chatUnread';

type Participant = { id: string; displayName: string };
type Draft = { text: string; replyId?: string; mentionIds: string[] };
type Composer = { draft: Draft; sending: boolean; sendError: string; showActivity: boolean };
type Send = (text: string, details: { replyTo?: string; mentions: string[] }) => Promise<{ ok: boolean; message?: string }>;

export type ChatAnchor = { id?: string; offset: number; top: number };
type Bookmark = { read: ChatReadState | null; anchor: ChatAnchor | null };

function emptyDraft(): Draft {
  return { text: '', mentionIds: [] };
}

function validMentions(ids: string[], text: string, participants: Participant[]) {
  return ids.filter(id => participants.some(person => person.id === id && text.includes(`@${person.displayName}`)));
}

export function replyTarget(messages: RoomChatMessage[], replyId?: string) {
  return replyId ? messages.find(message => message.id === replyId && message.senderId !== 'dotify-confirmed-tip') : undefined;
}

/** One in-memory composer per room membership. Only RoomChat subscribes.
 * Navigation drops the view, never the in-flight acknowledgement. */
export class RoomChatMemory {
  private state: Composer = { draft: emptyDraft(), sending: false, sendError: '', showActivity: true };
  private listeners = new Set<() => void>();
  private bookmark: Bookmark = { read: null, anchor: null };
  private outgoing = new Set<string>();

  snapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private update(patch: Partial<Composer>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach(listener => listener());
  }

  remember(bookmark: Bookmark) {
    this.bookmark = bookmark;
  }

  recall() {
    return this.bookmark;
  }

  // A reconnect can rotate the socket ID. Preserve the side of each echoed
  // message only while this membership still has it in the bounded log.
  rememberOutgoing(messages: RoomChatMessage[], selfId: string | undefined) {
    this.outgoing = new Set(messages.filter(message => this.isOutgoing(message, selfId)).map(message => message.id));
  }

  isOutgoing(message: RoomChatMessage, selfId: string | undefined) {
    return (Boolean(selfId) && message.senderId === selfId) || this.outgoing.has(message.id);
  }

  edit(text: string, participants: Participant[]) {
    const { draft } = this.state;
    this.update({ draft: { ...draft, text, mentionIds: validMentions(draft.mentionIds, text, participants) } });
  }

  mention(person: Participant) {
    const { draft } = this.state;
    const text = draft.text.slice(0, draft.text.lastIndexOf('@')) + `@${person.displayName} `;
    if (text.length > CHAT_TEXT_MAX_LENGTH) return;
    this.update({ draft: { ...draft, text, mentionIds: [...new Set([...draft.mentionIds, person.id])].slice(0, 5) } });
  }

  reply(replyId?: string) {
    this.update({ draft: { ...this.state.draft, replyId } });
  }

  toggleActivity() {
    this.update({ showActivity: !this.state.showActivity });
  }

  pinFailed() {
    this.update({ sendError: 'Could not update the pinned message. Try again.' });
  }

  async submit(send: Send, messages: RoomChatMessage[], participants: Participant[]) {
    const { draft, sending } = this.state;
    const text = draft.text.trim();
    if (!text || sending) return;
    this.update({ sending: true, sendError: '' });
    try {
      const result = await send(text, {
        replyTo: replyTarget(messages, draft.replyId)?.id,
        mentions: validMentions(draft.mentionIds, text, participants)
      });
      // Editing another reply during delivery must survive even if its text is identical.
      if (result.ok) this.update({ sending: false, draft: this.state.draft === draft ? emptyDraft() : this.state.draft });
      else this.update({ sending: false, sendError: result.message || 'Message not sent. Your draft is still here.' });
    } catch {
      this.update({ sending: false, sendError: 'Couldn’t confirm delivery. Check the room before resending.' });
    }
  }
}

// Reconnecting may replace socket ids. Only the active membership owns this
// memory. Joining again starts fresh, including after leaving the same Room.
export function useRoomChatMemory(roomId: string, mode: Mode, identity: string | null) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => new RoomChatMemory(), [roomId, mode, identity]);
}
