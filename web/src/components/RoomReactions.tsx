import { useConversationCopy } from '../i18n/conversation';
import { Smile, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSessionContext } from '../app/providers';
import { appendVisibleReactions, type VisibleReaction } from '../features/rooms/reactionPresentation';
import { ROOM_REACTIONS } from '../shared/social';

const REACTION_LABELS = ['heart', 'fire', 'leaf', 'sparkle', 'raise', 'tear'] as const;

export function RoomReactions({ selfId }: { selfId: string | undefined }) {
  const t = useConversationCopy();
  const { reactionFeed, sendRoomReaction, socketStatus } = useSessionContext();
  const [visible, setVisible] = useState<VisibleReaction[]>([]);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // Returning to the player must not replay the session's retained reaction feed.
  const seenRef = useRef(new Set(reactionFeed.map(reaction => reaction.id)));
  const connected = socketStatus === 'online';

  useEffect(() => {
    const fresh = reactionFeed.filter(reaction => !seenRef.current.has(reaction.id));
    for (const reaction of fresh) seenRef.current.add(reaction.id);
    if (seenRef.current.size > 200) seenRef.current = new Set(reactionFeed.map(reaction => reaction.id));
    if (fresh.length) setVisible(current => appendVisibleReactions(current, fresh, Date.now()));
  }, [reactionFeed]);

  useEffect(() => {
    if (!visible.length) return;
    const nextExpiry = Math.min(...visible.map(reaction => reaction.expiresAt));
    const timer = window.setTimeout(
      () => setVisible(current => current.filter(reaction => reaction.expiresAt > Date.now())),
      Math.max(0, nextExpiry - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [visible]);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>('.room-reaction-picker button')?.focus();
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const latest = visible[visible.length - 1];
  const reactionLabel = (emoji: string) => {
    const key = REACTION_LABELS[ROOM_REACTIONS.findIndex(item => item === emoji)];
    return key ? t(key) : emoji;
  };
  const latestName = latest?.senderId === selfId ? t('You') : latest?.senderName;

  return (
    <div
      className='room-reaction-dock'
      ref={rootRef}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          toggleRef.current?.focus();
        }
      }}
      onBlur={event => {
        // WebKit can blur the first button with no related target before it
        // clicks another. Outside taps are already handled on pointerdown.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <div className='room-reaction-activity' role='status' aria-atomic='true'>
        {latest ? (
          <>
            <span aria-hidden='true'>{latest.emoji}</span>
            <span>
              <strong>{latestName}</strong>
              <span className='sr-only'> {t('reacted {reaction}', { reaction: reactionLabel(latest.emoji) })}</span>
            </span>
          </>
        ) : (
          <span className='room-reaction-quiet'>{connected ? t('React in room') : t('Reconnecting')}</span>
        )}
      </div>
      <div className='room-reaction-trail' aria-hidden='true'>
        {visible.map((reaction, index) => (
          <span key={reaction.id} style={{ right: `${16 + (index % 3) * 38}px` }}>
            {reaction.emoji}
          </span>
        ))}
      </div>
      <div
        className={open ? 'room-reaction-picker' : undefined}
        id='room-reaction-picker'
        role='group'
        aria-label={open ? t('All reactions') : t('Send a reaction to the room')}
      >
        <div className='room-reaction-options'>
          {(open ? ROOM_REACTIONS : ROOM_REACTIONS.slice(0, 2)).map(emoji => (
            <button
              type='button'
              className='room-react-btn'
              key={emoji}
              disabled={!connected}
              aria-label={t('React {reaction}', { reaction: reactionLabel(emoji) })}
              title={t('React {reaction}', { reaction: reactionLabel(emoji) })}
              onClick={() => {
                sendRoomReaction(emoji);
                if (open) {
                  setOpen(false);
                  toggleRef.current?.focus();
                }
              }}
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
      <button
        type='button'
        className='room-react-btn'
        ref={toggleRef}
        aria-expanded={open}
        aria-controls='room-reaction-picker'
        aria-label={open ? t('Close reactions') : t('More reactions')}
        title={open ? t('Close reactions') : t('More reactions')}
        onClick={() => setOpen(current => !current)}
      >
        {open ? <X size={20} /> : <Smile size={20} />}
      </button>
    </div>
  );
}
