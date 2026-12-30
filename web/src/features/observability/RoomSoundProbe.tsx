import { useEffect, useRef, useState, type RefObject } from 'react';
import { readFirstSoundEvidenceDraft } from '../catalog/firstSoundEvidence';
import { observeNextRoom, roomSoundRequests, type RoomSoundPhase } from './roomSound';
import './roomSound.css';

// Deliberately separate from the solo budgets. A remote track can be silent,
// and only the guest can judge when the host's music actually reached them.
export function RoomSoundProbe({ remote }: { remote: RefObject<HTMLAudioElement | null> }) {
  const [phase, setPhase] = useState<RoomSoundPhase | 'saved' | 'copied' | 'muted' | 'blocked' | null>(null);
  const current = useRef<{ stop: () => void; confirm: () => string | null } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  function close() {
    current.current?.stop();
    current.current = null;
    setResult(null);
    setPhase(null);
  }
  useEffect(() => {
    function arm() {
      close();
      const draft = readFirstSoundEvidenceDraft();
      const audio = remote.current;
      if (!draft?.profile || draft.activeAttempt || !audio || audio.srcObject || !globalThis.crypto?.randomUUID) {
        setPhase('interrupted');
        return;
      }
      const { candidate, profile } = draft;
      const attempt = observeNextRoom(audio, setPhase);
      current.current = {
        stop: attempt.stop,
        confirm() {
          const ms = attempt.confirm();
          if (!ms) return null;
          return JSON.stringify({
            schema: 'dotify-room-sound-v1',
            source: import.meta.env.VITE_E2E_ROOM_JOIN === 'true' ? 'fixture' : 'guest',
            id: crypto.randomUUID(),
            measurement: 'human-confirmed',
            candidate,
            profile,
            ms
          });
        }
      };
      setPhase('armed');
    }
    roomSoundRequests.addEventListener('arm', arm);
    return () => {
      roomSoundRequests.removeEventListener('arm', arm);
      current.current?.stop();
    };
  }, [remote]);
  if (!phase) return null;
  function heard() {
    const sample = current.current?.confirm() ?? null;
    setResult(sample);
    setPhase(sample ? 'saved' : 'muted');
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
      <button type='button' onClick={close}>
        {result ? 'Done' : 'Cancel sample'}
      </button>
    </aside>
  );
}
