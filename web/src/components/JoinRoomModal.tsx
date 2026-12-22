import { ArrowRight, Disc3, Headphones, Radio, Users, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Dialog } from './Dialog';
import { CoverImage } from './CoverImage';
import { AvatarStack, roomPresenceNames } from './Presence';
import { isChosenDisplayName } from '../features/identity/walletIdentity';
import { invalidRoomInvitation, roomInvitationCode } from '../features/rooms/roomInvitation';
import type { RoomEntryState } from '../features/rooms/roomEntryState';
import { roomHostDisplayName, roomPresenceCount } from '../features/rooms/roomState';
import type { OpenRoom, SessionAction } from '../shared/types';

type JoinRoomModalProps = {
  displayName: string;
  joinCode: string;
  room?: OpenRoom;
  inRoom?: boolean;
  thresholdState?: RoomEntryState;
  sessionAction: SessionAction;
  onSetDisplayName: (name: string) => void;
  onSetJoinCode: (code: string) => void;
  onJoin: (code: string) => void;
  onRetry: () => void;
  onClose: () => void;
};

export function JoinRoomModal({
  displayName,
  joinCode,
  room,
  inRoom,
  thresholdState = 'idle',
  sessionAction,
  onSetDisplayName,
  onSetJoinCode,
  onJoin,
  onRetry,
  onClose
}: JoinRoomModalProps) {
  const entryField = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const isJoining = sessionAction === 'joining';
  const isResolving = thresholdState === 'resolving';
  const isServiceUnavailable = thresholdState === 'service-unavailable';
  const isRoomUnavailable = thresholdState === 'room-unavailable';
  const isFull = room?.isFull === true;
  const isThreshold = Boolean(room) || thresholdState === 'ready' || isResolving || isServiceUnavailable || isRoomUnavailable;
  const hasChosenName = isChosenDisplayName(displayName);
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
      setInvalid(true);
      return;
    }
    onJoin(code);
  }

  const eyebrow = isFull
    ? 'Room full'
    : room
      ? 'Live room'
      : isResolving
        ? 'Finding room'
        : isServiceUnavailable
          ? 'Connection interrupted'
          : isRoomUnavailable
            ? 'Room unavailable'
            : 'Join a room';
  const title = isFull
    ? `${hostDisplayName ?? 'This room'} is at capacity`
    : room
      ? hostDisplayName
        ? `${hostDisplayName} welcomes you`
        : 'A listening room welcomes you'
      : isResolving
        ? 'Finding this room'
        : isServiceUnavailable
          ? "We can't reach this room yet"
          : isRoomUnavailable
            ? 'This room is unavailable'
            : thresholdState === 'ready'
              ? 'Join this listening room'
              : 'Join a room';
  const description = room
    ? isFull
      ? `${peopleHere} ${peopleHere === 1 ? 'person is' : 'people are'} here, which is the current listener cap.`
      : 'Enter your name or nickname to join the chat and listen.'
    : isResolving
      ? 'Loading host, track, and presence.'
      : isServiceUnavailable
        ? 'The room may still be live. Reconnect before trying again.'
        : isRoomUnavailable
          ? 'This room may have ended or expired.'
          : thresholdState === 'ready'
            ? 'Enter your name or nickname to join and listen.'
            : 'Paste a room code or link.';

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
        <button className='modal-close' type='button' onClick={onClose} aria-label='Close'>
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
        <section className='room-threshold-preview' aria-label={hostDisplayName ? `Room hosted by ${hostDisplayName}` : 'Listening room preview'}>
          <div className='room-threshold-art' aria-hidden='true'>
            {roomTrack?.imageRef ? <CoverImage src={roomTrack.imageRef} alt='' fallbackLabel={roomTrack.title} /> : <Disc3 size={40} />}
          </div>
          <div className='room-threshold-copy'>
            <span className='room-threshold-live'>
              <i className='live-dot' data-online='true' aria-hidden='true' /> Live now
            </span>
            <strong>{roomTrack?.title ?? 'A shared listening moment'}</strong>
            <span>{roomTrack?.artist ?? 'Live on Dotify'}</span>
            <span className='room-threshold-presence'>
              <AvatarStack names={roomPresenceNames(room.hostName, room.listenerCount, room.roomId)} max={4} size={26} />
              <span>
                <Users size={14} aria-hidden='true' /> {isFull ? `${peopleHere} here · full` : `${peopleHere} here`}
              </span>
            </span>
          </div>
        </section>
      )}

      <form onSubmit={handleSubmit} aria-describedby='join-room-description' aria-busy={isResolving}>
        {!isServiceUnavailable && !isRoomUnavailable && (
          <>
            <label className='create-room-label' htmlFor='join-room-name'>
              Your name or nickname
            </label>
            <input
              id='join-room-name'
              className='field'
              value={hasChosenName ? displayName : ''}
              onChange={event => onSetDisplayName(event.target.value)}
              placeholder='e.g. Alex'
              maxLength={32}
              autoComplete='nickname'
              ref={hasPrefilledCode ? entryField : undefined}
            />
          </>
        )}

        {!isThreshold && (
          <>
            <label className='create-room-label' htmlFor='join-room-code'>
              Room code or link
            </label>
            <input
              id='join-room-code'
              className='field code-field'
              value={joinCode}
              onChange={event => {
                setInvalid(false);
                onSetJoinCode(event.target.value);
              }}
              placeholder='ABC234 or a room link'
              aria-invalid={invalid}
              aria-describedby={invalid ? 'join-room-code-error' : undefined}
              spellCheck={false}
              autoComplete='off'
              ref={hasPrefilledCode ? undefined : entryField}
            />
            {invalid && (
              <p id='join-room-code-error' role='alert'>
                {invalidRoomInvitation}
              </p>
            )}
          </>
        )}

        <div className='create-room-actions'>
          {isServiceUnavailable ? (
            <button className='primary-action wide' type='button' onClick={onRetry}>
              <Radio size={16} /> Try again
            </button>
          ) : (
            <button
              className='primary-action wide'
              type='submit'
              disabled={isJoining || isResolving || isRoomUnavailable || isFull || !joinCode.trim() || !hasChosenName}
            >
              {isJoining || isResolving ? <Disc3 size={16} className='spin' /> : <ArrowRight size={16} />}
              {isJoining
                ? 'Joining...'
                : isResolving
                  ? 'Finding room...'
                  : isRoomUnavailable
                    ? 'Room unavailable'
                    : isFull
                      ? 'Room full'
                      : isThreshold
                        ? 'Join and listen'
                        : 'Join room'}
            </button>
          )}
          <button className='secondary-action' type='button' onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Dialog>
  );
}
