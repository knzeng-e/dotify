import { AudioLines, Headphones, Radio } from 'lucide-react';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { CoverImage } from './CoverImage';
import { ListeningCanvas } from './ListeningCanvas';
import { DiscoveryAvatars } from './Presence';

interface DiscoveryProps {
  featured?: LiveRoom;
  currentRoomId?: string;
  onJoinRoom: (id: string) => void;
  onStartRoom: () => void;
  joining: boolean;
}

function RoomTitle({ name }: { name: string }) {
  const split = name.lastIndexOf(' ');
  return split < 1 ? (
    name
  ) : (
    <>
      {name.slice(0, split)} <em>{name.slice(split + 1)}</em>
    </>
  );
}

export function LagonDiscovery({ featured, currentRoomId, onJoinRoom, onStartRoom, joining }: DiscoveryProps) {
  const target = currentRoomId || featured?.roomId;
  return (
    <header className='now-intro lagon-hero' data-featured={!!featured} data-canvas={!target}>
      <div className='lagon-lead'>
        <span className='lagon-kicker'>
          <AudioLines size={22} aria-hidden='true' />
          {currentRoomId ? 'Your room' : featured ? 'Live room' : 'Discover'}
        </span>
        <h1 id='now-title'>
          {featured ? (
            <RoomTitle name={featured.name} />
          ) : (
            <>
              Listen <em>together.</em>
            </>
          )}
        </h1>
        <p className='now-intro-copy'>
          {currentRoomId
            ? 'Keep listening while you explore.'
            : featured
              ? featured.invitation || `Hosted by ${featured.host}`
              : 'Open a room and share the link. Your guests can listen from anywhere, no account needed.'}
        </p>
        <div className='lagon-invite'>
          {/* Keep an in-progress press from activating a different Room when discovery updates. */}
          <button
            key={target ?? 'create-room'}
            type='button'
            className='primary-action'
            disabled={joining}
            onClick={() => (target ? onJoinRoom(target) : onStartRoom())}
          >
            {target ? <Headphones size={19} /> : <Radio size={19} />}
            {currentRoomId ? 'Resume room view' : featured ? 'Join the room' : 'Open a room'}
          </button>
          {featured && (
            <span className='lagon-presence'>
              <DiscoveryAvatars host={featured.host} count={featured.count} />
              <span>
                {featured.invitation && <strong>{featured.host} · </strong>}
                {featured.presenceLabel}
              </span>
            </span>
          )}
        </div>
      </div>
      <ListeningCanvas visible={!target} />
      {featured && (
        <div className='lagon-now'>
          <CoverImage src={featured.imageRef} alt='' fallbackLabel={featured.title} sizes='48px' />
          <div>
            <strong>{featured.title}</strong>
            <span>{featured.artist}</span>
          </div>
          <AudioLines size={22} aria-hidden='true' />
        </div>
      )}
    </header>
  );
}
