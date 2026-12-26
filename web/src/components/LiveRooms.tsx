import { localizedPresence, useDiscoveryCopy } from '../i18n/discovery';
import { AudioLines, ChevronRight, Headphones } from 'lucide-react';
import { lagonEnabled } from '../app/lagon';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { Avatar } from './Presence';
import { CoverImage } from './CoverImage';

type LiveRoomsProps = {
  rooms: LiveRoom[];
  statusesOnly: boolean;
  joining: boolean;
  onBrowseRooms: () => void;
  onJoinRoom: (id: string) => void;
};

export function LiveRooms({ rooms, joining, onBrowseRooms, onJoinRoom, statusesOnly }: LiveRoomsProps) {
  const t = useDiscoveryCopy();
  if (!rooms.length) return null;
  return (
    <section className='live-section' aria-labelledby='live-section-title'>
      <div className='section-heading presence-section-heading'>
        <h2 id='live-section-title'>{t(statusesOnly ? 'Room status' : 'Live rooms')}</h2>
        {!statusesOnly && (
          <button type='button' className='text-action' onClick={onBrowseRooms}>
            {t('All rooms')} <ChevronRight size={16} aria-hidden='true' />
          </button>
        )}
      </div>
      <div className='home-room-strip'>
        {rooms.slice(0, 4).map(room => (
          <button
            className='home-room-card'
            type='button'
            key={room.roomId}
            disabled={joining || !!room.unavailable}
            onClick={() => onJoinRoom(room.roomId)}
            aria-label={`${t.known(room.unavailable || 'Join')} · ${room.name} · ${room.host} · ${localizedPresence(t, room.presenceLabel)}`}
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
                  {room.scopeLabel && t.known(room.scopeLabel) + ' · '}
                  {room.host}
                  {room.artist && room.artist.trim() !== room.host.trim() && ` · ${room.artist}`}
                </span>
              </span>
            </span>
            <span className='home-room-join'>
              <AudioLines size={17} aria-hidden='true' />
              {room.unavailable ? t.known(room.unavailable) : (room.count ?? localizedPresence(t, room.presenceLabel))}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
