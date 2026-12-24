import { PREVIEW_MS, PREVIEW_SETUP_MS } from '../../../shared/room-preview.mjs';
import type { ProductHostRoomPermissionResult } from '../productHost/productHost';
import { openPreviewPeer } from './previewPeer';
import type { RoomRealtimePort } from './roomRealtimePort';

export type PreviewResult = 'ended' | 'busy' | 'unavailable' | 'audio-denied' | 'remote-denied';
type PreviewInput = {
  roomId: string;
  previewId: string;
  port: RoomRealtimePort;
  preparePermissions: (signal: AbortSignal) => Promise<ProductHostRoomPermissionResult>;
  onPlaying: () => void;
  onFinish: (result: PreviewResult) => void;
};

/** Called inside the listener's tap. Own only the received remote track
 * and this short audio graph, never a catalog URL or the main player. */
export function listenToPreview({ roomId, previewId, port, preparePermissions, onPlaying, onFinish }: PreviewInput) {
  const context = new AudioContext();
  // Chromium can receive RTP without decoding any samples into Web Audio
  // until a media element consumes the stream. It never supplies a second output.
  const decoder = new Audio();
  decoder.muted = true;
  let closePeer: (() => void) | undefined;
  let remote: MediaStreamTrack | undefined;
  let playing = false;
  let done = false;
  const permission = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function finish(result: PreviewResult) {
    if (done) return;
    done = true;
    permission.abort();
    clearTimeout(timer);
    closePeer?.();
    decoder.pause();
    decoder.srcObject = null;
    remote?.stop();
    void context.close().catch(() => {});
    onFinish(result);
  }
  function receive(track: MediaStreamTrack) {
    if (done) return;
    remote = track;
    const stream = new MediaStream([track]);
    decoder.srcObject = stream;
    let decoding = false;
    const start = () => {
      if (done || !decoding || playing || context.state !== 'running' || track.muted || track.readyState !== 'live') return;
      try {
        const now = context.currentTime;
        const end = now + PREVIEW_MS / 1000;
        const gain = context.createGain();
        gain.gain
          .setValueAtTime(0, now)
          .linearRampToValueAtTime(1, now + 0.12)
          .setValueAtTime(1, end - 0.4)
          .linearRampToValueAtTime(0, end);
        context.createMediaStreamSource(stream).connect(gain).connect(context.destination);
        playing = true;
        clearTimeout(timer);
        timer = setTimeout(() => finish('ended'), PREVIEW_MS);
        onPlaying();
      } catch {
        finish('unavailable');
      }
    };
    track.onended = () => finish(playing ? 'ended' : 'unavailable');
    track.onunmute = start;
    context.onstatechange = start;
    void decoder
      .play()
      .then(() => {
        decoding = true;
        start();
      })
      .catch(() => finish('unavailable'));
  }

  // Activate audio in the tap itself. A visitor can take their time with the
  // Host prompt without reserving a peer or using the negotiation deadline.
  const audioReady = context.resume().catch(() => finish('unavailable'));
  void preparePermissions(permission.signal)
    .then(async result => {
      if (done) return;
      if (!result.ok) {
        if (result.denied === 'WebRtc') return finish('audio-denied');
        if (result.denied === 'Remote') return finish('remote-denied');
        return finish('unavailable');
      }
      timer = setTimeout(() => finish('unavailable'), PREVIEW_SETUP_MS);
      await audioReady;
      if (done || document.hidden) return finish('ended');
      if (!port.connected) return finish('unavailable');
      port.request('preview:start', { roomId, previewId }, { connectedOnly: true, timeoutMs: 5000 }, (error, reply) => {
        if (error || !reply?.ok) return finish(reply && !reply.ok && reply.code === 'BUSY' ? 'busy' : 'unavailable');
        if (done || document.hidden) {
          if (port.connected) port.emit('preview:end', { id: reply.id });
          return finish('ended');
        }
        try {
          closePeer = openPreviewPeer({ port, id: reply.id, receive, onEnd: finish });
        } catch {
          if (port.connected) port.emit('preview:end', { id: reply.id });
          finish('unavailable');
        }
      });
    })
    .catch(() => finish('unavailable'));
  return () => finish('ended');
}
