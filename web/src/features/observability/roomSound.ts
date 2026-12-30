import type { RoomQualityMetric } from '../rooms/roomQualityTelemetry';

export type RoomSoundPhase = 'armed' | 'joining' | 'playing' | 'interrupted';
export const roomSoundRequests = new EventTarget();

export function observeNextRoom(audio: HTMLAudioElement, update: (state: RoomSoundPhase) => void, now = () => performance.now(), target: EventTarget = window) {
  // The room code is held only to correlate the incoming stream in this
  // document. Do not retain events, RTC stats, host, track or peer identifiers.
  let room: string | undefined;
  let attached: MediaStream | null = null;
  let began = 0;
  let joined: number | null = null;
  let playing: number | null = null;
  let cued = false;
  let phase: RoomSoundPhase = 'armed';
  const elapsed = () => Math.round(now() - began);
  const transition = (next: RoomSoundPhase) => {
    phase = next;
    update(next);
  };
  function stop() {
    target.removeEventListener('dotify:room-quality', event);
    audio.removeEventListener('playing', onPlaying);
    audio.removeEventListener('emptied', onEmptied);
    audio.removeEventListener('error', interrupt);
    clearTimeout(deadline);
    room = undefined;
    attached = null;
  }
  function interrupt() {
    stop();
    transition('interrupted');
  }
  function onEmptied() {
    if (attached && audio.srcObject !== attached) interrupt();
  }
  function onPlaying() {
    if (attached && audio.srcObject === attached && playing === null) {
      playing = elapsed();
      if (cued) transition('playing');
    }
  }
  function event(raw: Event) {
    const metric = (raw as CustomEvent<RoomQualityMetric>).detail;
    if (metric?.role !== 'listener') return;
    if (metric.phase === 'room-join-started') {
      if (phase !== 'armed' || !metric.roomId || metric.detail === 'socket-reconnect') return interrupt();
      began = now();
      room = metric.roomId;
      transition('joining');
      return;
    }
    if (!room) return;
    if (
      metric.roomId !== room ||
      ['room-rejoined', 'retry-requested', 'connection-timeout', 'peer-disconnected', 'peer-failed', 'room-closed', 'host-reconnecting'].includes(metric.phase)
    )
      return interrupt();
    if (metric.phase === 'room-joined') {
      if (joined !== null) return interrupt();
      joined = elapsed();
    }
    if (metric.phase === 'remote-track') {
      if (joined === null || attached || !audio.srcObject || !('getAudioTracks' in audio.srcObject)) return interrupt();
      attached = audio.srcObject;
    }
    if (metric.phase === 'remote-audio-cued' && attached && !cued) {
      cued = true;
      if (playing !== null) transition('playing');
    }
  }
  const deadline = setTimeout(interrupt, 120_000);
  target.addEventListener('dotify:room-quality', event);
  audio.addEventListener('playing', onPlaying);
  audio.addEventListener('emptied', onEmptied);
  audio.addEventListener('error', interrupt);
  return {
    stop,
    confirm() {
      if (phase !== 'playing' || !attached || audio.srcObject !== attached || joined === null || playing === null) return null;
      const heard = elapsed();
      if (
        audio.paused ||
        audio.muted ||
        audio.volume <= 0 ||
        audio.readyState < 2 ||
        !attached.getAudioTracks().some(t => t.enabled && !t.muted && t.readyState === 'live') ||
        !Number.isSafeInteger(heard) ||
        !Number.isSafeInteger(joined) ||
        !Number.isSafeInteger(playing) ||
        joined < 0 ||
        playing < joined ||
        heard < playing ||
        heard > 120_000
      )
        return null;
      stop();
      return { joined, playing, heard };
    }
  };
}
