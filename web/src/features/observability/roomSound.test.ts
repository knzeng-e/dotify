import { describe, it, expect, vi } from 'vitest';
import { observeNextRoom } from './roomSound';
import type { RoomQualityPhase } from '../rooms/roomQualityTelemetry';

function begin() {
  const events = new EventTarget();
  const track = { enabled: true, muted: false, readyState: 'live' };
  const audio = Object.assign(new EventTarget(), {
    paused: false,
    muted: false,
    volume: 1,
    readyState: 2,
    srcObject: { getAudioTracks: () => [track] }
  }) as unknown as HTMLAudioElement;
  const update = vi.fn();
  let time = 0;
  const observer = observeNextRoom(audio, update, () => (time += 10), events);
  const emit = (phase: RoomQualityPhase, roomId = 'SALA') =>
    events.dispatchEvent(new CustomEvent('dotify:room-quality', { detail: { role: 'listener', roomId, phase, peerId: 'private' } }));
  emit('room-join-started');
  emit('room-joined');
  emit('remote-track');
  return { emit, observer, update, audio, track };
}

describe('QA confirmation of audible guest sound', () => {
  it('correlates one route and one output and stops observing on the first human confirmation', () => {
    const { emit, observer, update, audio, track } = begin();
    expect(observer.confirm()).toBeNull();
    audio.dispatchEvent(new Event('playing'));
    expect(observer.confirm()).toBeNull();
    emit('remote-audio-cued');
    expect(update).toHaveBeenLastCalledWith('playing');
    track.muted = true;
    expect(observer.confirm()).toBeNull();
    track.muted = false;
    audio.volume = 0;
    expect(observer.confirm()).toBeNull();
    audio.volume = 1;
    expect(observer.confirm()).toEqual({ joined: 10, playing: 20, heard: 50 });
    expect(observer.confirm()).toBeNull();
    emit('room-closed');
    expect(update).toHaveBeenCalledTimes(2);
  });
  it.each(['room-join-started', 'room-rejoined', 'retry-requested', 'connection-timeout', 'peer-disconnected', 'room-closed', 'remote-track'] as const)(
    'rejects %s after the first track',
    phase => {
      const { emit, observer, update, audio } = begin();
      emit('remote-audio-cued');
      audio.dispatchEvent(new Event('playing'));
      emit(phase);
      expect(observer.confirm()).toBeNull();
      expect(update).toHaveBeenLastCalledWith('interrupted');
    }
  );
  it('cannot attach a new room or audio object to the earlier join', () => {
    const { emit, observer, update, audio } = begin();
    emit('remote-audio-cued', 'OTHER');
    audio.dispatchEvent(new Event('playing'));
    expect(update).toHaveBeenLastCalledWith('interrupted');
    expect(observer.confirm()).toBeNull();
    const another = begin();
    another.emit('remote-audio-cued');
    another.audio.dispatchEvent(new Event('playing'));
    another.audio.srcObject = null;
    expect(another.observer.confirm()).toBeNull();
    another.observer.stop();
  });
});
