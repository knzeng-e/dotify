import { useRadarCopy } from '../i18n/radar';
import { localizedPresence, useDiscoveryCopy } from '../i18n/discovery';
import { localizedNearbyStatus, useConversationCopy } from '../i18n/conversation';
import { useEffect, useId, useState, type CSSProperties } from 'react';
import { ArrowRight, Headphones, Radio, Eye, LayoutGrid, List, Music2, Pause, Play, Radar, RefreshCw, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { Dialog } from './Dialog';
import { ArtistPresenceBadge } from './ArtistPresenceBadge';
import { CoverImage } from './CoverImage';
import { DotifyMark } from './DotifyMark';
import { RoomScopeIcon } from './RoomScopeIcon';
import { ProductNearbyFallback } from './ProductNearbyFallback';
import { auraForTrack, hashHue } from '../shared/utils/aura';
import { discoveryPresenceCount, discoveryPresenceLabel } from '../features/rooms/roomDiscoveryPresentation';
import { NearbyRadius } from './NearbyVisibility';
import { DiscoveryRoomList } from './DiscoveryRoomList';
import type { DiscoveredRoom, useRoomDiscovery } from '../features/rooms/useRoomDiscovery';
import '../styles/room-radar.css';
import '../styles/room-radar-views.css';

type RoomFilter = 'all' | DiscoveredRoom['scope'];
const views = { radar: Radar, cards: LayoutGrid, list: List };

// Filtering is local to the view. Discovery owns consent, expiry and moderation.
export function roomsInScope(rooms: DiscoveredRoom[], scope: RoomFilter) {
  return scope === 'all' ? rooms : rooms.filter(room => room.scope === scope);
}

export function roomDistanceLabel(room: Pick<DiscoveredRoom, 'scope' | 'distanceBand'>, t = useDiscoveryCopy.forLanguage('en')) {
  return room.scope === 'worldwide' ? t('Worldwide') : room.distanceBand ? `≈ ${room.distanceBand.replace(/\u2013/g, '-')}` : t('Nearby');
}

const MAX_ORBIT_POINTS = 128;

const positions = [
  [25, 25],
  [75, 25],
  [25, 75],
  [75, 75],
  [50, 12],
  [88, 50],
  [50, 88],
  [12, 50]
];

export function RoomRadar({
  discovery,
  onJoin,
  joining,
  ownRoomId,
  currentRoomId = ownRoomId,
  onOpenOwnRoom
}: {
  discovery: ReturnType<typeof useRoomDiscovery>;
  onJoin: (id: string) => void;
  joining: boolean;
  ownRoomId?: string;
  currentRoomId?: string;
  onOpenOwnRoom?: () => void;
}) {
  const t = useRadarCopy();
  const discoveryCopy = useDiscoveryCopy();
  const conversation = useConversationCopy();
  const id = useId();
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [draftRadius, setDraftRadius] = useState(discovery.radius);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [dismissedDetailsId, setDismissedDetailsId] = useState<string | null>(null);
  const detailsId = hoveredId ?? focusedId;
  useEffect(() => {
    if (!detailsId || detailsId === dismissedDetailsId) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDismissedDetailsId(detailsId);
    };
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [detailsId, dismissedDetailsId]);
  const [view, setView] = useState<keyof typeof views>('radar');
  const ViewIcon = views[view];
  const [scope, setScope] = useState<RoomFilter>('all');
  const { nearby, worldwide, paused, radius } = discovery;
  const rooms = roomsInScope(discovery.rooms, scope);
  const [foreground, setForeground] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  useEffect(() => {
    const update = () => setForeground(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const [layout, setLayout] = useState({ ids: '', slots: new Map<string, number>() });
  const ids = `${currentRoomId ?? ''}:${rooms.map(room => room.roomId).join(',')}`;
  let slots = layout.slots;
  if (ids !== layout.ids) {
    slots = new Map([...slots].filter(([roomId]) => rooms.some(room => room.roomId === roomId)));
    for (const room of rooms)
      if (!slots.has(room.roomId) && slots.size < positions.length) {
        slots.set(
          room.roomId,
          positions.findIndex((_, index) => ![...slots.values()].includes(index))
        );
      }
    if (currentRoomId && rooms.some(room => room.roomId === currentRoomId) && !slots.has(currentRoomId)) {
      // Keep the current room visible even when the radar is full.
      const replaced = [...slots].find(([, slot]) => slot === positions.length - 1);
      if (replaced) slots.delete(replaced[0]);
      slots.set(currentRoomId, positions.length - 1);
    }
    setLayout({ ids, slots });
  }
  const selected = rooms.find(room => room.roomId === selectedId);
  if (!nearby.session) return null;
  const locating = nearby.state.phase === 'locating';
  const scanning = (scope !== 'worldwide' && (locating || nearby.state.phase === 'checking')) || (scope !== 'nearby' && worldwide.state.phase === 'checking');
  // A live discovery subscription remains active between replies.
  const livePhases = ['locating', 'checking', 'active', 'empty'];
  const discoveryLive = foreground && ((!paused && livePhases.includes(nearby.state.phase)) || livePhases.includes(worldwide.state.phase));
  const failed = discovery.locationDenied || ['denied', 'stale', 'disconnected'].includes(nearby.state.phase);
  const status = paused
    ? t('Nearby paused · worldwide rooms stay open')
    : discovery.rangePending
      ? t('Updating search range to {radius} km…', { radius })
      : locating
        ? localizedNearbyStatus(conversation, nearby.state.message)
        : nearby.state.phase === 'checking'
          ? t('Location found · scanning {radius} km around you…', { radius })
          : failed
            ? localizedNearbyStatus(conversation, nearby.state.message) || t('Location access was not granted. Worldwide rooms are still available.')
            : nearby.state.phase === 'active' || nearby.state.phase === 'empty'
              ? scope === 'worldwide'
                ? t('Showing worldwide rooms · Nearby search is still on')
                : t('Around you · about {radius} km · updating live', { radius })
              : t('Connecting to the radar…');
  const join = (room: DiscoveredRoom) => {
    setSelectedId(null);
    if (room.roomId === currentRoomId && onOpenOwnRoom) onOpenOwnRoom();
    else onJoin(room.roomId);
  };
  return (
    <section className='room-radar' aria-labelledby={`${id}-title`}>
      <header className='radar-toolbar'>
        <div>
          <span className='discovery-eyebrow'>{t('FIND YOUR PEOPLE')}</span>
          <h2 id={`${id}-title`}>
            {t('Room galaxy')}{' '}
            <span className='radar-room-count' aria-hidden='true'>
              {rooms.length}
            </span>
          </h2>
        </div>
        <div className='radar-tools'>
          <button
            className='radar-tool'
            type='button'
            aria-label={t('Search settings')}
            aria-haspopup='dialog'
            onClick={() => {
              setDraftRadius(radius);
              setSettings(true);
            }}
          >
            <SlidersHorizontal size={18} />
            <span>{radius} km</span>
          </button>
          <label className='radar-tool radar-view-control'>
            <ViewIcon size={18} aria-hidden='true' />
            <select
              aria-label={t('Room view')}
              value={view}
              onChange={event => {
                setView(event.target.value as typeof view);
              }}
            >
              <option value='radar'>{t('Radar')}</option>
              <option value='cards'>{t('Cards')}</option>
              <option value='list'>{t('List')}</option>
            </select>
          </label>
        </div>
      </header>
      <div className='radar-filters' role='group' aria-label={t('Filter rooms')}>
        {(['all', 'nearby', 'worldwide'] as const).map(filter => (
          <button key={filter} type='button' aria-pressed={scope === filter} onClick={() => setScope(filter)}>
            {filter === 'all' ? t('All') : discoveryCopy(filter === 'nearby' ? 'Nearby' : 'Worldwide')}
          </button>
        ))}
      </div>
      <div className='radar-availability'>
        <div className='radar-status' role='status'>
          <span className='radar-status-dot' data-scanning={scanning} />
          <span className='sr-only'>{t(rooms.length === 1 ? '{count} room shown.' : '{count} rooms shown.', { count: rooms.length })}</span>
          <span>{status}</span>
        </div>
        {!!discovery.hiddenRooms?.length && (
          <button className='text-action radar-hidden-control' type='button' onClick={() => setHiddenOpen(true)}>
            <Eye size={16} aria-hidden='true' /> {t('Hidden rooms ({count})', { count: discovery.hiddenRooms.length })}
          </button>
        )}
        {failed && (
          <button className='text-action radar-retry' type='button' disabled={!!nearby.state.retryInSeconds} onClick={discovery.retry}>
            <RefreshCw size={15} />
            {nearby.state.retryInSeconds ? t('Retry in {seconds}s', { seconds: nearby.state.retryInSeconds }) : t('Try location again')}
          </button>
        )}
      </div>
      {nearby.state.locationIssue === 'host-unavailable' && <ProductNearbyFallback />}
      <div className='radar-body' data-list-only={view !== 'radar'} data-view={view}>
        {view === 'radar' && (
          <div className='radar-stage'>
            <div
              className='radar-sky'
              role='group'
              aria-label={t('Room galaxy. Positions are illustrative, not a map.')}
              data-scanning={scanning}
              data-live={discoveryLive}
              data-crowded={slots.size > 4}
              data-testid='room-galaxy'
            >
              <div className='radar-grid' aria-hidden='true' />
              <div className='radar-sweep' aria-hidden='true' />
              <span className='radar-ring radar-ring-one' aria-hidden='true' />
              <span className='radar-ring radar-ring-two' aria-hidden='true' />
              <span className='radar-ring radar-ring-three' aria-hidden='true' />
              <div className='radar-logo' aria-hidden='true'>
                <DotifyMark />
              </div>
              {rooms
                .filter(room => slots.has(room.roomId))
                .map(room => {
                  const presence = discoveryPresenceCount(room);
                  // Grow with real connected presence (host included), up to
                  // the normal 25-person room. Keep unknown legacy counts neutral.
                  const intensity = Math.min(Math.max((presence ?? 1) - 1, 0) / 24, 1);
                  const own = room.roomId === ownRoomId;
                  const here = room.roomId === currentRoomId;
                  const aura = auraForTrack(room);
                  const [x, y] = positions[slots.get(room.roomId)!];
                  const showDetails = detailsId === room.roomId && dismissedDetailsId !== room.roomId;
                  const tooltipId = `${id}-details-${room.roomId}`;
                  // One point per person at normal room capacity (24 listeners).
                  // Bound decorative DOM if an operator raises that capacity; the
                  // exact count remains available in the details and room list.
                  const points = Math.min(presence ?? 0, MAX_ORBIT_POINTS);
                  return (
                    <button
                      key={room.roomId}
                      className='radar-room-dot'
                      data-worldwide={room.scope === 'worldwide'}
                      data-own={own}
                      data-current={here}
                      data-artist-present={room.artistPresent}
                      data-reconnecting={room.connection === 'reconnecting'}
                      data-details-open={showDetails}
                      data-details-side={x < 30 ? 'left' : x > 70 ? 'right' : 'center'}
                      data-details-above={y > 50}
                      style={
                        {
                          left: `${x}%`,
                          top: `${y}%`,
                          '--dot-a': aura.a,
                          '--dot-b': aura.b,
                          '--dot-accent': aura.accent,
                          '--room-presence-scale': 1 + intensity * 0.6,
                          '--room-glow-opacity': 0.35 + intensity * 0.65,
                          '--room-glow-radius': `${4 + intensity * 16}px`,
                          '--room-orbit-clearance': points
                            ? `calc(var(--room-orbit-radius) + ${Math.floor((points - 1) / 12)} * var(--room-orbit-spacing))`
                            : '0px',
                          '--orbit-duration': `${16 + (hashHue(room.roomId) % 9)}s`
                        } as CSSProperties
                      }
                      type='button'
                      onPointerEnter={event => {
                        if (event.pointerType === 'touch') return;
                        setHoveredId(room.roomId);
                        setDismissedDetailsId(null);
                      }}
                      onPointerLeave={() => setHoveredId(null)}
                      onFocus={event => {
                        if (!event.currentTarget.matches(':focus-visible')) return;
                        setFocusedId(room.roomId);
                        setDismissedDetailsId(null);
                      }}
                      onBlur={() => setFocusedId(null)}
                      onClick={() => {
                        setHoveredId(null);
                        setFocusedId(null);
                        setSelectedId(room.roomId);
                      }}
                      aria-label={
                        t(own ? 'Inspect your room: {name}, {artist}' : here ? 'Inspect room you’re in: {name}, {artist}' : 'Inspect {name}, {artist}', {
                          name: room.roomName || room.title,
                          artist: room.artist
                        }) + (room.artistPresent ? t(', artist here') : '')
                      }
                      aria-describedby={tooltipId}
                      aria-haspopup='dialog'
                    >
                      <span className='radar-room-sphere' aria-hidden='true'>
                        <span className='radar-room-halo' />
                        <span className='radar-room-core'>
                          <CoverImage src={room.imageRef ?? undefined} alt='' fallbackLabel={room.title} sizes='96px' />
                        </span>
                        <span className='radar-room-orbit'>
                          {Array.from({ length: points }, (_, index) => {
                            const ring = Math.floor(index / 12);
                            const count = Math.min(12, points - ring * 12);
                            return (
                              <i
                                key={index}
                                style={{
                                  transform: `rotate(${((index % 12) * 360) / count}deg) translateX(calc(var(--room-core-size) / 2 + var(--room-orbit-radius) + ${ring} * var(--room-orbit-spacing)))`
                                }}
                              />
                            );
                          })}
                        </span>
                        {here && <span className='radar-own-badge'>{own ? <Radio size={14} /> : <Headphones size={14} />}</span>}
                        {room.artistPresent && <ArtistPresenceBadge compact />}
                      </span>
                      <strong>{room.roomName || room.title}</strong>
                      <span className='radar-room-artist'>{room.roomName ? `${room.title} · ${room.artist}` : room.artist}</span>
                      {room.connection === 'reconnecting' && <span className='room-reconnecting'>{discoveryCopy('Reconnecting')}</span>}
                      <span className='radar-room-details' id={tooltipId} role='tooltip' hidden={!showDetails}>
                        <strong aria-hidden='true'>{room.roomName || room.title}</strong>
                        {room.introduction && <span className='radar-room-introduction'>{room.introduction}</span>}
                        <span className='radar-room-metadata'>
                          <span className='radar-room-host'>
                            <RoomScopeIcon worldwide={room.scope === 'worldwide'} />
                            {t('Host:')} {room.hostName}
                          </span>
                          <span className='radar-details-artist'>
                            <Music2 size={14} aria-hidden='true' />
                            <span>
                              <span className='sr-only'>{t('Now playing:')} </span>
                              {room.title} · {room.artist}
                            </span>
                          </span>
                          {room.artistPresent && <ArtistPresenceBadge />}
                          <span className='radar-details-presence'>{localizedPresence(discoveryCopy, discoveryPresenceLabel(room))}</span>
                          <span className='radar-room-distance'>{roomDistanceLabel(room, discoveryCopy)}</span>
                        </span>
                      </span>
                    </button>
                  );
                })}
            </div>
            <div className='radar-caption'>
              <span>
                <RoomScopeIcon worldwide={false} /> {discoveryCopy('Nearby')}
              </span>
              <span>
                <RoomScopeIcon worldwide /> {discoveryCopy('Worldwide')}
              </span>
              {rooms.some(room => room.roomId === currentRoomId) && (
                <span className='radar-my-role'>
                  {ownRoomId ? <Radio size={16} aria-hidden='true' /> : <Headphones size={16} aria-hidden='true' />}
                  {discoveryCopy(ownRoomId ? 'You’re hosting' : 'Listening here')}
                </span>
              )}
              {rooms.some(room => room.artistPresent) && <ArtistPresenceBadge />}
              <small>{t('Approximate distances · not a map')}</small>
            </div>
          </div>
        )}
        <div className='radar-invitations'>
          {!rooms.length && (
            <div className='radar-empty'>
              <Radar size={28} strokeWidth={1.3} />
              <p>{scanning ? t('Listening for a signal…') : t('A little quiet here.')}</p>
              <span>
                {scanning
                  ? t('Rooms appear here as soon as they are found.')
                  : scope === 'all'
                    ? t('Keep the radar open, widen your range, or invite someone into your own room.')
                    : t('Choose All to see other invitations, or open a room of your own.')}
              </span>
            </div>
          )}
          <DiscoveryRoomList
            session={room => (room as DiscoveredRoom).owner}
            results={rooms}
            label={t('Discovered rooms')}
            joining={joining}
            onJoin={room => join(room as DiscoveredRoom)}
            onInspect={room => setSelectedId(room.roomId)}
            onHide={discovery.hide}
            ownRoomId={ownRoomId}
            currentRoomId={currentRoomId}
            onOpenOwnRoom={onOpenOwnRoom}
          />
          {worldwide.state.phase === 'stale' && (
            <p role='status' className='nearby-hint'>
              {t('Worldwide rooms could not refresh.')}{' '}
              <button
                className='text-action'
                disabled={!!worldwide.state.retryInSeconds}
                onClick={() => void worldwide.session?.start({ kind: 'worldwide' }, 5)}
              >
                {t('Try again')}
              </button>
            </p>
          )}
        </div>
      </div>
      {hiddenOpen && (
        <Dialog className='discovery-sheet' labelledBy={`${id}-hidden`} onClose={() => setHiddenOpen(false)} historyDismiss>
          <header className='discovery-sheet-heading'>
            <h2 id={`${id}-hidden`}>{t('Hidden rooms')}</h2>
            <button className='icon-button' aria-label={t('Close hidden rooms')} onClick={() => setHiddenOpen(false)}>
              <X size={21} />
            </button>
          </header>
          <p className='nearby-hint'>{t('Hidden only for you during this visit. Restoring a room shows it again if it is still available in your search.')}</p>
          {!discovery.hiddenRooms?.length && <p>{t('No hidden rooms.')}</p>}
          <ul className='radar-hidden-list'>
            {discovery.hiddenRooms?.map(room => (
              <li key={room.roomId}>
                <span>{room.title}</span>
                <button className='secondary-action' onClick={() => discovery.restore(room.roomId)}>
                  {t('Show again')}
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
      {settings && (
        <Dialog className='discovery-sheet' labelledBy={`${id}-settings`} onClose={() => setSettings(false)} historyDismiss>
          <header className='discovery-sheet-heading'>
            <div>
              <span className='discovery-eyebrow'>{t('YOUR RADAR')}</span>
              <h2 id={`${id}-settings`}>{t('A little closer. Or further.')}</h2>
            </div>
            <button type='button' className='icon-button' aria-label={t('Close search settings')} onClick={() => setSettings(false)}>
              <X size={21} />
            </button>
          </header>
          <NearbyRadius value={draftRadius} onChange={setDraftRadius} label={t('Search range')} />
          <p className='nearby-hint'>{t('Range only affects Nearby. Filters change what you see. Your search never makes your own room public.')}</p>
          <button type='button' className='discovery-pause' onClick={() => discovery.setPaused(!paused)}>
            {paused ? <Play size={18} /> : <Pause size={18} />}
            {paused ? t('Resume nearby search') : t('Pause nearby search')}
          </button>
          <details className='discovery-privacy'>
            <summary>
              <ShieldCheck size={16} /> {t('Your location')}
            </summary>
            <p>
              {t(
                'Only an approximate area reaches the room service. Location updates stop when you leave Dotify. Distances are estimates between broad areas, not directions to a person.'
              )}
            </p>
          </details>
          <button
            className='primary-action discovery-done'
            type='button'
            onClick={() => {
              if (draftRadius !== radius) discovery.applyRadius(draftRadius);
              setSettings(false);
            }}
          >
            {t('Done')}
          </button>
        </Dialog>
      )}
      {selectedId && (
        <Dialog className='discovery-sheet radar-room-preview' labelledBy={`${id}-room`} onClose={() => setSelectedId(null)} historyDismiss>
          <header className='discovery-sheet-heading'>
            <span className='discovery-eyebrow radar-preview-scope'>
              {selected && <RoomScopeIcon worldwide={selected.scope === 'worldwide'} size={17} />}
              {selected ? roomDistanceLabel(selected, discoveryCopy) : t('SIGNAL LOST')}
            </span>
            <button type='button' className='icon-button' aria-label={t('Close room preview')} onClick={() => setSelectedId(null)}>
              <X size={21} />
            </button>
          </header>
          <div className='radar-preview-art' aria-hidden='true'>
            {selected ? (
              <CoverImage src={selected.imageRef ?? undefined} alt='' fallbackLabel={selected.title} sizes='120px' />
            ) : (
              <Radar size={55} strokeWidth={1} />
            )}
          </div>
          <h2 id={`${id}-room`}>{selected?.roomName || selected?.title || t('This room is no longer visible')}</h2>
          {selected ? (
            <>
              {selected.introduction && <p className='radar-preview-introduction'>{selected.introduction}</p>}
              <div className='radar-preview-metadata'>
                <p className='radar-preview-host'>
                  {selected.roomId === ownRoomId
                    ? t('Hosted by you · {host}', { host: selected.hostName })
                    : selected.roomId === currentRoomId
                      ? t('Listening here · Hosted by {host}', { host: selected.hostName })
                      : discoveryCopy('Hosted by {host}', { host: selected.hostName })}
                </p>
                <div className='radar-preview-playing'>
                  <Music2 size={20} aria-hidden='true' />
                  <div>
                    <span className='sr-only'>{t('Now playing:')} </span>
                    <strong>{selected.title}</strong>
                    <span>
                      {t('Artist:')} {selected.artist}
                    </span>
                  </div>
                </div>
              </div>
              <div className='radar-preview-presence'>
                <span>{localizedPresence(discoveryCopy, discoveryPresenceLabel(selected))}</span>
                {selected.artistPresent && <ArtistPresenceBadge />}
              </div>
              {selected.connection === 'reconnecting' && <p className='room-reconnecting'>{t('The host is reconnecting. You can join when they return.')}</p>}
              <button
                className='primary-action discovery-done'
                type='button'
                disabled={joining || (selected.roomId !== currentRoomId && (selected.connection === 'reconnecting' || selected.isFull))}
                onClick={() => join(selected)}
              >
                {selected.roomId === currentRoomId ? discoveryCopy('Back to room') : selected.isFull ? t('Room full') : discoveryCopy('Join')}
                <ArrowRight size={18} />
              </button>
            </>
          ) : (
            <p>{t('Its host may have left or changed visibility. Other invitations are still on the radar.')}</p>
          )}
        </Dialog>
      )}
    </section>
  );
}
