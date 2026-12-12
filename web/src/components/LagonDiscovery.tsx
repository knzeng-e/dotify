import { Headphones, Radio } from 'lucide-react';
import { roomHostDisplayName, roomPresenceCount } from '../features/rooms/roomState';
import type { OpenRoom } from '../shared/types';
import { CoverImage } from './CoverImage';
import { AvatarStack, roomPresenceNames } from './Presence';

interface DiscoveryProps {
  rooms: OpenRoom[];
  currentRoomId?: string;
  onJoinRoom: (id: string) => void;
  onStartRoom: () => void;
}

// The public list is already scoped by the session. A private room can be
// resumed by its participant without exposing its metadata to discovery.
export function LagonDiscovery({ rooms, currentRoomId, onJoinRoom, onStartRoom }: DiscoveryProps) {
  const featured = currentRoomId ? undefined : rooms.find(room => !room.isFull && room.hostConnected !== false);
  const target = currentRoomId || featured?.roomId;
  const host = featured && roomHostDisplayName(featured.hostName);
  return (
    <header className='now-intro lagon-hero'>
      <div className='lagon-lead'>
        <span className='lagon-kicker'>
          <i />
          <i />
          <i />
          {currentRoomId ? 'Your room' : featured ? 'Live room' : 'Discover'}
        </span>
        <h1 id='now-title'>
          {featured?.title?.trim() || (
            <>
              Listen <em>together.</em>
            </>
          )}
        </h1>
        <p className='now-intro-copy'>
          {currentRoomId
            ? 'Keep listening while you explore.'
            : featured
              ? host
                ? 'Hosted by ' + host
                : 'Join the conversation and hear what’s playing.'
              : 'Open a room, share the link, and your people hear what you hear. Joining never needs an account.'}
        </p>
        <div className='lagon-invite'>
          <button type='button' className='primary-action' onClick={() => (target ? onJoinRoom(target) : onStartRoom())}>
            {target ? <Headphones size={19} /> : <Radio size={19} />}
            {currentRoomId ? 'Resume room view' : featured ? 'Join the room' : 'Open a room'}
          </button>
          {featured && (
            <button type='button' className='secondary-action' onClick={onStartRoom}>
              Open a room
            </button>
          )}
          {featured && (
            <span className='lagon-presence'>
              <AvatarStack names={roomPresenceNames(featured.hostName, featured.listenerCount, featured.roomId)} max={3} size={26} />
              {roomPresenceCount(featured.listenerCount, true)} here
            </span>
          )}
        </div>
      </div>
      {featured?.track && (
        <div className='lagon-now'>
          <CoverImage src={featured.track.imageRef} alt='' fallbackLabel={featured.track.title} />
          <div>
            <strong>{featured.track.title}</strong>
            <span>{featured.track.artist}</span>
          </div>
        </div>
      )}
    </header>
  );
}
