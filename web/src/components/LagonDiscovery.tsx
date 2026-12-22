import { AudioLines, Headphones, Radio, ChevronLeft, ChevronRight, Link, Pause, Play } from 'lucide-react';
import { useRoomSlides } from '../features/rooms/useRoomSlides';
import type { TrackInfo } from '../shared/types';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { CoverImage } from './CoverImage';
import { ListeningCanvas } from './ListeningCanvas';
import { DiscoveryAvatars } from './Presence';

export interface CurrentRoom {
  id: string;
  track: Pick<TrackInfo, 'title' | 'artist'> | null;
  host: string | null;
  hosting: boolean;
  people: number | null;
}

interface DiscoveryProps {
  rooms: LiveRoom[];
  current?: CurrentRoom;
  onBrowseRooms?: () => void;
  onJoinByLink: () => void;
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

function CurrentListening({ room, onResume }: { room: CurrentRoom; onResume: () => void }) {
  const context = room.people === null ? 'Reconnecting' : room.hosting ? 'Hosting' : room.host ? `With ${room.host}` : 'Listening together';
  return (
    <div className='lagon-current'>
      <span className='lagon-kicker'>
        <AudioLines size={22} aria-hidden='true' /> {context}
        {room.people !== null && ` · ${room.people} here`}
      </span>
      <h1 id='now-title'>{room.track?.title || 'Your room'}</h1>
      {room.track?.artist && <p className='now-intro-copy'>{room.track.artist}</p>}
      <div className='lagon-invite'>
        <button type='button' className='primary-action' onClick={onResume}>
          <Headphones size={19} /> Resume room view
        </button>
      </div>
    </div>
  );
}

export function LagonDiscovery({ rooms, current, onBrowseRooms, onJoinByLink, onJoinRoom, onStartRoom, joining }: DiscoveryProps) {
  const slides = useRoomSlides(rooms);
  const { featured } = slides;
  const canvas = !featured && !current;
  const Heading = current ? 'h2' : 'h1';
  return (
    <section
      className='now-intro lagon-hero'
      data-featured={!!featured}
      data-canvas={canvas}
      data-listening={!!current}
      data-slides={slides.multiple}
      aria-label={onBrowseRooms ? 'Live rooms' : undefined}
    >
      {current && <CurrentListening key={current.id} room={current} onResume={() => onJoinRoom(current.id)} />}
      {(featured || canvas) && (
        <div className='lagon-choice' {...slides.handlers}>
          {featured && (
            <div className='lagon-glow' aria-hidden='true' key={featured.roomId}>
              <CoverImage src={featured.imageRef} alt='' fallbackLabel={featured.title} sizes='96px' />
            </div>
          )}
          {slides.multiple && (
            <div className='room-slides' role='group' aria-label='Live room slideshow'>
              <button type='button' aria-label='Previous room' onClick={() => slides.move(-1)}>
                <ChevronLeft size={18} />
              </button>
              <span>
                {slides.index + 1} / {slides.count}
              </span>
              <button type='button' aria-label='Next room' onClick={() => slides.move(1)}>
                <ChevronRight size={18} />
              </button>
              {!slides.reduced && (
                <button
                  type='button'
                  data-rotation
                  aria-label={slides.paused ? 'Resume slideshow' : 'Pause slideshow'}
                  onClick={() => slides.pause(!slides.paused)}
                >
                  {slides.paused ? <Play size={15} /> : <Pause size={15} />}
                </button>
              )}
            </div>
          )}
          <div className='lagon-lead'>
            <span className='lagon-kicker'>
              <AudioLines size={22} aria-hidden='true' />
              {featured ? (current ? 'Another room' : 'Live room') : 'Discover'}
              {featured?.scopeLabel && <span>· {featured.scopeLabel}</span>}
            </span>
            <Heading id={current ? 'invitation-title' : 'now-title'}>
              {featured ? (
                <RoomTitle name={featured.name} />
              ) : (
                <>
                  Listen <em>together.</em>
                </>
              )}
            </Heading>
            <p className='now-intro-copy'>
              {featured ? featured.invitation || `Hosted by ${featured.host}` : 'Share a link so anyone can listen with you. No account needed.'}
            </p>
            <div className='lagon-invite'>
              {/* Keep an in-progress press from activating a different Room when discovery updates. */}
              <button
                key={featured?.roomId ?? 'create-room'}
                type='button'
                className={current ? 'secondary-action' : 'primary-action'}
                aria-describedby={featured ? (current ? 'invitation-title' : 'now-title') : undefined}
                disabled={joining}
                onClick={() => (featured ? onJoinRoom(featured.roomId) : onStartRoom())}
              >
                {featured ? <Headphones size={19} /> : <Radio size={19} />}
                {featured ? (current ? 'Switch rooms' : 'Join the room') : 'Open a room'}
              </button>
              {canvas && (
                <button type='button' className='text-action join-by-link' onClick={onJoinByLink} disabled={joining}>
                  <Link size={17} /> Join by link
                </button>
              )}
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
          {onBrowseRooms && (
            <button className='text-action lagon-all' type='button' onClick={onBrowseRooms}>
              All rooms <ChevronRight size={16} />
            </button>
          )}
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
        </div>
      )}
      <ListeningCanvas visible={canvas} />
    </section>
  );
}
