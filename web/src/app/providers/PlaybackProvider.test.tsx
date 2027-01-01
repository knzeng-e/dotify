import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { E2E_ROOM_PROTECTED_TRACK as registered } from '../../e2e/roomJoinMock';
import { useSystemMediaSession } from '../../features/player/useSystemMediaSession';
import type { CatalogTrack, RoomArtist, TrackInfo } from '../../shared/types';
import { PlaybackProvider } from './PlaybackProvider';

const hash = `0x${'1'.repeat(64)}` as const;
const runtimeA = `0x${'a'.repeat(40)}` as const;
const runtimeB = `0x${'b'.repeat(40)}` as const;
const a: CatalogTrack = { ...registered, id: `${runtimeA}:${hash}`, hash, title: 'Release A', artist: 'Artist A' };
const b = { ...a, id: `${runtimeB}:${hash}`, title: 'Release B', artist: 'Artist B' };
const shared: TrackInfo = { hash, title: 'Shared title', artist: 'Shared credit', imageRef: 'shared-cover', bulletinRef: '', duration: 120, updatedAt: 0 };
const catalog = { allCatalogTracks: [a], catalogTracks: [a], selectedTrackId: a.id, trackInfo: shared };
const session = { mode: 'listener', roomId: 'ABC234', listeners: [], roomArtist: null as RoomArtist | null };
vi.mock('./CatalogProvider', () => ({ useCatalogContext: () => catalog }));
vi.mock('./SessionProvider', () => ({ useSessionContext: () => session }));
vi.mock('./NavigationProvider', () => ({ useNavigation: () => ({ activeView: 'listen' }) }));
vi.mock('./UiFeedbackProvider', () => ({ useUiFeedback: () => ({}) }));
vi.mock('../../components/PersistentAudio', () => ({ PersistentAudio: () => null }));
vi.mock('../../components/RoomCloseDialog', () => ({ RoomCloseDialog: () => null }));
vi.mock('../../hooks/usePlayback', () => ({ usePlayback: () => ({ canUseTransport: true, transport: { playing: true } }) }));
vi.mock('../../features/player/useSystemMediaSession', () => ({ useSystemMediaSession: vi.fn() }));

it('updates the system credit on late resolution and keeps verified visits scoped to the recording', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', { document: ownerDocument, HTMLIFrameElement: class {} });
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument }) as unknown as HTMLElement);
  function render() {
    act(() => root.render(<PlaybackProvider>{null}</PlaybackProvider>));
    const media = vi.mocked(useSystemMediaSession).mock.lastCall!;
    expect(media[2]).toBe(true);
    return media[1];
  }
  try {
    expect(render()).toMatchObject(shared);
    catalog.trackInfo = { ...shared, runtimeAddress: runtimeB };
    expect(render()).toMatchObject(shared);
    catalog.catalogTracks = [a, b];
    catalog.allCatalogTracks = [a, b, { ...b, active: false }];
    expect(render()).toMatchObject(shared);
    catalog.allCatalogTracks = [a, b];
    expect(render()).toMatchObject({ title: b.title, artist: b.artist, imageRef: shared.imageRef });
    session.roomArtist = { hash, runtime: runtimeA, name: 'Another visitor', title: 'Other title' };
    expect(render()).toMatchObject({ title: b.title, artist: b.artist });
    session.roomArtist = { hash, runtime: runtimeB, name: 'Visiting artist', title: 'Visiting title' };
    expect(render()).toMatchObject({ title: 'Visiting title', artist: 'Visiting artist' });
    catalog.trackInfo = shared;
    expect(render()).toMatchObject(shared);
    session.mode = 'host';
    expect(render()).toBe(a);
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
