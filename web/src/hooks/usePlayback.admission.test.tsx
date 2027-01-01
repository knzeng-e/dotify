import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { publishHostAudioStartupMetric } from '../features/catalog/audioStartupTelemetry';
import type { Mode } from '../shared/types';
import { usePlayback, type PlaybackControls } from './usePlayback';

vi.mock('../features/catalog/audioStartupTelemetry', () => ({ publishHostAudioStartupMetric: vi.fn() }));

function mediaElement() {
  const media = {
    src: 'blob:solo',
    paused: true,
    currentTime: 0,
    duration: 60,
    readyState: 0,
    volume: 1,
    play: vi.fn(async () => {
      media.paused = false;
    }),
    pause: vi.fn(() => {
      media.paused = true;
    })
  };
  return media;
}

let root: Root;
let playback: PlaybackControls;
let solo: ReturnType<typeof mediaElement>;
const local = { current: null as HTMLAudioElement | null };
const remote = { current: null as HTMLAudioElement | null };
const settled = vi.fn();
const emit = vi.fn();
const sample = { playing: true, currentTime: 9, duration: 120, updatedAt: 0 };

function Probe({ mode }: { mode: Mode }) {
  const controls = usePlayback({
    mode,
    roomId: mode === 'listener' ? 'ROOM23' : '',
    localAudioRef: local,
    remoteAudioRef: remote,
    audioSource: solo.src,
    audioSourceGeneration: 1,
    audioStartupAttemptId: 'selection:1',
    trackSelectionPending: solo.readyState === 0,
    audioSourcePending: false,
    onHostMediaSettled: settled,
    remoteReady: mode === 'listener',
    remoteStreamVersion: 1,
    localStreamReady: false,
    playerState: mode === 'listener' ? sample : null,
    catalogTracks: [],
    selectedTrackId: 'solo',
    lineup: [],
    onLineupChange: vi.fn(),
    onOpenTrack: vi.fn(),
    onEmitPlayerState: emit
  });
  useLayoutEffect(() => {
    playback = controls;
  });
  return null;
}

function render(mode: Mode) {
  act(() => root.render(<Probe mode={mode} />));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1, HAVE_FUTURE_DATA: 3 });
  const ownerDocument = new EventTarget();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { document: ownerDocument, HTMLIFrameElement: class {}, setInterval, clearInterval }));
  const container = Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument });
  root = createRoot(container as unknown as HTMLElement);
  solo = mediaElement();
  local.current = solo as unknown as HTMLAudioElement;
  remote.current = mediaElement() as unknown as HTMLAudioElement;
  render('host');
  playback.requestAutoplay();
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('disarms a paused solo source on admission before its metadata arrives and keeps it paused after leaving', async () => {
  expect(solo.paused).toBe(true);
  act(() => playback.toggleRepeat());
  render('listener');
  solo.readyState = 4;
  await act(async () => {
    playback.handleHostLoadedMetadata(local.current!);
    playback.handleHostCanPlay(local.current!);
  });
  expect(solo.play).not.toHaveBeenCalled();
  expect(playback.handleHostError(local.current!)).toBe(false);
  expect(settled).toHaveBeenCalledExactlyOnceWith(solo.src, true, 'selection:1');
  expect(publishHostAudioStartupMetric).toHaveBeenCalledWith(expect.objectContaining({ terminalReason: 'selection-interrupted' }));
  expect(playback.getActiveAudio()).toBe(remote.current);
  expect(playback.transport).toMatchObject({ playing: true, duration: 120 });
  render('host');
  await act(async () => {
    playback.handleHostLoadedMetadata(local.current!);
    playback.handleEnded(local.current!);
  });
  expect(solo.play).not.toHaveBeenCalled();
  await act(async () => playback.togglePlay());
  expect(solo.paused).toBe(false);
});

it('clears a solo autoplay error on admission and preserves the room error across a late local source change', async () => {
  solo.play.mockRejectedValueOnce(new Error('Autoplay blocked'));
  solo.readyState = 4;
  await act(async () => playback.handleHostLoadedMetadata(local.current!));
  expect(playback.status).toBe('autoplay-blocked');
  render('listener');
  expect(playback.status).toBe('playing');
  act(() => playback.markNoAudio());
  solo.src = 'blob:replacement';
  render('listener');
  expect(playback.status).toBe('no-audio');
});

it('keeps solo autoplay and controls when a refused invitation leaves the mode unchanged', async () => {
  render('host');
  solo.readyState = 4;
  await act(async () => playback.handleHostLoadedMetadata(local.current!));
  expect(solo.play).toHaveBeenCalledOnce();
  expect(solo.paused).toBe(false);
  await act(async () => playback.togglePlay());
  expect(solo.paused).toBe(true);
  expect(settled).not.toHaveBeenCalled();
});

it('silences a delayed solo Play completion without publishing it over the room clock', async () => {
  let finish!: () => void;
  solo.play.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = () => {
          solo.paused = false;
          resolve();
        };
      })
  );
  let pending!: Promise<void>;
  act(() => {
    pending = playback.togglePlay();
  });
  render('listener');
  await act(async () => {
    finish();
    await pending;
  });
  expect(solo.paused).toBe(true);
  expect(emit).not.toHaveBeenCalled();
  expect(playback.status).toBe('playing');
});

it('rejects late native playing events and ignores a repeat rejection after admission', async () => {
  let rejectPlay!: () => void;
  solo.play.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        rejectPlay = () => reject(new Error('Interrupted'));
      })
  );
  act(() => playback.toggleRepeat());
  act(() => playback.handleEnded(local.current!));
  render('listener');
  solo.paused = false;
  await act(async () => {
    playback.handleHostPlaying(local.current!);
    rejectPlay();
  });
  expect(solo.paused).toBe(true);
  expect(playback.recentTrackIds).toEqual([]);
  expect(playback.status).toBe('playing');
});
