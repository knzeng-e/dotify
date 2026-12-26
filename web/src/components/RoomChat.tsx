import { useConversationCopy } from '../i18n/conversation';
import { ArrowDown, LoaderCircle, MessageCircle, Send, ListFilter, BadgeCheck, Pin, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { useSessionContext } from '../app/providers';
import { roomPresenceCount } from '../features/rooms/roomState';
import { PanelTitle } from '../shared/ui/PanelTitle';
import { CHAT_TEXT_MAX_LENGTH } from '../shared/social';
import { RoomChatMessage } from './RoomChatMessage';
import { chatTimeline, continuesConversation, typingLabel } from '../features/rooms/chatTimeline';
import { useChatReading } from '../features/rooms/useChatReading';
import { replyTarget } from '../features/rooms/roomChatMemory';
import type { RoomChatMessage as Message } from '../shared/types';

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
  const t = useConversationCopy();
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

  useLayoutEffect(() => chatMemory.rememberOutgoing(chatMessages, selfId), [chatMemory, chatMessages, selfId]);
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
    const hidden = () => {
      if (!document.hidden) return;
      lastTypingRef.current = 0;
      socket?.emitVolatile('room:typing', { active: false });
    };
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      socket?.emitVolatile('room:typing', { active: false });
    };
  }, [socket]);

  // The chat can stay mounted as people listen. Only wake it for a real
  // typing expiry, even when the network loses the last stop event.
  useEffect(() => {
    if (!session.roomTyping.length) return;
    const nextExpiry = Math.min(...session.roomTyping.map(entry => entry.expiresAt).filter(time => time > clock));
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [clock, session.roomTyping]);

  // Resize only the editor, never remount it: selection, IME and keyboard survive sends.
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = '0px';
    const line = Number.parseFloat(getComputedStyle(input).lineHeight) || 24;
    input.style.height = `${Math.min(Math.max(44, input.scrollHeight), line * 3 + 16)}px`;
  }, [draft, active]);

  const pin = useCallback(
    (id: string | null) => {
      socket?.request('room:pin', { id }, { timeoutMs: 5000, volatile: true }, (error, result) => {
        if (error || !result?.ok) chatMemory.pinFailed();
      });
    },
    [socket, chatMemory]
  );
  const reply = useCallback(
    (message: Message) => {
      chatMemory.reply(message.id);
      inputRef.current?.focus();
    },
    [chatMemory]
  );

  const timeline = useMemo(() => chatTimeline(chatMessages, session.roomActivity, showActivity, t), [chatMessages, session.roomActivity, showActivity, t]);

  if (!roomId) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || sending || !connected || !active) return;
    follow();
    await chatMemory.submit(sendChatMessage, chatMessages, participants);
  }
  const typing = typingLabel(
    session.roomTyping.filter(entry => entry.id !== selfId && entry.expiresAt > clock).map(entry => entry.name),
    t
  );
  const mentionQuery = /(?:^|\s)@([^@]*)$/.exec(draft)?.[1];
  const participants = [...session.listeners, { id: hostId ?? '', displayName: session.hostName }].filter(person => person.id && person.id !== selfId);
  const suggestions =
    mentionQuery === undefined ? [] : participants.filter(person => person.displayName.toLowerCase().startsWith(mentionQuery.toLowerCase())).slice(0, 5);

  return (
    <div className='doc-panel room-chat-panel'>
      <PanelTitle
        icon={MessageCircle}
        title={t('Room chat')}
        meta={connected ? t('{count} here', { count: roomPresenceCount(session.listenerCount, true) }) : t('Reconnecting')}
      />
      <div className='room-chat-status' data-typing={Boolean(typing) || undefined}>
        <div className='room-chat-typing' role='status' aria-live={active ? 'polite' : 'off'}>
          {typing && (
            <>
              <span className='room-chat-dots' aria-hidden='true'>
                <i />
                <i />
                <i />
              </span>{' '}
              <bdi title={typing}>{typing}</bdi>
            </>
          )}
        </div>
        <button
          type='button'
          className='text-action room-chat-activity-toggle'
          aria-label={t('Room activity')}
          aria-pressed={showActivity}
          title={t('Show or hide arrivals, departures, track changes and confirmed tips in this chat')}
          onClick={() => chatMemory.toggleActivity()}
        >
          <ListFilter size={14} aria-hidden='true' />
          <span>{t('Room activity')}</span>
          <span className='room-chat-activity-state'>{showActivity ? t('On') : t('Off')}</span>
        </button>
      </div>
      {session.pinnedMessage && (
        <div className='room-chat-pinned'>
          <Pin size={15} aria-hidden='true' />
          <p>
            <strong>{session.pinnedMessage.artist?.name ?? session.pinnedMessage.senderName}</strong> {session.pinnedMessage.text}
          </p>
          {session.mode === 'host' && (
            <button type='button' className='text-action' aria-label={t('Unpin message')} onClick={() => pin(null)}>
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
          aria-label={t('Room chat messages')}
        >
          <div className='room-chat-messages'>
            {timeline.length === 0 ? (
              <div className='room-chat-empty'>
                <MessageCircle size={24} aria-hidden='true' />
                <p>{t('Room chat')}</p>
                <span>{t('Listen quietly or say hello.')}</span>
              </div>
            ) : (
              timeline.map((entry, index) => (
                <div key={entry.id}>
                  {firstUnread === entry.id && <div className='room-chat-unread-divider'>{t('New messages')}</div>}
                  {entry.message ? (
                    <RoomChatMessage
                      message={entry.message}
                      continuation={firstUnread !== entry.id && continuesConversation(timeline[index - 1]?.message, entry.message)}
                      self={chatMemory.isOutgoing(entry.message, selfId)}
                      hostId={hostId}
                      canPin={session.mode === 'host'}
                      pinDisabled={!connected}
                      onPin={pin}
                      onReply={reply}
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
            <ArrowDown size={14} aria-hidden='true' /> {t(unread === 1 ? '{count} new message' : '{count} new messages', { count: unread })}
          </button>
        )}
      </div>
      {reactions}
      {replyTo && (
        <div className='room-chat-reply-draft'>
          <span>
            {t('Replying to')} <strong>{replyTo.artist?.name ?? replyTo.senderName}</strong> · {replyTo.text}
          </span>
          <button type='button' className='text-action' aria-label={t('Cancel reply')} onClick={() => chatMemory.reply()}>
            <X size={16} />
          </button>
        </div>
      )}
      {suggestions.length > 0 && (
        <div className='room-chat-mention-picker' aria-label={t('Mention someone')}>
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
          {!connected ? t('Reconnecting. Your draft stays here.') : t.known(sendError)}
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
          placeholder={t('Message the room')}
          maxLength={CHAT_TEXT_MAX_LENGTH}
          aria-label={t('Message the room')}
          autoComplete='off'
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229 && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          // Keep the composer focused without cancelling WebKit's touch-to-click sequence.
          onMouseDown={event => event.preventDefault()}
          className='room-chat-send'
          type='submit'
          disabled={!draft.trim() || sending || !connected}
          aria-label={t('Send message')}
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
