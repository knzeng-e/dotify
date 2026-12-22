import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { CatalogTrack } from '../../shared/types';
import { LibraryPlaybackProvider, useLibraryPlayback } from './LibraryPlayback';

afterEach(() => vi.unstubAllGlobals());

it('skips clock-only updates for 100 library subscribers while using current controls and showing a live pause marker', () => {
  // A null-rendering probe only needs a React root and event target, no DOM nodes.
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', { document: ownerDocument, HTMLIFrameElement: class {} });
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  const root = createRoot(container as unknown as HTMLElement);
  const visits = vi.fn<(state: ReturnType<typeof useLibraryPlayback>) => void>();
  function Probe() {
    visits(useLibraryPlayback());
    return null;
  }
  const grid = Array.from({ length: 100 }, (_, id) => <Probe key={id} />);
  const recentTrackIds = ['first'];
  const controls = { prepareLocalStream: vi.fn(), requestRoomExit: vi.fn(), exitConfirmedRoomForSwitch: vi.fn() };
  const open = vi.fn();
  function render(time: number, paused = false, history = recentTrackIds) {
    const value = {
      ...controls,
      openTrack: (track: CatalogTrack) => open(time, track),
      playback: {
        transport: { currentTime: time, playing: !paused },
        recentTrackIds: history,
        requestAutoplay: vi.fn(),
        clearRecentPlays: vi.fn()
      },
      pausedTrackProgress: paused ? { trackId: 'first', percent: time / 2 } : null
    };
    flushSync(() => root.render(<LibraryPlaybackProvider value={value}>{grid}</LibraryPlaybackProvider>));
  }

  try {
    render(0);
    expect(visits).toHaveBeenCalledTimes(100);
    for (let tick = 1; tick <= 120; tick++) render(tick / 4);
    expect(visits).toHaveBeenCalledTimes(100);
    const track = { id: 'first' } as CatalogTrack;
    visits.mock.calls[0][0].openTrack(track);
    expect(open).toHaveBeenCalledWith(30, track);

    render(30, true);
    render(30, true);
    expect(visits).toHaveBeenCalledTimes(200);
    expect(visits.mock.lastCall?.[0].pausedTrackProgress).toEqual({ trackId: 'first', percent: 15 });
    render(60, true);
    expect(visits.mock.lastCall?.[0].pausedTrackProgress?.percent).toBe(30);
    render(60);
    expect(visits.mock.lastCall?.[0].pausedTrackProgress).toBeNull();
    render(61, false, []);
    expect(visits.mock.lastCall?.[0].playback.recentTrackIds).toEqual([]);
  } finally {
    root.unmount();
  }
});
