import { createContext, useContext, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import type { PlaybackValue } from './PlaybackProvider';

type LibraryPlayback = Pick<PlaybackValue, 'openTrack' | 'prepareLocalStream' | 'requestRoomExit' | 'exitConfirmedRoomForSwitch' | 'pausedTrackProgress'> & {
  playback: Pick<PlaybackValue['playback'], 'requestAutoplay' | 'recentTrackIds' | 'clearRecentPlays'> & { transport: { playing: boolean } };
};

const LibraryContext = createContext<LibraryPlayback | null>(null);

/** Discovery needs playback transitions, history and the visible pause marker.
 * Keep controls bound to the committed player without broadcasting its clock. */
export function LibraryPlaybackProvider({ value, children }: { value: LibraryPlayback; children: ReactNode }) {
  const committed = useRef(value);
  useLayoutEffect(() => {
    committed.current = value;
  }, [value]);

  const {
    recentTrackIds,
    transport: { playing }
  } = value.playback;
  const trackId = value.pausedTrackProgress?.trackId;
  const percent = value.pausedTrackProgress?.percent;
  const library = useMemo<LibraryPlayback>(
    () => ({
      playback: {
        transport: { playing },
        recentTrackIds,
        clearRecentPlays: () => committed.current.playback.clearRecentPlays(),
        requestAutoplay: () => committed.current.playback.requestAutoplay()
      },
      pausedTrackProgress: trackId !== undefined && percent !== undefined ? { trackId, percent } : null,
      openTrack: track => committed.current.openTrack(track),
      prepareLocalStream: () => committed.current.prepareLocalStream(),
      requestRoomExit: options => committed.current.requestRoomExit(options),
      exitConfirmedRoomForSwitch: () => committed.current.exitConfirmedRoomForSwitch()
    }),
    [playing, recentTrackIds, trackId, percent]
  );

  return <LibraryContext.Provider value={library}>{children}</LibraryContext.Provider>;
}

export function useLibraryPlayback() {
  const value = useContext(LibraryContext);
  if (!value) throw new Error('useLibraryPlayback must be used within a PlaybackProvider.');
  return value;
}
