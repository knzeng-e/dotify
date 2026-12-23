import { ArrowDown, LoaderCircle, MessageCircle, Send, ListFilter, BadgeCheck, Pin, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { useSessionContext } from '../app/providers';
import { roomPresenceCount } from '../features/rooms/roomState';
import { PanelTitle } from '../shared/ui/PanelTitle';
import { CHAT_TEXT_MAX_LENGTH } from '../shared/social';
import { RoomChatMessage } from './RoomChatMessage';
import { chatTimeline, typingLabel } from '../features/rooms/chatTimeline';
import { useChatReading } from '../features/rooms/useChatReading';
import { replyTarget } from '../features/rooms/roomChatMemory';

export function RoomChat({
  active = true,
  reactions,
  onUnreadChange,
  onMentionChange
}: {
  active?: boolean;
  reactions?: ReactNode;
  onUnreadChange?: (unread: number) => void;
  onMentionChange?: (count: number) => void;
}) {
  const session = useSessionContext();
  const { roomId, chatMessages, sendChatMessage, chatMemory } = session;
  const {
    draft: { text: draft, replyId },
    sending,
    sendError,
    showActivity
  } = useSyncExternalStore(chatMemory.subscribe, chatMemory.snapshot);
  const replyTo = replyTarget(chatMessages, replyId);
  const [clock, setClock] = useState(() => Date.now());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastTypingRef = useRef(0);
  const connected = session.socketStatus === 'online';
  const selfId = session.socketRef.current?.id;
  const hostId = session.mode === 'host' ? selfId : session.hostIdRef.current;

  const { listRef, noteScrollInput, onScroll, follow, unread, mentions, firstUnread } = useChatReading(chatMemory, chatMessages, selfId, active);

  useEffect(() => onUnreadChange?.(unread), [unread, onUnreadChange]);
  useEffect(() => onMentionChange?.(mentions), [mentions, onMentionChange]);
  const socket = session.socketRef.current;
  useEffect(() => {
    if (!active || !draft.trim() || !connected) {
      socket?.emitVolatile('room:typing', { active: false });
      lastTypingRef.current = 0;
    }
  }, [active, draft, connected, socket]);
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    const hidden = () => {
      if (!document.hidden) return;
      lastTypingRef.current = 0;
      socket?.emitVolatile('room:typing', { active: false });
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', hidden);
      socket?.emitVolatile('room:typing', { active: false });
    };
  }, [socket]);

  // Resize only the editor, never remount it: selection, IME and keyboard survive sends.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = '0px';
    const line = Number.parseFloat(getComputedStyle(input).lineHeight) || 24;
    input.style.height = `${Math.min(Math.max(44, input.scrollHeight), line * 3 + 16)}px`;
  }, [draft, active]);

  if (!roomId) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || sending || !connected || !active) return;
    follow();
    await chatMemory.submit(sendChatMessage, chatMessages, participants);
  }
  function pin(id: string | null) {
    socket?.request('room:pin', { id }, { timeoutMs: 5000, volatile: true }, (error, result) => {
      if (error || !result?.ok) chatMemory.pinFailed();
    });
  }
  const timeline = chatTimeline(chatMessages, session.roomActivity, showActivity);
  const typing = typingLabel(session.roomTyping.filter(entry => entry.id !== selfId && entry.expiresAt > clock).map(entry => entry.name));
  const mentionQuery = /(?:^|\s)@([^@]*)$/.exec(draft)?.[1];
  const participants = [...session.listeners, { id: hostId ?? '', displayName: session.hostName }].filter(person => person.id && person.id !== selfId);
  const suggestions =
    mentionQuery === undefined ? [] : participants.filter(person => person.displayName.toLowerCase().startsWith(mentionQuery.toLowerCase())).slice(0, 5);

  return (
    <div className='doc-panel room-chat-panel'>
      <PanelTitle icon={MessageCircle} title='Room chat' meta={connected ? `${roomPresenceCount(session.listenerCount, true)} here` : 'Reconnecting'} />
      <div className='room-chat-status'>
        <div className='room-chat-typing' role='status' aria-live={active ? 'polite' : 'off'}>
          {typing && (
            <>
              <span aria-hidden='true'>•••</span> {typing}
            </>
          )}
        </div>
        <button
          type='button'
          className='text-action room-chat-activity-toggle'
          aria-label='Room activity'
          aria-pressed={showActivity}
          title='Show or hide arrivals, departures, track changes and confirmed tips in this chat'
          onClick={() => chatMemory.toggleActivity()}
        >
          <ListFilter size={14} aria-hidden='true' />
          <span>Room activity</span>
          <span className='room-chat-activity-state'>{showActivity ? 'On' : 'Off'}</span>
        </button>
      </div>
      {session.pinnedMessage && (
        <div className='room-chat-pinned'>
          <Pin size={15} aria-hidden='true' />
          <p>
            <strong>{session.pinnedMessage.senderName}</strong> {session.pinnedMessage.text}
          </p>
          {session.mode === 'host' && (
            <button type='button' className='text-action' aria-label='Unpin message' onClick={() => pin(null)}>
              <X size={16} />
            </button>
          )}
        </div>
      )}

      <div className='room-chat-stream'>
        <div
          className='room-chat-list'
          ref={listRef}
          onScroll={onScroll}
          onWheel={event => {
            if (event.deltaY && !event.ctrlKey) noteScrollInput();
          }}
          onTouchMove={event => {
            if (event.touches.length === 1) noteScrollInput();
          }}
          onKeyDown={event => {
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) noteScrollInput();
          }}
          role='log'
          aria-live={active ? 'polite' : 'off'}
          aria-relevant='additions'
          aria-label='Room chat messages'
        >
          <div className='room-chat-messages'>
            {timeline.length === 0 ? (
              <div className='room-chat-empty'>
                <MessageCircle size={24} aria-hidden='true' />
                <p>Room chat</p>
                <span>Listen quietly or say hello.</span>
              </div>
            ) : (
              timeline.map(entry => (
                <div key={entry.id}>
                  {firstUnread === entry.id && <div className='room-chat-unread-divider'>New messages</div>}
                  {entry.message ? (
                    <RoomChatMessage
                      message={entry.message}
                      selfId={selfId}
                      hostId={hostId}
                      canPin={session.mode === 'host'}
                      pinDisabled={!connected}
                      onPin={pin}
                      onReply={message => {
                        chatMemory.reply(message.id);
                        inputRef.current?.focus();
                      }}
                    />
                  ) : (
                    <div className='room-chat-activity' data-artist={Boolean(entry.activity?.artist) || undefined}>
                      {entry.activity?.artist && <BadgeCheck size={16} aria-hidden='true' />}
                      <span>{entry.text}</span>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {unread > 0 && (
          <button type='button' className='room-chat-latest' onClick={() => follow()}>
            <ArrowDown size={14} aria-hidden='true' /> {unread} new {unread === 1 ? 'message' : 'messages'}
          </button>
        )}
      </div>
      {reactions}
      {replyTo && (
        <div className='room-chat-reply-draft'>
          <span>
            Replying to <strong>{replyTo.artist?.name ?? replyTo.senderName}</strong> · {replyTo.text}
          </span>
          <button type='button' className='text-action' aria-label='Cancel reply' onClick={() => chatMemory.reply()}>
            <X size={16} />
          </button>
        </div>
      )}
      {suggestions.length > 0 && (
        <div className='room-chat-mention-picker' aria-label='Mention someone'>
          {suggestions.map(person => (
            <button
              type='button'
              key={person.id}
              onClick={() => {
                chatMemory.mention(person);
                inputRef.current?.focus();
              }}
            >
              @{person.displayName}
            </button>
          ))}
        </div>
      )}

      {(!connected || sendError) && (
        <p className='room-chat-connection' role='status'>
          {!connected ? 'Reconnecting. Your draft stays here.' : sendError}
        </p>
      )}
      <form className='room-chat-form' onSubmit={event => void handleSubmit(event)} aria-busy={sending}>
        <textarea
          rows={1}
          className='field'
          ref={inputRef}
          value={draft}
          onChange={event => {
            const value = event.target.value;
            chatMemory.edit(value, participants);
            if (active && value.trim() && connected && !document.hidden && Date.now() - lastTypingRef.current > 1500) {
              socket?.emitVolatile('room:typing', { active: true });
              lastTypingRef.current = Date.now();
            }
          }}
          onBlur={() => {
            lastTypingRef.current = 0;
            socket?.emitVolatile('room:typing', { active: false });
          }}
          placeholder='Message the room'
          maxLength={CHAT_TEXT_MAX_LENGTH}
          aria-label='Message the room'
          autoComplete='off'
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229 && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          onPointerDown={event => event.preventDefault()}
          className='room-chat-send'
          type='submit'
          disabled={!draft.trim() || sending || !connected}
          aria-label='Send message'
        >
          {sending ? <LoaderCircle size={18} /> : <Send size={18} />}
        </button>
      </form>
      {draft.length >= CHAT_TEXT_MAX_LENGTH - 30 && (
        <span className='room-chat-limit' role='status'>
          {draft.length}/{CHAT_TEXT_MAX_LENGTH}
        </span>
      )}
    </div>
  );
}
