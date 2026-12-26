import { localizedPresence, useDiscoveryCopy } from '../i18n/discovery';
import { useRef } from 'react';
import { AudioLines, Headphones, Radio, ChevronLeft, ChevronRight, Link, Pause, Play } from 'lucide-react';
import { ROOM_SLIDE_MS, useRoomSlides } from '../features/rooms/useRoomSlides';
import { listeningSlides, type CurrentRoom, type LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { CoverImage } from './CoverImage';
import { ListeningCanvas } from './ListeningCanvas';
import { DiscoveryAvatars } from './Presence';

import { ArtistPresenceBadge } from './ArtistPresenceBadge';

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

export function LagonDiscovery({ rooms, current, onBrowseRooms, onJoinByLink, onJoinRoom, onStartRoom, joining }: DiscoveryProps) {
  const t = useDiscoveryCopy();
  const section = useRef<HTMLElement>(null);
  const invitationTitle = useRef<HTMLHeadingElement>(null);
  const slides = useRoomSlides(listeningSlides(rooms, current), section, joining);
  const { featured } = slides;
  const canvas = !featured;
  const here = current && featured?.roomId === current.id ? current : undefined;
  const byline = !featured
    ? ''
    : featured.invitation ||
      (here?.hosting
        ? featured.name === featured.title
          ? featured.artist
          : ''
        : featured.host
          ? t('Hosted by {host}', { host: featured.host })
          : t('Listening together'));
  return (
    <section
      ref={section}
      className='now-intro lagon-hero'
      data-featured={!!featured}
      data-canvas={canvas}
      data-current={!!here}
      data-slides={slides.multiple}
      aria-label={onBrowseRooms ? t('Live rooms') : undefined}
    >
      <div className='lagon-choice' {...slides.handlers}>
        {featured && (
          <div className='lagon-glow' aria-hidden='true' key={featured.roomId}>
            <CoverImage src={featured.imageRef} alt='' fallbackLabel={featured.title} sizes='96px' />
          </div>
        )}
        {slides.multiple && (
          <>
            <div className='room-sequence' aria-hidden='true' data-reduced={slides.reduced}>
              {slides.ids.map((id, i) => (
                <span key={id} data-state={i === slides.index ? 'current' : i < slides.index ? 'past' : 'next'}>
                  {i === slides.index && !slides.reduced && (
                    <i
                      style={{ animationDuration: ROOM_SLIDE_MS + 'ms', animationPlayState: slides.rotating ? 'running' : 'paused' }}
                      onAnimationEnd={() => slides.advance(id)}
                    />
                  )}
                </span>
              ))}
            </div>
            <div className='room-slides' role='group' aria-label={t('Live room slideshow')} onKeyDown={slides.onArrow}>
              <button type='button' aria-label={t('Previous room')} onClick={() => slides.move(-1)}>
                <ChevronLeft size={18} />
              </button>
              <span>
                {slides.index + 1} / {slides.count}
              </span>
              <button type='button' aria-label={t('Next room')} onClick={() => slides.move(1)}>
                <ChevronRight size={18} />
              </button>
              {!slides.reduced && (
                <button type='button' data-rotation aria-label={t(slides.paused ? 'Resume slideshow' : 'Pause slideshow')} onClick={slides.toggleRotation}>
                  {slides.paused ? <Play size={15} /> : <Pause size={15} />}
                </button>
              )}
            </div>
          </>
        )}
        <div className='lagon-lead'>
          <span className='lagon-kicker'>
            {featured ? (
              <>
                {here?.people !== null && <span className='live-mark'>{t('Live')}</span>}
                {here ? (
                  <span className='here-mark'>
                    {here.hosting ? <Radio size={17} aria-hidden='true' /> : <Headphones size={17} aria-hidden='true' />}
                    {t(here.hosting ? 'You’re hosting' : 'Listening here')}
                  </span>
                ) : (
                  <span>{t.known(featured.scopeLabel || 'Listening room')}</span>
                )}
              </>
            ) : (
              <>
                <AudioLines size={22} aria-hidden='true' /> {t('Discover')}
              </>
            )}
          </span>
          <h1 ref={invitationTitle} tabIndex={-1} aria-live={slides.multiple && (slides.paused || slides.reduced) ? 'polite' : 'off'} id='now-title'>
            {featured ? (
              <RoomTitle name={here && !here.track && !here.listing?.roomName ? t('Listening together') : featured.name} />
            ) : (
              <>
                {t('Listen')} <em>{t('together.')}</em>
              </>
            )}
          </h1>
          {(!featured || byline) && <p className='now-intro-copy'>{featured ? byline : t('Share a link so anyone can listen with you. No account needed.')}</p>}
          <div className='lagon-invite'>
            {/* Keep an in-progress press from activating a different Room when discovery updates. */}
            <button
              key={featured?.roomId ?? 'create-room'}
              type='button'
              className='primary-action'
              aria-describedby={featured ? 'now-title' : undefined}
              disabled={joining}
              onClick={() => (featured ? onJoinRoom(featured.roomId) : onStartRoom())}
            >
              {featured ? <Headphones size={19} /> : <Radio size={19} />}
              {t(here ? 'Back to room' : featured ? (current ? 'Switch rooms' : 'Join the room') : 'Open a room')}
            </button>
            {canvas && (
              <button type='button' className='text-action join-by-link' onClick={onJoinByLink} disabled={joining}>
                <Link size={17} /> {t('Join by link')}
              </button>
            )}
            {featured && (
              <span className='lagon-presence'>
                <DiscoveryAvatars host={featured.host} count={featured.count} />
                <span>
                  {featured.invitation && featured.host && <strong>{featured.host} · </strong>}
                  {localizedPresence(t, featured.presenceLabel)}
                </span>
              </span>
            )}
            {featured?.artistPresent && <ArtistPresenceBadge />}
            {slides.multiple && onBrowseRooms && (
              <button type='button' className='text-action join-by-link' onClick={onBrowseRooms}>
                {t('All rooms')} <ChevronRight size={16} aria-hidden='true' />
              </button>
            )}
          </div>
        </div>
        {!slides.multiple && onBrowseRooms && (
          <button className='text-action lagon-all' type='button' onClick={onBrowseRooms}>
            {t('All rooms')} <ChevronRight size={16} />
          </button>
        )}
        {featured && (
          <div className='lagon-now' title={!here ? t('Listen in the room') : undefined}>
            <CoverImage src={featured.imageRef} alt='' fallbackLabel={featured.title} sizes='48px' />
            <div>
              <strong>{here && !here.track ? t('Listening together') : featured.title}</strong>
              <span>{featured.artist}</span>
            </div>
            <AudioLines size={22} aria-hidden='true' />
          </div>
        )}
      </div>
      <ListeningCanvas visible={canvas} invitationTitle={invitationTitle} />
    </section>
  );
}
