import { SceneDirectory } from '../features/artist-month/MyArtists';
import { pilotEnabled } from '../features/artist-month/mode';
import { lagonEnabled } from '../app/lagon';
import { LagonDiscovery, type CurrentRoom } from '../components/LagonDiscovery';
import { Radio } from 'lucide-react';
import { useRef, type MutableRefObject } from 'react';

import { LiveRooms } from '../components/LiveRooms';
import { CatalogBrowser, type CatalogJourney } from '../components/CatalogBrowser';
import { RecentListening } from '../components/RecentListening';
import { recentListeningTracks } from '../features/catalog/discoveryShelves';
import type { NearbyState } from '../features/rooms/nearbySession';
import type { LiveRoom } from '../features/rooms/roomDiscoveryPresentation';
import type { CatalogTrack } from '../shared/types';

type ListenViewProps = {
  catalogTracks: CatalogTrack[];
  recentTrackIds: string[];
  onClearRecent: () => void;
  catalogStatus: string;
  openRooms: LiveRoom[];
  joining: boolean;
  currentRoom?: CurrentRoom;
  onJoinByLink: () => void;
  worldwide: NearbyState['phase'];
  locationDenied: boolean;
  journey: MutableRefObject<CatalogJourney>;
  selectedTrackId: string;
  catalogAccessByTrackId: Record<string, boolean>;
  nativePaymentSymbol: string;
  onOptions: (track: CatalogTrack) => void;
  onOpenTrack: (track: CatalogTrack) => void;
  onPlayTrack: (track: CatalogTrack) => void;
  onTrackIntent: (track: CatalogTrack) => void;
  roomGuest: boolean;
  onOpenArtist: (artistName: string, trackId?: string) => void;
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
  joining,
  currentRoom,
  onJoinByLink,
  worldwide,
  locationDenied,
  journey,
  selectedTrackId,
  catalogAccessByTrackId,
  nativePaymentSymbol,
  onOptions,
  onOpenTrack,
  onPlayTrack,
  onTrackIntent,
  roomGuest,
  onOpenArtist,
  onJoinRoom,
  onBrowseRooms,
  onStartRoom
}: ListenViewProps) {
  // Mobile browsers can synthesize a click at the old coordinates even
  // after a withdrawn invitation's keyed button has left the document.
  // Remember the actual control across the hero, strip and shelf below it.
  const pressed = useRef<Element | null>();
  // The strip is a stable alternative to rotating slides. A single invitation
  // needs just one target. Unavailable listings still explain their status.
  const single = lagonEnabled && openRooms.filter(room => !room.unavailable).length === 1;
  const cards = single ? openRooms.filter(room => room.unavailable) : openRooms;
  const liveSection = (!single || cards.length > 0) && (
    <LiveRooms
      rooms={cards}
      joining={joining}
      onJoinRoom={onJoinRoom}
      onBrowseRooms={onBrowseRooms}
      statusesOnly={single}
      worldwide={worldwide}
      locationDenied={locationDenied}
    />
  );

  return (
    <section
      className='listen-home listen-home-focused'
      data-live={openRooms.length > 0}
      aria-labelledby='now-title'
      onPointerDownCapture={event => {
        pressed.current = event.target instanceof Element ? event.target.closest('button, a') : null;
      }}
      onClickCapture={event => {
        const original = pressed.current;
        pressed.current = undefined;
        // Keyboard and assistive activations have no preceding pointer press.
        if (!event.detail || original === undefined || !(event.target instanceof Element)) return;
        if (original !== event.target.closest('button, a')) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      {lagonEnabled ? (
        <LagonDiscovery
          rooms={openRooms}
          joining={joining}
          current={currentRoom}
          onJoinRoom={onJoinRoom}
          onJoinByLink={onJoinByLink}
          onBrowseRooms={single ? onBrowseRooms : undefined}
          onStartRoom={() => onStartRoom()}
        />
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
        <CatalogBrowser
          onOptions={onOptions}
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
      {pilotEnabled && <SceneDirectory open={onOpenArtist} />}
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
