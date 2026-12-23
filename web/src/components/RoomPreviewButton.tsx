import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Volume2, VolumeX } from 'lucide-react';
import { PREVIEW_MS } from '../../shared/room-preview.mjs';
import { useCatalogContext, usePlaybackContext, useSessionContext, useUiFeedback } from '../app/providers';
import { listenToPreview } from '../features/rooms/listenToPreview';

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
  const { socketRef, roomIdRef } = useSessionContext();
  const { localAudioRef } = useCatalogContext();
  const { playback } = usePlaybackContext();
  const { pushNotice } = useUiFeedback();
  const [phase, setPhase] = useState<'idle' | 'connecting' | 'playing'>('idle');
  const button = useRef<HTMLButtonElement>(null);
  const stop = useRef<((resume: boolean) => void) | null>(null);
  useEffect(() => () => stop.current?.(false), [roomId, previewId]);
  useEffect(() => {
    if (offscreen) stop.current?.(true);
  }, [offscreen]);

  function toggle() {
    if (stop.current) return stop.current(true);
    const port = socketRef.current;
    if (!port?.connected || roomIdRef.current || document.hidden || offscreen) return;
    pauseSlides();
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
    const finish = (reason: 'ended' | 'unavailable' | 'busy') => {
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
      if (reason !== 'ended')
        pushNotice({
          tone: 'info',
          title: reason === 'busy' ? 'Preview busy' : 'Preview unavailable',
          message: reason === 'busy' ? 'Try again in a moment or join the room.' : 'You can still join the room to listen.'
        });
    };
    try {
      const close = listenToPreview({ port, roomId, previewId, onPlaying: () => setPhase('playing'), onFinish: finish });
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
  );
}
