import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { observeNextRoom, roomSoundRequests } from './roomSound';
import {
  beginFirstSoundAttempt,
  bindFirstSoundCandidate,
  bindFirstSoundTestProfile,
  clearFirstSoundEvidence,
  readFirstSoundEvidenceDraft
} from '../catalog/firstSoundEvidence';
import type { RoomQualityPhase } from '../rooms/roomQualityTelemetry';

describe('page-local ownership of the room sound marker', () => {
  const context = { buildSha: 'a'.repeat(40), buildConfigDigest: 'b'.repeat(64), buildClean: true, productAppVersion: null };
  const profile = { surface: 'standalone-chrome', device: 'laptop', os: 'macos', browser: 'chrome', connection: 'wifi', productHostVersion: null } as const;

  beforeEach(() => {
    const values = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key)
      }
    });
    bindFirstSoundCandidate(context, '');
    bindFirstSoundTestProfile(profile);
  });
  afterEach(() => {
    roomSoundRequests.cancel();
    clearFirstSoundEvidence();
    vi.unstubAllGlobals();
  });

  it('rejects a second arm, releases on cancel and never reuses a cancelled request', () => {
    const draft = readFirstSoundEvidenceDraft();
    const listener = vi.fn();
    const unsubscribe = roomSoundRequests.subscribe(listener);
    expect(roomSoundRequests.arm(draft)).toBe(true);
    const first = roomSoundRequests.snapshot()!;
    expect(first).toEqual({ candidate: draft?.candidate, profile });
    expect(roomSoundRequests.isCurrent(first)).toBe(true);
    expect(roomSoundRequests.arm(draft)).toBe(false);
    expect(roomSoundRequests.snapshot()).toBe(first);
    expect(readFirstSoundEvidenceDraft()).toEqual(draft);
    roomSoundRequests.cancel();
    expect(roomSoundRequests.snapshot()).toBeNull();
    unsubscribe();
    expect(roomSoundRequests.arm(draft)).toBe(true);
    expect(roomSoundRequests.isCurrent(first)).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it.each(['reset', 'profile', 'candidate', 'solo'] as const)('rejects stale setup and confirmation after an external %s change', change => {
    const draft = readFirstSoundEvidenceDraft();
    expect(roomSoundRequests.arm(draft)).toBe(true);
    const first = roomSoundRequests.snapshot()!;
    if (change === 'reset') clearFirstSoundEvidence();
    if (change === 'profile') bindFirstSoundTestProfile({ ...profile, connection: 'mobile' });
    if (change === 'candidate') {
      bindFirstSoundCandidate({ ...context, buildSha: 'c'.repeat(40) }, '');
      bindFirstSoundTestProfile(profile);
    }
    if (change === 'solo') beginFirstSoundAttempt(profile.surface, 'free', 'cold', 'ordinary-playback');
    expect(roomSoundRequests.isCurrent(first)).toBe(false);
    roomSoundRequests.cancel();
    expect(roomSoundRequests.arm(draft)).toBe(false);
  });
});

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
