import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { LoaderCircle, Volume2, VolumeX } from 'lucide-react';
import { PREVIEW_MS } from '../../shared/room-preview.mjs';
import { useCatalogContext, usePlaybackContext, useSessionContext } from '../app/providers';
import { listenToPreview, type PreviewResult } from '../features/rooms/listenToPreview';
import { listeningViewportBottom } from '../shared/ui/listeningViewport';

const feedback = {
  'audio-denied': { title: 'Preview permission needed', message: 'Allow live audio in the Polkadot app, then tap Preview again.' },
  'remote-denied': { title: 'Preview permission needed', message: 'Allow the room connection in the Polkadot app, then tap Preview again.' },
  busy: { title: 'Preview busy', message: 'Try again in a moment or join the room.' },
  unavailable: { title: 'Preview unavailable', message: 'You can still join the room to listen.' }
};

interface PreviewProps {
  roomId: string;
  previewId: string;
  offscreen: boolean;
  pauseSlides: () => void;
}

export function supportsRoomPreview() {
  return typeof globalThis.RTCPeerConnection === 'function' && typeof globalThis.AudioContext === 'function';
}

export function RoomPreviewButton({ roomId, previewId, offscreen, pauseSlides }: PreviewProps) {
  const { socketRef, roomIdRef, preparePreviewPermissions } = useSessionContext();
  const { localAudioRef } = useCatalogContext();
  const { playback } = usePlaybackContext();
  const [issue, setIssue] = useState<Exclude<PreviewResult, 'ended'> | null>(null);
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'playing'>('idle');
  const button = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const stop = useRef<((resume: boolean) => void) | null>(null);
  useEffect(() => () => stop.current?.(false), [roomId, previewId]);
  useEffect(() => {
    if (offscreen) stop.current?.(true);
  }, [offscreen]);
  useLayoutEffect(() => {
    if (!issue || !button.current || !status.current) return;
    // A Host answer can arrive after the visitor has scrolled past the room.
    const anchor = button.current.getBoundingClientRect();
    const page = getComputedStyle(document.documentElement);
    if (anchor.bottom <= (Number.parseFloat(page.scrollPaddingTop) || 0) || anchor.top >= innerHeight) return;
    const hidden = status.current.getBoundingClientRect().bottom - listeningViewportBottom();
    if (hidden > 0) window.scrollBy({ top: Math.ceil(hidden), behavior: 'instant' });
  }, [issue]);

  function toggle() {
    if (stop.current) return stop.current(true);
    const port = socketRef.current;
    if (!port?.connected || roomIdRef.current || document.hidden || offscreen) return;
    pauseSlides();
    setIssue(null);
    const solo = localAudioRef.current;
    const src = solo?.getAttribute('src');
    const wasPlaying = Boolean(src && solo && !solo.paused && !solo.ended);
    let mayResume = wasPlaying;
    if (wasPlaying) playback.setPlaying(false);
    setPhase('connecting');
    const interrupt = () => stop.current?.(false);
    const otherControl = (event: Event) => {
      if (event.target instanceof Element && !button.current?.contains(event.target) && event.target.closest('button, a, input, select')) interrupt();
    };
    const finish = (reason: PreviewResult) => {
      document.removeEventListener('visibilitychange', interrupt);
      document.removeEventListener('click', otherControl, true);
      window.removeEventListener('pagehide', interrupt);
      solo?.removeEventListener('play', interrupt);
      solo?.removeEventListener('emptied', interrupt);
      stop.current = null;
      setPhase('idle');
      if (
        mayResume &&
        !document.hidden &&
        !roomIdRef.current &&
        solo &&
        solo === localAudioRef.current &&
        solo.paused &&
        !solo.ended &&
        !solo.error &&
        solo.getAttribute('src') === src
      )
        playback.setPlaying(true);
      if (reason !== 'ended') setIssue(reason);
    };
    try {
      const close = listenToPreview({
        port,
        roomId,
        previewId,
        preparePermissions: preparePreviewPermissions,
        onPlaying: () => setPhase('playing'),
        onFinish: finish
      });
      stop.current = resume => {
        mayResume = wasPlaying && resume;
        close();
      };
      document.addEventListener('visibilitychange', interrupt);
      document.addEventListener('click', otherControl, true);
      window.addEventListener('pagehide', interrupt);
      solo?.addEventListener('play', interrupt);
      solo?.addEventListener('emptied', interrupt);
    } catch {
      finish('unavailable');
    }
  }

  const seconds = PREVIEW_MS / 1000;
  return (
    <>
      <button
        type='button'
        ref={button}
        className='room-listen-preview'
        onClick={toggle}
        data-preview={phase}
        aria-label={phase === 'playing' ? 'Stop preview' : phase === 'connecting' ? 'Cancel preview' : 'Preview room audio'}
        aria-description={`Hear up to ${seconds} seconds without joining. Your music pauses. A direct connection may reveal your IP address to the host.`}
      >
        {phase === 'connecting' ? <LoaderCircle size={18} className='spin' /> : phase === 'playing' ? <Volume2 size={18} /> : <VolumeX size={18} />}
        {phase === 'playing' ? 'Stop preview' : phase === 'connecting' ? 'Connecting' : `Preview · ${seconds}s`}
        {phase === 'playing' && <span aria-hidden='true' style={{ animationDuration: PREVIEW_MS + 'ms' }} />}
      </button>
      <span ref={status} role='status' aria-atomic='true' className={issue ? 'room-preview-feedback' : 'sr-only'}>
        {issue && (
          <>
            <strong>{feedback[issue].title}</strong> {feedback[issue].message}
          </>
        )}
      </span>
    </>
  );
}
