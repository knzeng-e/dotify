import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { observeNextRoom, roomSoundRequests, type RoomSoundPhase } from './roomSound';
import './roomSound.css';

// Deliberately separate from the solo budgets. A remote track can be silent,
// and only the guest can judge when the host's music actually reached them.
export function RoomSoundProbe({ remote }: { remote: RefObject<HTMLAudioElement | null> }) {
  const request = useSyncExternalStore(roomSoundRequests.subscribe, roomSoundRequests.snapshot);
  const [phase, setPhase] = useState<RoomSoundPhase | 'saved' | 'copied' | 'muted' | 'blocked' | 'stale' | null>(null);
  const current = useRef<ReturnType<typeof observeNextRoom> | null>(null);
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => roomSoundRequests.cancel, []);
  useEffect(() => {
    setResult(null);
    if (!request) {
      setPhase(null);
      return;
    }
    const audio = remote.current;
    if (!audio || audio.srcObject || !globalThis.crypto?.randomUUID) {
      setPhase('interrupted');
      return;
    }
    const attempt = observeNextRoom(audio, setPhase);
    current.current = attempt;
    setPhase('armed');
    return () => {
      attempt.stop();
      current.current = null;
    };
  }, [remote, request]);
  if (!request || !phase) return null;
  function heard() {
    if (!request || !roomSoundRequests.isCurrent(request)) {
      current.current?.stop();
      setPhase('stale');
      return;
    }
    const ms = current.current?.confirm();
    if (!ms) {
      setPhase('muted');
      return;
    }
    setResult(
      JSON.stringify({
        schema: 'dotify-room-sound-v1',
        source: import.meta.env.VITE_E2E_ROOM_JOIN === 'true' ? 'fixture' : 'guest',
        id: crypto.randomUUID(),
        measurement: 'human-confirmed',
        candidate: request.candidate,
        profile: request.profile,
        ms
      })
    );
    setPhase('saved');
  }
  async function copy() {
    const snapshot = current.current;
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result);
      if (current.current === snapshot) setPhase('copied');
    } catch {
      if (current.current === snapshot) setPhase('blocked');
    }
  }
  return (
    <aside className='qa-room-clock' aria-label='Room sound sample'>
      {phase === 'armed' && <span>Join a room to start timing</span>}
      {phase === 'joining' && <span>Waiting for room audio</span>}
      {phase === 'interrupted' && <span>Leave the room and start a fresh sample.</span>}
      {phase === 'stale' && <span role='status'>The saved setup changed or is unavailable. Check it before starting a fresh sample.</span>}
      {(phase === 'playing' || phase === 'muted') && (
        <>
          {phase === 'muted' && <span>Check your sound first.</span>}
          <button type='button' onClick={heard}>
            I hear the room
          </button>
        </>
      )}
      {result && (
        <button type='button' onClick={() => void copy()}>
          {phase === 'copied' ? 'Copied' : 'Copy room timing'}
        </button>
      )}
      {phase === 'blocked' && <textarea readOnly aria-label='Room timing JSON' value={result ?? ''} />}
      <button type='button' onClick={roomSoundRequests.cancel}>
        {result ? 'Done' : 'Cancel sample'}
      </button>
    </aside>
  );
}
