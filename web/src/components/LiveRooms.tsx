import { AudioLines, ChevronRight, Headphones } from 'lucide-react';
import { lagonEnabled } from '../app/lagon';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { Avatar } from './Presence';
import { CoverImage } from './CoverImage';

type LiveRoomsProps = {
  rooms: LiveRoom[];
  joining: boolean;
  onBrowseRooms: () => void;
  onJoinRoom: (id: string) => void;
};

export function LiveRooms({ rooms, joining, onBrowseRooms, onJoinRoom }: LiveRoomsProps) {
  return (
    <section className='live-section' aria-labelledby='live-section-title'>
      <div className='section-heading presence-section-heading'>
        <h2 id='live-section-title'>{rooms.length ? 'Live rooms' : 'Rooms'}</h2>
        {!!rooms.length && (
          <button type='button' className='text-action' onClick={onBrowseRooms}>
            All rooms <ChevronRight size={16} aria-hidden='true' />
          </button>
        )}
      </div>
      {rooms.length ? (
        <div className='home-room-strip'>
          {rooms.slice(0, 4).map(room => (
            <button
              className='home-room-card'
              type='button'
              key={room.roomId}
              disabled={joining || !!room.unavailable}
              onClick={() => onJoinRoom(room.roomId)}
              aria-label={`${room.unavailable || 'Join'} · ${room.name} · ${room.host} · ${room.presenceLabel}`}
            >
              <span className='home-room-art' aria-hidden='true'>
                <CoverImage src={room.imageRef} alt='' fallbackLabel={room.title} sizes='(max-width: 768px) 70vw, 320px' />
              </span>
              {lagonEnabled && !room.unavailable && !joining && (
                <span className='home-room-enter' aria-hidden='true'>
                  <Headphones size={20} />
                </span>
              )}
              <span className='home-room-copy'>
                <strong>{room.name}</strong>
                <span className='home-room-host'>
                  <Avatar name={room.host} size={22} />
                  <span>
                    {room.scopeLabel && room.scopeLabel + ' · '}
                    {room.host} · {room.artist}
                  </span>
                </span>
              </span>
              <span className='home-room-join'>
                <AudioLines size={17} aria-hidden='true' />
                {room.unavailable ?? room.count ?? room.presenceLabel}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className='live-empty'>
          <span className='live-empty-mark' aria-hidden='true' />
          <div>
            <strong>Find people to listen with</strong>
            <span>Explore open rooms or join someone with an invite link.</span>
          </div>
          <button className='secondary-action live-empty-action' type='button' onClick={onBrowseRooms}>
            Explore rooms <ChevronRight size={16} aria-hidden='true' />
          </button>
        </div>
      )}
    </section>
  );
}
