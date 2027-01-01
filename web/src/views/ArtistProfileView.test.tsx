import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { E2E_ROOM_PROTECTED_TRACK as registered, E2E_ROOM_PUBLIC_TRACK as local } from '../e2e/roomJoinMock';
import { listeningTerms } from '../features/catalog/listeningTerms';
import type { CatalogTrack } from '../shared/types';
import { ArtistProfileView } from './ArtistProfileView';

// Inspect the intended recipient without rendering a wallet or opening a quote.
vi.mock('../components/ArtistDonationButton', () => ({
  ArtistDonationButton: ({ track }: { track: CatalogTrack }) => <button data-gift-track={track.id}>Send a gift</button>
}));
vi.mock('../components/TrackArtworkButton', () => ({ TrackArtworkButton: () => null }));
vi.mock('../components/ReleaseDetailsDialog', () => ({ ReleaseDetailsDialog: () => null }));
vi.mock('../features/artist-month/ArtistMonth', () => ({ ArtistMonth: () => null }));

function profile(source: CatalogTrack, all: CatalogTrack[]) {
  const tracks = all.filter(track => track.active !== false);
  return renderToStaticMarkup(
    <ArtistProfileView
      artistName={source.artist}
      artistTrackId={source.id}
      catalogTracks={tracks}
      allCatalogTracks={all}
      openRooms={[]}
      terms={Object.fromEntries(tracks.map(track => [track.id, listeningTerms(track, {}, 'PAS', true, true)]))}
      roomHost='Maya'
      inRoom
      nativePaymentSymbol='PAS'
      socketStatus='online'
      onBack={vi.fn()}
      onOpenTrack={vi.fn()}
      onPlayTrack={vi.fn()}
      onTrackIntent={vi.fn()}
      onOpenArtistRoom={vi.fn()}
      onJoinRoom={vi.fn()}
    />
  );
}

it('keeps the featured work and gift target on the chosen runtime despite a newer namesake claiming the same account', () => {
  const newer = { ...registered, id: `0x${'a'.repeat(40)}:${registered.hash}`, title: 'Other recording', registeredAtBlock: 20 };
  const html = profile(registered, [newer, registered]);
  expect(html).toContain(`<strong>${registered.title}</strong>`);
  expect(html).not.toContain(newer.title);
  expect(html).toContain(`data-gift-track="${registered.id}"`);
  expect(profile(registered, [registered, { ...registered, active: false }])).not.toContain('data-gift-track');
});

it('keeps the local demo artist’s two tracks together with the one registered gift target', () => {
  const html = profile(local, [local, registered]);
  expect(html).toContain(local.title);
  expect(html).toContain(registered.title);
  expect(html).toContain(`data-gift-track="${registered.id}"`);
  expect(profile(local, [local])).not.toContain('data-gift-track');
});
