import { lagonEnabled } from '../app/lagon';
import { LagonDiscovery } from '../components/LagonDiscovery';
import { Radio } from 'lucide-react';
import type { MutableRefObject } from 'react';

import { LiveRooms } from '../components/LiveRooms';
import { CatalogBrowser, type CatalogJourney } from '../components/CatalogBrowser';
import { RecentListening } from '../components/RecentListening';
import { hasReleaseChronology, recentListeningTracks } from '../features/catalog/discoveryShelves';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import type { CatalogTrack } from '../shared/types';

type ListenViewProps = {
  catalogTracks: CatalogTrack[];
  recentTrackIds: string[];
  onClearRecent: () => void;
  catalogStatus: string;
  openRooms: LiveRoom[];
  featured?: LiveRoom;
  joining: boolean;
  currentRoomId?: string;
  journey: MutableRefObject<CatalogJourney>;
  selectedTrackId: string;
  catalogAccessByTrackId: Record<string, boolean>;
  nativePaymentSymbol: string;
  onOpenTrack: (track: CatalogTrack) => void;
  onPlayTrack: (track: CatalogTrack) => void;
  onTrackIntent: (track: CatalogTrack) => void;
  roomGuest: boolean;
  onOpenArtist: (artistName: string) => void;
  onJoinRoom: (roomId: string) => void;
  onBrowseRooms: () => void;
  onStartRoom: (track?: CatalogTrack) => void;
};

export function ListenView({
  catalogTracks,
  recentTrackIds,
  onClearRecent,
  catalogStatus,
  openRooms,
  featured,
  joining,
  currentRoomId,
  journey,
  selectedTrackId,
  catalogAccessByTrackId,
  nativePaymentSymbol,
  onOpenTrack,
  onPlayTrack,
  onTrackIntent,
  roomGuest,
  onOpenArtist,
  onJoinRoom,
  onBrowseRooms,
  onStartRoom
}: ListenViewProps) {
  const liveSection = <LiveRooms rooms={openRooms} joining={joining} onJoinRoom={onJoinRoom} onBrowseRooms={onBrowseRooms} />;

  return (
    <section className='listen-home listen-home-focused' data-live={openRooms.length > 0} aria-labelledby='now-title'>
      {lagonEnabled ? (
        <LagonDiscovery featured={featured} joining={joining} currentRoomId={currentRoomId} onJoinRoom={onJoinRoom} onStartRoom={() => onStartRoom()} />
      ) : (
        <header className='now-intro'>
          <div>
            <h1 id='now-title'>Listen together.</h1>
            <p className='now-intro-copy'>Open a room, share the link, and your people hear what you hear. Joining never needs an account.</p>
          </div>
          <button className='primary-action' type='button' onClick={() => onStartRoom()}>
            <Radio size={17} />
            Open a room
          </button>
        </header>
      )}

      {/* Live rooms lead in the document, not only visually, when people are listening. */}
      {openRooms.length > 0 && liveSection}

      <section className='catalogue-section' aria-labelledby='tracks-title'>
        <div className='section-heading'>
          <div>
            <h2 id='tracks-title'>{hasReleaseChronology(catalogTracks) ? 'New from artists' : 'Start with the music'}</h2>
          </div>
        </div>

        <CatalogBrowser
          journey={journey}
          catalogTracks={catalogTracks}
          catalogStatus={catalogStatus}
          selectedTrackId={selectedTrackId}
          catalogAccessByTrackId={catalogAccessByTrackId}
          nativePaymentSymbol={nativePaymentSymbol}
          onOpenTrack={onOpenTrack}
          onPlayTrack={onPlayTrack}
          onTrackIntent={onTrackIntent}
          roomGuest={roomGuest}
          onOpenArtist={onOpenArtist}
        />
      </section>

      {openRooms.length === 0 && liveSection}
      <RecentListening
        tracks={recentListeningTracks(catalogTracks, recentTrackIds)}
        access={catalogAccessByTrackId}
        roomGuest={roomGuest}
        onPlay={onPlayTrack}
        onOpen={onOpenTrack}
        onClear={onClearRecent}
      />
    </section>
  );
}
