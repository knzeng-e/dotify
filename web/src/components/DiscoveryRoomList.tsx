import { useRadarCopy } from '../i18n/radar';
import { localizedPresence, useDiscoveryCopy } from '../i18n/discovery';
import { useState } from 'react';
import { EyeOff, Flag, MoreHorizontal } from 'lucide-react';
import { RoomScopeIcon } from './RoomScopeIcon';
import { ArtistPresenceBadge } from './ArtistPresenceBadge';
import { CoverImage } from './CoverImage';
import { discoveryPresenceLabel } from '../features/rooms/roomDiscoveryPresentation';
import type { NearbySession } from '../features/rooms/nearbySession';
import type { NearbyResult } from '../features/rooms/nearbyTypes';

type Props = {
  session: NearbySession | ((room: NearbyResult) => NearbySession);
  results: (NearbyResult & { scope?: 'nearby' | 'worldwide' })[];
  label: string;
  joining?: boolean;
  ownRoomId?: string;
  currentRoomId?: string;
  onOpenOwnRoom?: () => void;
  onJoin: (room: NearbyResult) => void;
  onHide?: (room: NearbyResult) => void;
  onInspect?: (room: NearbyResult) => void;
};

/** Discovered rooms with Join, plus Hide and Report for every public listing. */
export function DiscoveryRoomList({ session, results, label, joining, onJoin, onInspect, onHide, ownRoomId, currentRoomId = ownRoomId, onOpenOwnRoom }: Props) {
  const t = useRadarCopy();
  const discoveryCopy = useDiscoveryCopy();
  const [reportId, setReportId] = useState<string | null>(null);
  return (
    <ul className='nearby-results' aria-label={label}>
      {results.map(room => (
        <li key={room.discoveryId} className='nearby-room' data-own={room.roomId === ownRoomId} data-current={room.roomId === currentRoomId}>
          <span className='nearby-room-mark' aria-hidden='true'>
            <CoverImage src={room.imageRef ?? undefined} alt='' fallbackLabel={room.title} sizes='56px' />
          </span>
          <div className='nearby-room-copy'>
            <small>
              <RoomScopeIcon worldwide={room.scope === 'worldwide' || room.distanceBand === null} />
              {room.roomId === ownRoomId
                ? discoveryCopy('You’re hosting')
                : t(room.roomId === currentRoomId ? 'Listening with {host}' : '{host} hosts', { host: room.hostName })}{' '}
              · {localizedPresence(discoveryCopy, discoveryPresenceLabel(room))}
            </small>
            <h3>
              {onInspect ? (
                <button className='discovery-inspect' type='button' onClick={() => onInspect(room)}>
                  {room.roomName || room.title}
                </button>
              ) : (
                room.roomName || room.title
              )}
            </h3>
            <p>{room.roomName ? `${room.title} · ${room.artist}` : room.artist}</p>
            <div className='discovery-room-presence'>
              {room.artistPresent && <ArtistPresenceBadge />}
              {room.connection === 'reconnecting' && <span className='room-reconnecting'>{discoveryCopy('Reconnecting')}</span>}
              <span className='discovery-distance'>
                {room.scope === 'worldwide' || room.distanceBand === null
                  ? discoveryCopy('Worldwide')
                  : room.distanceBand
                    ? `≈ ${room.distanceBand.replace(/\u2013/g, '-')}`
                    : discoveryCopy('Nearby')}
              </span>
            </div>
          </div>
          <button
            type='button'
            className='primary-action'
            disabled={joining || (room.roomId !== currentRoomId && (room.connection === 'reconnecting' || room.isFull))}
            onClick={() => (room.roomId === currentRoomId && onOpenOwnRoom ? onOpenOwnRoom() : onJoin(room))}
          >
            {room.roomId === currentRoomId ? t('Open') : discoveryCopy(room.connection === 'reconnecting' ? 'Reconnecting' : room.isFull ? 'Full' : 'Join')}
          </button>
          {room.roomId !== ownRoomId && (
            <details className='nearby-room-actions'>
              <summary aria-label={t('Options for {title}', { title: room.title })} title={t('Room options')}>
                <MoreHorizontal size={19} aria-hidden='true' />
              </summary>
              <div className='nearby-room-menu'>
                <button
                  type='button'
                  className='text-action'
                  onClick={() =>
                    onHide ? onHide(room) : (typeof session === 'function' ? session(room) : session).hide(room.roomId, room.roomName || room.title)
                  }
                >
                  <EyeOff size={15} aria-hidden='true' />
                  {t('Hide')}
                </button>
                <button
                  type='button'
                  className='text-action'
                  aria-expanded={reportId === room.discoveryId}
                  onClick={() => setReportId(reportId === room.discoveryId ? null : room.discoveryId)}
                >
                  <Flag size={15} aria-hidden='true' />
                  {t('Report')}
                </button>
              </div>
            </details>
          )}
          {reportId === room.discoveryId && (
            <div className='nearby-report'>
              <p>
                {t('This hides the room for you and adds an anonymous safety count. No moderator is notified. You can show the room again in Hidden rooms.')}
              </p>
              {(['unwanted', 'misleading', 'offensive'] as const).map(reason => (
                <button
                  className='secondary-action'
                  type='button'
                  key={reason}
                  onClick={() => {
                    setReportId(null);
                    onHide?.(room);
                    void (typeof session === 'function' ? session(room) : session).report(room, reason);
                  }}
                >
                  {t(reason)}
                </button>
              ))}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
