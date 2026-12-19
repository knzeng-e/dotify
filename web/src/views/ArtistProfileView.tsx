import { ArtistMonth } from '../features/artist-month/ArtistMonth';
import { pilotEnabled } from '../features/artist-month/pilot';
import { ArtistDonationButton } from '../components/ArtistDonationButton';
import { ReleaseDetailsDialog } from '../components/ReleaseDetailsDialog';
import { ArrowLeft, ArrowRight, Info, Play, Radio } from 'lucide-react';
import { useMemo, useState, type CSSProperties } from 'react';
import { CoverImage } from '../components/CoverImage';
import { TrackArtworkButton } from '../components/TrackArtworkButton';
import { catalogAccessAriaLabel, normalizeDisplayText } from '../shared/utils/format';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { DiscoveryAvatars } from '../components/Presence';
import { roomHostDisplayName } from '../features/rooms/roomState';
import type { CatalogTrack, SocketStatus } from '../shared/types';

type ArtistProfileViewProps = {
  artistName: string;
  artistTrackId?: string;
  catalogTracks: CatalogTrack[];
  openRooms: LiveRoom[];
  catalogAccessByTrackId: Record<string, boolean>;
  nativePaymentSymbol: string;
  onBack: () => void;
  backLabel?: string;
  onOpenTrack: (track: CatalogTrack) => void;
  onPlayTrack: (track: CatalogTrack) => void;
  onTrackIntent: (track: CatalogTrack) => void;
  roomGuest: boolean;
  socketStatus: SocketStatus;
  onOpenArtistRoom: (track: CatalogTrack) => void;
  inRoom?: boolean;
  onJoinRoom: (roomId: string) => void;
};

function hashHue(value: string) {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) % 360;
  }
  return hash;
}

function profileVars(artistName: string): CSSProperties {
  const hue = hashHue(artistName);
  return {
    '--artist-hue': hue,
    '--artist-aura-a': `hsl(${hue} 86% 64%)`,
    '--artist-aura-b': `hsl(${(hue + 54) % 360} 78% 54%)`
  } as CSSProperties;
}

export function ArtistProfileView({
  artistName,
  artistTrackId,
  catalogTracks,
  openRooms,
  catalogAccessByTrackId,
  nativePaymentSymbol,
  onBack,
  backLabel = 'Back to discovery',
  onOpenTrack,
  onPlayTrack,
  onTrackIntent,
  roomGuest,
  socketStatus,
  onOpenArtistRoom,
  inRoom,
  onJoinRoom
}: ArtistProfileViewProps) {
  const [detailsTrack, setDetailsTrack] = useState<CatalogTrack | null>(null);
  const displayArtistName = normalizeDisplayText(artistName);
  const namesakes = useMemo(() => catalogTracks.filter(track => track.artist === artistName), [catalogTracks, artistName]);
  const ambiguous = new Set(namesakes.map(t => t.artistAddress?.toLowerCase())).size > 1;
  const source = namesakes.find(track => track.id === artistTrackId);
  const artistTracks = source
    ? namesakes.filter(t => t.artistAddress?.toLowerCase() === source.artistAddress?.toLowerCase())
    : ambiguous || artistTrackId
      ? []
      : namesakes;
  const liveRooms = ambiguous ? [] : openRooms.filter(room => room.artist === artistName);
  const leadTrack = artistTracks[0];
  // Honesty rule: only show stats backed by real data. Track count comes from
  // the on-chain registry; there is no follower system yet, so none is shown.
  const activeListeners = liveRooms.some(room => room.count === null) ? 0 : liveRooms.reduce((total, room) => total + (room.count ?? 0), 0);
  const canPlay = (track: CatalogTrack) => !roomGuest && track.active !== false && (track.accessMode === 'free' || catalogAccessByTrackId[track.id] === true);
  const activateTrack = (track: CatalogTrack) => (canPlay(track) ? onPlayTrack(track) : onOpenTrack(track));

  return (
    <section className='artist-profile-view' style={profileVars(artistName)}>
      <button className='back-action artist-profile-back' type='button' onClick={onBack}>
        <ArrowLeft size={18} aria-hidden='true' />
        {backLabel}
      </button>

      <header className='artist-profile-hero'>
        <div className='artist-profile-art' aria-hidden='true'>
          {leadTrack ? (
            <CoverImage loading='eager' src={leadTrack.imageRef} alt='' fallbackLabel={displayArtistName} />
          ) : (
            displayArtistName.slice(0, 2).toUpperCase()
          )}
        </div>
        <div className='artist-profile-copy'>
          <p className='eyebrow'>Artist</p>
          <h1>{displayArtistName}</h1>
          <div className='artist-profile-meta'>
            <span>
              {artistTracks.length} release{artistTracks.length === 1 ? '' : 's'}
            </span>
            {activeListeners > 0 && <span>{activeListeners} connected in visible rooms</span>}
          </div>
          {leadTrack && (
            <div className='artist-profile-actions'>
              <button
                className='primary-action'
                type='button'
                onPointerEnter={() => onTrackIntent(leadTrack)}
                onPointerDown={() => onTrackIntent(leadTrack)}
                onFocus={() => onTrackIntent(leadTrack)}
                onClick={() => activateTrack(leadTrack)}
              >
                {canPlay(leadTrack) ? <Play size={18} fill='currentColor' /> : <ArrowRight size={18} />}
                Listen to latest release
              </button>
              <button className='secondary-action' type='button' onClick={() => onOpenArtistRoom(leadTrack)}>
                <Radio size={18} /> {inRoom ? 'My room' : 'Open a room'}
              </button>
              <ArtistDonationButton track={leadTrack} />
            </div>
          )}
        </div>
      </header>

      {ambiguous && !leadTrack && <p>Several artists use this name. Open the artist from a specific release.</p>}
      {pilotEnabled && leadTrack?.artistAddress && <ArtistMonth artist={leadTrack.artistAddress} />}
      <div className='artist-music-layout' data-live={liveRooms.length > 0}>
        <section className='artist-profile-section artist-releases' aria-labelledby='artist-releases-title'>
          <h2 id='artist-releases-title'>Releases</h2>
          <div className='artist-release-grid'>
            {artistTracks.length > 0 ? (
              artistTracks.map(track => {
                const title = normalizeDisplayText(track.title);
                const hasAccess = track.active !== false && (track.accessMode === 'free' || catalogAccessByTrackId[track.id] === true);
                const accessDescription = catalogAccessAriaLabel(track, hasAccess, nativePaymentSymbol);
                return (
                  <article className='artist-release-card' key={track.id}>
                    <TrackArtworkButton
                      track={track}
                      canPlay={canPlay(track)}
                      accessCue={accessDescription}
                      onIntent={() => onTrackIntent(track)}
                      onActivate={() => activateTrack(track)}
                    />
                    <div className='artist-release-copy'>
                      <button
                        type='button'
                        className='artist-release-title'
                        onClick={() => onOpenTrack(track)}
                        aria-label={`Open ${title} by ${displayArtistName}, ${accessDescription}`}
                      >
                        {title}
                      </button>
                      <button className='text-action' type='button' onClick={() => setDetailsTrack(track)}>
                        <Info size={16} aria-hidden='true' /> <span>About this release</span>
                      </button>
                    </div>
                  </article>
                );
              })
            ) : (
              <p className='empty-state'>No releases yet.</p>
            )}
          </div>
        </section>

        {liveRooms.length > 0 && (
          <section className='artist-profile-section artist-live-section' aria-labelledby='artist-live-title'>
            <h2 id='artist-live-title'>Rooms visible to you</h2>
            <div className='artist-live-list'>
              {liveRooms.map(room => {
                const hostDisplayName = roomHostDisplayName(room.host);
                return (
                  <button className='artist-live-room' type='button' key={room.roomId} onClick={() => onJoinRoom(room.roomId)} disabled={!!room.unavailable}>
                    <span>
                      <strong>{room.name}</strong>
                      <small>
                        <span className='live-dot' data-online={socketStatus === 'online'} aria-hidden='true' />{' '}
                        {hostDisplayName ? `${hostDisplayName} hosts` : 'Live listening room'}
                      </small>
                      <span className='home-room-presence'>
                        <DiscoveryAvatars host={room.host} count={room.count} max={4} />
                        <small>{room.presenceLabel}</small>
                      </span>
                    </span>
                    <span className='artist-live-pill'>{room.unavailable ?? 'Join'}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
      {detailsTrack && <ReleaseDetailsDialog track={detailsTrack} nativePaymentSymbol={nativePaymentSymbol} onClose={() => setDetailsTrack(null)} />}
    </section>
  );
}
