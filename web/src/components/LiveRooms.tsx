import { AudioLines, ChevronRight, Headphones } from 'lucide-react';
import { lagonEnabled } from '../app/lagon';
import { roomExperienceFlags } from '../features/rooms/roomExperienceFlags';
import type { NearbyState } from '../features/rooms/nearbySession';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { Avatar } from './Presence';
import { CoverImage } from './CoverImage';

type LiveRoomsProps = {
  rooms: LiveRoom[];
  statusesOnly: boolean;
  worldwide: NearbyState['phase'];
  locationDenied: boolean;
  joining: boolean;
  onBrowseRooms: () => void;
  onJoinRoom: (id: string) => void;
};

function emptyStatus(phase: NearbyState['phase'], locationDenied: boolean) {
  if (!lagonEnabled) return 'Find people to listen with';
  if (!roomExperienceFlags.nearby) return 'Listen with an invitation';
  if (phase === 'disconnected') return 'Reconnecting to rooms…';
  if (phase === 'stale') return 'Worldwide rooms are unavailable right now';
  if (phase === 'checking' || phase === 'off') return 'Checking worldwide rooms…';
  if (locationDenied) return 'Nearby is off. Worldwide rooms and links are still available.';
  return 'No open rooms right now';
}

export function LiveRooms({ rooms, joining, onBrowseRooms, onJoinRoom, statusesOnly, worldwide, locationDenied }: LiveRoomsProps) {
  return (
    <section className='live-section' aria-labelledby='live-section-title'>
      <div className='section-heading presence-section-heading'>
        <h2 id='live-section-title'>{statusesOnly ? 'Room status' : rooms.length ? 'Live rooms' : 'Rooms'}</h2>
        {!!rooms.length && !statusesOnly && (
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
                    {room.host}
                    {room.artist && room.artist.trim() !== room.host.trim() && ` · ${room.artist}`}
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
          <div role='status'>
            <strong>{emptyStatus(worldwide, locationDenied)}</strong>
            <span>
              {!roomExperienceFlags.nearby
                ? 'Open a room or join someone with a link.'
                : lagonEnabled
                  ? 'Open Rooms to explore your area.'
                  : 'Explore open rooms or join someone with an invite link.'}
            </span>
          </div>
          <button className='secondary-action live-empty-action' type='button' onClick={onBrowseRooms}>
            Explore rooms <ChevronRight size={16} aria-hidden='true' />
          </button>
        </div>
      )}
    </section>
  );
}
