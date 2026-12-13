import { AudioLines, Headphones, Radio, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import { useRoomSlides } from '../features/rooms/useRoomSlides';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { CoverImage } from './CoverImage';
import { ListeningCanvas } from './ListeningCanvas';
import { DiscoveryAvatars } from './Presence';

interface DiscoveryProps {
  rooms: LiveRoom[];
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

export function LagonDiscovery({ rooms, currentRoomId, onJoinRoom, onStartRoom, joining }: DiscoveryProps) {
  const slides = useRoomSlides(rooms);
  const { featured } = slides;
  const target = featured?.roomId || currentRoomId;
  return (
    <header className='now-intro lagon-hero' data-featured={!!featured} data-canvas={!target} data-slides={slides.multiple} {...slides.handlers}>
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
          {featured ? 'Live room' : currentRoomId ? 'Your room' : 'Discover'}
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
          {featured
            ? featured.invitation || `Hosted by ${featured.host}`
            : currentRoomId
              ? 'Keep listening while you explore.'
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
            {featured ? (currentRoomId ? 'Switch rooms' : 'Join the room') : currentRoomId ? 'Resume room view' : 'Open a room'}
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
        {currentRoomId && featured && (
          <button className='text-action resume-current' type='button' onClick={() => onJoinRoom(currentRoomId)}>
            <Radio size={16} /> Resume room view
          </button>
        )}
      </div>
      <ListeningCanvas visible={!target} />
      {featured && (
        <div className='lagon-now'>
          <CoverImage src={featured.imageRef} alt='' fallbackLabel={featured.title} sizes='48px' />
          <div>
            {currentRoomId && <small>In {featured.host}’s room</small>}
            <strong>{featured.title}</strong>
            <span>{featured.artist}</span>
          </div>
          <AudioLines size={22} aria-hidden='true' />
        </div>
      )}
    </header>
  );
}
