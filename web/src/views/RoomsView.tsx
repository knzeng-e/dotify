import { invalidRoomInvitation, roomInvitationCode } from '../features/rooms/roomInvitation';
import { ArrowRight, Link, Radio, X } from 'lucide-react';
import { useState } from 'react';
import { Dialog } from '../components/Dialog';
import { roomExperienceFlags } from '../features/rooms/roomExperienceFlags';
import { RoomRadar } from '../components/RoomRadar';
import type { useRoomDiscovery } from '../features/rooms/useRoomDiscovery';
import type { SessionAction } from '../shared/types';

type RoomsViewProps = {
  discovery: ReturnType<typeof useRoomDiscovery>;
  joinCode: string;
  sessionAction: SessionAction;
  onSetJoinCode: (code: string) => void;
  inRoom?: boolean;
  onJoinRoom: (roomId: string) => void;
  onJoinSession: (code: string) => void;
  onStartRoom: () => void;
  ownRoomId?: string;
  onOpenOwnRoom?: () => void;
};

export function RoomsView({
  discovery,
  joinCode,
  sessionAction,
  onSetJoinCode,
  inRoom,
  onJoinRoom,
  onJoinSession,
  onStartRoom,
  ownRoomId,
  onOpenOwnRoom
}: RoomsViewProps) {
  const [joinLinkOpen, setJoinLinkOpen] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const isJoining = sessionAction === 'joining';
  return (
    <section className='rooms-landing rooms-landing-focused' aria-labelledby='rooms-title'>
      <div className='rooms-welcome'>
        <header className='rooms-intro'>
          <div>
            <h1 id='rooms-title'>Listening rooms.</h1>
            <p className='rooms-intro-copy'>Somewhere close. Somewhere across the world. Listen together.</p>
          </div>
        </header>
        <section className='room-arrival room-arrival-compact' aria-label='Join or host a room'>
          <button
            className='secondary-action'
            type='button'
            onClick={() => {
              setInvalid(false);
              setJoinLinkOpen(true);
            }}
            disabled={sessionAction !== 'idle'}
          >
            <Link size={18} aria-hidden='true' /> Join by link
          </button>
          <button className='secondary-action' type='button' onClick={onStartRoom} disabled={sessionAction !== 'idle'}>
            <Radio size={18} aria-hidden='true' /> {inRoom ? 'My room' : 'Open a room'}
          </button>
        </section>
      </div>
      {joinLinkOpen && (
        <Dialog className='discovery-sheet' labelledBy='join-link-title' historyDismiss onClose={() => setJoinLinkOpen(false)}>
          <header className='discovery-sheet-heading'>
            <h2 id='join-link-title'>An invitation for you.</h2>
            <button className='icon-button' type='button' aria-label='Close room link' onClick={() => setJoinLinkOpen(false)}>
              <X size={21} />
            </button>
          </header>
          <form
            className='session-form'
            onSubmit={event => {
              event.preventDefault();
              if (sessionAction !== 'idle') return;
              const code = roomInvitationCode(joinCode, inRoom);
              if (!code) {
                setInvalid(true);
                return;
              }
              setJoinLinkOpen(false);
              onJoinSession(code);
            }}
          >
            <label htmlFor='room-code-input'>Room code or link</label>
            <input
              id='room-code-input'
              name='room-code'
              className='field code-field'
              value={joinCode}
              onChange={event => {
                setInvalid(false);
                onSetJoinCode(event.target.value);
              }}
              placeholder='ABC234 or a room link'
              aria-invalid={invalid}
              aria-describedby={invalid ? 'room-code-error' : undefined}
              autoComplete='off'
              spellCheck={false}
            />
            {invalid && (
              <p id='room-code-error' role='alert'>
                {invalidRoomInvitation}
              </p>
            )}
            <button className='primary-action discovery-done' type='submit' disabled={sessionAction !== 'idle'}>
              <ArrowRight size={17} aria-hidden='true' /> {isJoining ? 'Joining…' : 'Join'}
            </button>
          </form>
        </Dialog>
      )}
      {roomExperienceFlags.nearby && (
        <RoomRadar discovery={discovery} onJoin={onJoinRoom} joining={isJoining} ownRoomId={ownRoomId} onOpenOwnRoom={onOpenOwnRoom} />
      )}
    </section>
  );
}
