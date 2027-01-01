import { useConversationCopy } from '../i18n/conversation';
import { ArrowRight, Disc3, Headphones, Radio, Users, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Dialog } from './Dialog';
import { CoverImage } from './CoverImage';
import { AvatarStack, roomPresenceNames } from './Presence';
import { isChosenDisplayName, sanitizeDisplayName } from '../features/identity/walletIdentity';
import { invalidRoomInvitation, roomInvitationCode } from '../features/rooms/roomInvitation';
import type { RoomEntryState } from '../features/rooms/roomEntryState';
import { roomHostDisplayName, roomPresenceCount } from '../features/rooms/roomState';
import type { OpenRoom, SessionAction } from '../shared/types';

type JoinRoomModalProps = {
  displayName: string;
  joinCode: string;
  invitationError?: 'invalid' | 'multiple';
  room?: OpenRoom;
  inRoom?: boolean;
  thresholdState?: RoomEntryState;
  sessionAction: SessionAction;
  onSetJoinCode: (code: string) => void;
  onJoin: (code: string, displayName: string) => void;
  onRetry: () => void;
  onClose: () => void;
};

export function JoinRoomModal({
  displayName,
  joinCode,
  invitationError,
  room,
  inRoom,
  thresholdState = 'idle',
  sessionAction,
  onSetJoinCode,
  onJoin,
  onRetry,
  onClose
}: JoinRoomModalProps) {
  const t = useConversationCopy();
  const entryField = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(invitationError);
  const [editingCode, setEditingCode] = useState(false);
  // Follow the current account's seed until the person edits it. Only a
  // submitted invitation may change the name used by other room actions.
  const [draftName, setDraftName] = useState<string>();
  const name = draftName ?? (isChosenDisplayName(displayName) ? displayName : '');
  const isJoining = sessionAction === 'joining';
  const isResolving = thresholdState === 'resolving';
  const isServiceUnavailable = thresholdState === 'service-unavailable';
  const isRoomUnavailable = thresholdState === 'room-unavailable';
  const isFull = room?.isFull === true;
  const isThreshold = Boolean(room) || thresholdState === 'ready' || isResolving || isServiceUnavailable || isRoomUnavailable;
  const hasChosenName = isChosenDisplayName(name);
  const hasPrefilledCode = Boolean(joinCode.trim());
  const roomTrack = room?.track;
  const hostDisplayName = roomHostDisplayName(room?.hostName);
  const peopleHere = room ? roomPresenceCount(room.listenerCount, true) : 0;
  const allowAutomaticFocus = typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isJoining || isResolving || isServiceUnavailable || isRoomUnavailable || isFull || !hasChosenName) return;
    const code = isThreshold ? (room?.roomId ?? joinCode.trim()) : roomInvitationCode(joinCode, inRoom);
    if (!code) {
      setError('invalid');
      return;
    }
    onJoin(code, sanitizeDisplayName(name));
  }

  const eyebrow = isFull
    ? t('Room full')
    : room
      ? t('Live room')
      : isResolving
        ? t('Finding room')
        : isServiceUnavailable
          ? t('Connection interrupted')
          : isRoomUnavailable
            ? t('Room unavailable')
            : t('Join a room');
  const title = isFull
    ? hostDisplayName
      ? t('{name} is at capacity', { name: hostDisplayName })
      : t('This room is at capacity')
    : room
      ? hostDisplayName
        ? t('{name} welcomes you', { name: hostDisplayName })
        : t('A listening room welcomes you')
      : isResolving
        ? t('Finding this room')
        : isServiceUnavailable
          ? t("We can't reach this room yet")
          : isRoomUnavailable
            ? t('This room is unavailable')
            : thresholdState === 'ready'
              ? t('Join this listening room')
              : t('Join a room');
  const description = room
    ? isFull
      ? t(peopleHere === 1 ? '{count} person is here, which is the current listener cap.' : '{count} people are here, which is the current listener cap.', {
          count: peopleHere
        })
      : t('Enter your name or nickname to join the chat and listen.')
    : isResolving
      ? t('Loading host, track, and presence.')
      : isServiceUnavailable
        ? t('The room may still be live. Reconnect before trying again.')
        : isRoomUnavailable
          ? t('This room may have ended or expired.')
          : thresholdState === 'ready'
            ? t('Enter your name or nickname to join and listen.')
            : t('Paste a room code or link.');

  return (
    <Dialog
      className='join-room-modal'
      labelledBy='join-room-title'
      describedBy='join-room-description'
      initialFocus={allowAutomaticFocus ? entryField : 'first'}
      onClose={onClose}
    >
      <div className='modal-header'>
        <div className='modal-icon'>{isThreshold ? <Radio size={20} /> : <Headphones size={20} />}</div>
        <button className='modal-close' type='button' onClick={onClose} aria-label={t('Close')}>
          <X size={16} />
        </button>
      </div>
      <div className='modal-copy'>
        <p className='modal-eyebrow'>{eyebrow}</p>
        <h2 id='join-room-title'>{title}</h2>
        <p id='join-room-description' aria-live='polite'>
          {description}
        </p>
      </div>

      {room && (
        <section
          className='room-threshold-preview'
          aria-label={hostDisplayName ? t('Room hosted by {name}', { name: hostDisplayName }) : t('Listening room preview')}
        >
          <div className='room-threshold-art' aria-hidden='true'>
            {roomTrack?.imageRef ? <CoverImage src={roomTrack.imageRef} alt='' fallbackLabel={roomTrack.title} /> : <Disc3 size={40} />}
          </div>
          <div className='room-threshold-copy'>
            <span className='room-threshold-live'>
              <i className='live-dot' data-online='true' aria-hidden='true' /> {t('Live now')}
            </span>
            <strong>{roomTrack?.title ?? t('A shared listening moment')}</strong>
            <span>{roomTrack?.artist ?? t('Live on Dotify')}</span>
            <span className='room-threshold-presence'>
              <AvatarStack names={roomPresenceNames(room.hostName, room.listenerCount, room.roomId)} max={4} size={26} />
              <span>
                <Users size={14} aria-hidden='true' /> {t(isFull ? '{count} here · full' : '{count} here', { count: peopleHere })}
              </span>
            </span>
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} aria-describedby='join-room-description' aria-busy={isResolving}>
        {!isServiceUnavailable && !isRoomUnavailable && (
          <>
            <label className='create-room-label' htmlFor='join-room-name'>
              {t('Your name or nickname')}
            </label>
            <input
              id='join-room-name'
              className='field'
              value={name}
              onChange={event => setDraftName(event.target.value)}
              placeholder={t('e.g. Alex')}
              maxLength={32}
              autoComplete='nickname'
              ref={hasPrefilledCode ? entryField : undefined}
            />
          </>
        )}

        {(!isThreshold || editingCode) && (
          <>
            <label className='create-room-label' htmlFor='join-room-code'>
              {t('Room code or link')}
            </label>
            <input
              id='join-room-code'
              className='field code-field'
              value={joinCode}
              onChange={event => {
                setEditingCode(true);
                setError(undefined);
                onSetJoinCode(event.target.value);
              }}
              placeholder='ABC234'
              aria-invalid={!!error}
              aria-describedby={error ? 'join-room-code-error' : undefined}
              spellCheck={false}
              autoComplete='off'
              ref={hasPrefilledCode ? undefined : entryField}
            />
            {error && (
              <p id='join-room-code-error' role='alert'>
                {error === 'multiple'
                  ? t('This link points to more than one room. Ask for a new invitation.')
                  : invitationError && !joinCode
                    ? t('This room link is invalid. Ask for a new invitation.')
                    : t(invalidRoomInvitation)}
              </p>
            )}
          </>
        )}

        <div className='create-room-actions'>
          {isServiceUnavailable ? (
            <button className='primary-action wide' type='button' onClick={onRetry}>
              <Radio size={16} /> {t('Try again')}
            </button>
          ) : (
            <button
              className='primary-action wide'
              type='submit'
              disabled={isJoining || isResolving || isRoomUnavailable || isFull || !joinCode.trim() || !hasChosenName}
            >
              {isJoining || isResolving ? <Disc3 size={16} className='spin' /> : <ArrowRight size={16} />}
              {isJoining
                ? t('Joining...')
                : isResolving
                  ? t('Finding room...')
                  : isRoomUnavailable
                    ? t('Room unavailable')
                    : isFull
                      ? t('Room full')
                      : isThreshold
                        ? t('Join and listen')
                        : t('Join room')}
            </button>
          )}
          <button className='secondary-action' type='button' onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
