import { trackCountLabel } from '../i18n/trackCount';
import { useDiscoveryCopy, localizedPresence } from '../i18n/discovery';
import { useCatalogCopy, localizedListeningTerms } from '../i18n/catalog';
import { FavoriteButton } from '../features/catalog/Favorites';
import type { CatalogTerms } from '../features/catalog/listeningTerms';
import { hasReleaseChronology } from '../features/catalog/discoveryShelves';
import { ArtistMonth } from '../features/artist-month/ArtistMonth';
import { pilotEnabled } from '../features/artist-month/pilot';
import { ArtistDonationButton } from '../components/ArtistDonationButton';
import { ReleaseDetailsDialog } from '../components/ReleaseDetailsDialog';
import { ArrowLeft, ArrowRight, Info, Play, Radio } from 'lucide-react';
import { memo, useMemo, useState, type CSSProperties } from 'react';
import { CoverImage } from '../components/CoverImage';
import { TrackArtworkButton } from '../components/TrackArtworkButton';
import { normalizeDisplayText } from '../shared/utils/format';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import { DiscoveryAvatars } from '../components/Presence';
import { roomHostDisplayName } from '../features/rooms/roomState';
import type { CatalogTrack, SocketStatus } from '../shared/types';

type ArtistProfileViewProps = {
  artistName: string;
  artistTrackId?: string;
  catalogTracks: CatalogTrack[];
  openRooms: LiveRoom[];
  terms: CatalogTerms;
  roomHost: string | null;
  nativePaymentSymbol: string;
  onBack: () => void;
  backLabel?: string;
  onOpenTrack: (track: CatalogTrack) => void;
  onPlayTrack: (track: CatalogTrack) => void;
  onTrackIntent: (track: CatalogTrack) => void;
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

type ArtistReleasesProps = Pick<ArtistProfileViewProps, 'terms' | 'onPlayTrack' | 'onOpenTrack' | 'onTrackIntent'> & {
  displayArtistName: string;
  artistTracks: CatalogTrack[];
  onDetails: (id: string) => void;
};

// Playback time and the live audience may change many times per song.
// Neither changes a row of releases or its listening terms.
const ArtistReleases = memo(function ArtistReleases({
  displayArtistName,
  artistTracks,
  terms,
  onPlayTrack,
  onOpenTrack,
  onTrackIntent,
  onDetails
}: ArtistReleasesProps) {
  const t = useCatalogCopy();
  return (
    <section className='artist-profile-section artist-releases' aria-labelledby='artist-releases-title'>
      <h2 id='artist-releases-title'>{t('Tracks')}</h2>
      <div className='artist-release-grid'>
        {artistTracks.length > 0 ? (
          artistTracks.map(track => {
            const title = normalizeDisplayText(track.title);
            const action = localizedListeningTerms(t, terms[track.id]);
            return (
              <article className='artist-release-card' key={track.id}>
                <TrackArtworkButton
                  track={track}
                  canPlay={action.canPlay}
                  accessCue={action.description}
                  onIntent={action.canPlay ? () => onTrackIntent(track) : undefined}
                  onActivate={() => (action.canPlay ? onPlayTrack(track) : onOpenTrack(track))}
                />
                <div className='artist-release-copy'>
                  <button
                    type='button'
                    className='artist-release-title'
                    onClick={() => onOpenTrack(track)}
                    aria-label={t('Open {title} by {artist}, {access}', { title, artist: displayArtistName, access: action.description })}
                  >
                    {title}
                    <small>{action.short}</small>
                  </button>
                  <div className='artist-release-actions'>
                    <FavoriteButton track={track} />
                    <button
                      className='text-action'
                      type='button'
                      onClick={() => onDetails(track.id)}
                      aria-label={t('Track info, {title}', { title })}
                      title={t('Track info')}
                    >
                      <Info size={16} aria-hidden='true' /> <span>{t('About')}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        ) : (
          <p className='empty-state'>{t('No tracks yet.')}</p>
        )}
      </div>
    </section>
  );
});

export function ArtistProfileView({
  artistName,
  artistTrackId,
  catalogTracks,
  openRooms,
  terms,
  roomHost,
  nativePaymentSymbol,
  onBack,
  backLabel = 'Back to discovery',
  onOpenTrack,
  onPlayTrack,
  onTrackIntent,
  socketStatus,
  onOpenArtistRoom,
  inRoom,
  onJoinRoom
}: ArtistProfileViewProps) {
  const t = useCatalogCopy();
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const displayArtistName = normalizeDisplayText(artistName);
  const { artistTracks, source, ambiguous, titles, chronological } = useMemo(() => {
    const namesakes = catalogTracks.filter(track => track.artist === artistName);
    const ambiguous = new Set(namesakes.map(t => t.artistAddress?.toLowerCase())).size > 1;
    const source = namesakes.find(track => track.id === artistTrackId);
    const artistTracks = source
      ? namesakes.filter(t => t.artistAddress?.toLowerCase() === source.artistAddress?.toLowerCase())
      : ambiguous || artistTrackId
        ? []
        : namesakes;
    const chronological = hasReleaseChronology(artistTracks);
    if (chronological) artistTracks.sort((a, b) => b.registeredAtBlock! - a.registeredAtBlock!);
    const titles = new Set(artistTracks.map(track => normalizeDisplayText(track.title)));
    return { artistTracks, source, ambiguous, titles, chronological };
  }, [catalogTracks, artistName, artistTrackId]);
  // Beacons carry display text, never a verified artist identity. Only link
  // rooms playing an identifiable work. Do not imply the creator is there.
  const liveRooms = ambiguous ? [] : openRooms.filter(room => room.artist === artistName && titles.has(normalizeDisplayText(room.title)));
  const leadTrack = artistTracks[0];
  const lead = leadTrack && localizedListeningTerms(t, terms[leadTrack.id]);
  const discovery = useDiscoveryCopy();
  const detailsTrack = detailsId ? artistTracks.find(track => track.id === detailsId) : undefined;
  if (detailsId !== null && !detailsTrack) setDetailsId(null);

  return (
    <section className='artist-profile-view' style={profileVars(artistName)}>
      <div className='artist-return'>
        <button className='back-action artist-profile-back' type='button' onClick={onBack}>
          <ArrowLeft size={18} aria-hidden='true' />
          {t.known(backLabel)}
        </button>
        {roomHost && <span>{t('In {host}’s room', { host: roomHost })}</span>}
      </div>

      <header className='artist-profile-hero'>
        <div className='artist-profile-art' aria-hidden='true'>
          {leadTrack ? (
            <CoverImage loading='eager' src={leadTrack.imageRef} alt='' fallbackLabel={displayArtistName} />
          ) : (
            displayArtistName.slice(0, 2).toUpperCase()
          )}
        </div>
        <div className='artist-profile-copy'>
          <span className='eyebrow'>{trackCountLabel(t, artistTracks.length)}</span>
          <h1>{displayArtistName}</h1>
          {leadTrack && (
            <div id='artist-featured-release' className='artist-profile-meta'>
              <strong>{normalizeDisplayText(leadTrack.title)}</strong>
              <span>{lead.short}</span>
            </div>
          )}
        </div>
        {leadTrack && (
          <div className='artist-profile-actions'>
            <button
              className='primary-action'
              type='button'
              aria-describedby='artist-featured-release'
              aria-haspopup={lead.canPlay || pilotEnabled ? undefined : 'dialog'}
              onPointerEnter={lead.canPlay ? () => onTrackIntent(leadTrack) : undefined}
              onPointerDown={lead.canPlay ? () => onTrackIntent(leadTrack) : undefined}
              onFocus={lead.canPlay ? () => onTrackIntent(leadTrack) : undefined}
              onClick={() => (lead.canPlay ? onPlayTrack(leadTrack) : onOpenTrack(leadTrack))}
            >
              {lead.canPlay ? <Play size={18} aria-hidden='true' fill='currentColor' /> : <ArrowRight aria-hidden='true' size={18} />}
              {lead.canPlay ? (chronological ? t('Play latest track') : t('Play track')) : t('View listening options')}
            </button>
            {!inRoom && (
              <button className='secondary-action' type='button' onClick={() => onOpenArtistRoom(leadTrack)}>
                <Radio size={18} aria-hidden='true' /> {t('Open a room')}
              </button>
            )}
            {source && leadTrack.artistAddress && <ArtistDonationButton track={leadTrack} />}
          </div>
        )}
      </header>

      {ambiguous && !leadTrack && <p>{t('Several artists use this name. Open the artist from one of their tracks.')}</p>}
      {pilotEnabled && leadTrack?.artistAddress && (
        <ArtistMonth
          artist={leadTrack.artistAddress}
          play={id => {
            const track = artistTracks.find(item => item.id === id);
            if (!track?.active) return;
            if (localizedListeningTerms(t, terms[track.id]).canPlay) onPlayTrack(track);
            else onOpenTrack(track);
          }}
        />
      )}
      <div className='artist-music-layout' data-live={liveRooms.length > 0}>
        <ArtistReleases
          displayArtistName={displayArtistName}
          artistTracks={artistTracks}
          terms={terms}
          onOpenTrack={onOpenTrack}
          onPlayTrack={onPlayTrack}
          onTrackIntent={onTrackIntent}
          onDetails={setDetailsId}
        />

        {liveRooms.length > 0 && (
          <section className='artist-profile-section artist-live-section' aria-labelledby='artist-live-title'>
            <h2 id='artist-live-title'>{t('Rooms playing this music')}</h2>
            <div className='artist-live-list'>
              {liveRooms.map(room => {
                const hostDisplayName = roomHostDisplayName(room.host);
                return (
                  <button className='artist-live-room' type='button' key={room.roomId} onClick={() => onJoinRoom(room.roomId)} disabled={!!room.unavailable}>
                    <span>
                      <strong>{room.title}</strong>
                      {room.name !== room.title && <small>{room.name}</small>}
                      <small>
                        <span className='live-dot' data-online={socketStatus === 'online'} aria-hidden='true' />{' '}
                        {hostDisplayName ? t('{host} hosts', { host: hostDisplayName }) : t('Live listening room')}
                      </small>
                      <span className='home-room-presence'>
                        <DiscoveryAvatars host={room.host} count={room.count} max={4} />
                        <small>{localizedPresence(discovery, room.presenceLabel)}</small>
                      </span>
                    </span>
                    <span className='artist-live-pill'>{room.unavailable ? discovery.known(room.unavailable) : inRoom ? t('Switch') : t('Join')}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
      {detailsTrack && (
        <ReleaseDetailsDialog
          track={detailsTrack}
          termsKnown={terms[detailsTrack.id].status === 'known'}
          ownRelease={terms[detailsTrack.id].ownRelease}
          nativePaymentSymbol={nativePaymentSymbol}
          onClose={() => setDetailsId(null)}
        />
      )}
    </section>
  );
}
