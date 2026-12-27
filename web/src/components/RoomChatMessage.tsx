import { localizedContribution, useConversationCopy } from '../i18n/conversation';
import { memo, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { BadgeCheck, HeartHandshake, MoreHorizontal, Pin, Reply } from 'lucide-react';
import type { RoomChatMessage as Message } from '../shared/types';
import { formatClockTime } from '../shared/utils/format';
import { Avatar } from './Presence';
import { useSwipeReply } from '../features/rooms/useSwipeReply';

export const RoomChatMessage = memo(function RoomChatMessage({
  message,
  continuation,
  self,
  hostId,
  canPin,
  pinDisabled,
  onReply,
  onPin
}: {
  message: Message;
  continuation: boolean;
  self: boolean;
  hostId?: string;
  canPin: boolean;
  pinDisabled?: boolean;
  onReply: (message: Message) => void;
  onPin: (id: string) => void;
}) {
  const t = useConversationCopy();
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const lastTouchActivationAt = useRef(0);
  const reply = () => {
    setActionsOpen(false);
    onReply(message);
  };
  const { offset, replyReady, ...swipe } = useSwipeReply(reply);
  useEffect(() => {
    if (!actionsOpen) return;
    function outside(event: globalThis.PointerEvent) {
      if (!rowRef.current?.contains(event.target as Node)) setActionsOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [actionsOpen]);
  useLayoutEffect(() => {
    if (!actionsOpen) return;
    actionsRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [actionsOpen]);
  if (message.senderId === 'dotify-confirmed-tip')
    return (
      <div className='room-chat-activity' data-contribution='true'>
        <HeartHandshake size={15} aria-hidden='true' />
        <span>{localizedContribution(t, message)}</span>
      </div>
    );
  const name = message.artist?.name ?? message.senderName;
  const timestamp = new Date(message.ts);
  return (
    <div
      ref={rowRef}
      className='room-chat-row room-chat-interactive'
      data-message-id={message.id}
      data-self={self || undefined}
      data-continuation={continuation || undefined}
      data-artist={Boolean(message.artist) || undefined}
      data-actions-open={actionsOpen || undefined}
      data-swiping={offset > 0 || undefined}
      style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
      {...swipe}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setActionsOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && actionsOpen) {
          event.stopPropagation();
          setActionsOpen(false);
          actionRef.current?.focus();
        }
      }}
    >
      {offset > 0 && <Reply className='room-chat-swipe-cue' size={18} aria-hidden='true' data-ready={replyReady} />}
      {!self && <Avatar name={name} size={26} />}
      <div className='room-chat-body'>
        <div className={continuation || (self && !message.artist) ? 'sr-only' : 'room-chat-heading'}>
          <bdi className='room-chat-name'>{name}</bdi>
          {message.artist && (
            <span className='room-chat-artist' title={t('Verified artist of {title} on room entry', { title: message.artist.title })}>
              <BadgeCheck size={13} aria-hidden='true' />
              {t('Artist')}
            </span>
          )}
          {message.senderId === hostId && <span className='room-chat-role'>{t('Host')}</span>}
          {self && <span className='room-chat-you'>{t('You')}</span>}
        </div>
        {message.replyTo && (
          <blockquote className='room-chat-quote'>
            <strong>
              <bdi>{message.replyTo.senderName}</bdi>
            </strong>{' '}
            <bdi>{message.replyTo.text}</bdi>
          </blockquote>
        )}
        <div className='room-chat-content'>
          <span className='room-chat-text' dir='auto'>
            {message.text}
          </span>
          {Number.isFinite(timestamp.getTime()) && (
            <time className='room-chat-time' dateTime={timestamp.toISOString()}>
              {formatClockTime(message.ts, t.locale)}
            </time>
          )}
        </div>
        <button
          ref={actionRef}
          type='button'
          className='room-chat-action-trigger'
          aria-label={t('Message actions for {name}', { name })}
          aria-expanded={actionsOpen}
          aria-controls={actionsId}
          title={t('Message actions')}
          onPointerDown={event => event.stopPropagation()}
          onPointerUp={event => {
            event.stopPropagation();
            if (event.pointerType !== 'touch') return;
            // Mobile browsers can suppress the compatibility click after a
            // preceding swipe has used pointer capture. Activate directly on
            // touch release, then ignore only that touch's generated click.
            lastTouchActivationAt.current = performance.now();
            setActionsOpen(open => !open);
          }}
          onClick={event => {
            if (event.detail !== 0 && lastTouchActivationAt.current && performance.now() - lastTouchActivationAt.current < 750) return;
            setActionsOpen(open => !open);
          }}
        >
          <MoreHorizontal size={16} aria-hidden='true' />
        </button>
        <div
          ref={actionsRef}
          id={actionsId}
          className='room-chat-message-actions'
          hidden={!actionsOpen}
          role='group'
          aria-label={t('Message actions')}
          onPointerDown={event => event.stopPropagation()}
          onPointerUp={event => event.stopPropagation()}
        >
          <button type='button' onClick={reply} aria-label={t('Reply to {name}', { name })}>
            <Reply size={14} aria-hidden='true' /> {t('Reply')}
          </button>
          {canPin && (
            <button
              type='button'
              disabled={pinDisabled}
              title={pinDisabled ? t('Reconnect to pin this message') : undefined}
              onClick={() => {
                setActionsOpen(false);
                actionRef.current?.focus();
                onPin(message.id);
              }}
              aria-label={t('Pin message from {name}', { name })}
            >
              <Pin size={14} aria-hidden='true' /> {t('Pin for 10 min')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
});
