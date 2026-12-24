import { useEffect, useState, type RefObject } from 'react';
import { PREVIEW_PEERS } from '../../../shared/room-preview.mjs';
import type { RoomRealtimePort } from './roomRealtimePort';
import { openPreviewPeer } from './previewPeer';

interface HostInput {
  roomId: string;
  port: RoomRealtimePort | null;
  visible: boolean;
  trackHash: string;
  generation: number;
  audioRef: RefObject<HTMLAudioElement>;
  source: (roomId: string, hash: string) => MediaStreamTrack | null;
}

const options = { timeoutMs: 5000, connectedOnly: true };

/** Consent is per room and audience, never a device or wallet preference. */
export function useRoomPreviewHost({ roomId, port, visible, trackHash, generation, audioRef, source }: HostInput) {
  const [allowedRoom, allow] = useState('');
  const [status, setStatus] = useState<'waiting' | 'sharing' | 'unavailable'>('waiting');
  const [count, setCount] = useState(0);
  const enabled = Boolean(roomId && allowedRoom === roomId);

  // A later room must never inherit consent, even if the code is reused.
  useEffect(() => {
    allow(current => (current === roomId ? current : ''));
  }, [roomId]);

  useEffect(() => {
    setStatus('waiting');
    setCount(0);
    const audio = audioRef.current;
    if (!enabled || !visible || !audio || !port?.connected || !trackHash) return;
    const peers = new Map<string, () => void>();
    let active = true;
    let revision = 0;
    let publishing = false;
    let previewId: string | null = null;
    let shared: MediaStreamTrack | null = null;
    const withdraw = () => {
      if (!publishing) return;
      revision++;
      publishing = false;
      shared = null;
      previewId = null;
      for (const close of peers.values()) close();
      peers.clear();
      if (port.connected) port.request('preview:publish', { roomId, trackHash: null }, options, () => {});
      if (active) setStatus('waiting');
    };
    const update = () => {
      const capture = !document.hidden && port.connected ? source(roomId, trackHash) : null;
      if (capture === shared) return;
      withdraw();
      if (!active || !capture) return;
      shared = capture;
      publishing = true;
      const operation = ++revision;
      port.request('preview:publish', { roomId, trackHash }, options, (error, reply) => {
        if (!active || revision !== operation) return;
        if (error || !reply?.ok || !reply.previewId) {
          withdraw();
          setStatus('unavailable');
          return;
        }
        previewId = reply.previewId;
        setStatus('sharing');
      });
    };
    const request = (message: { id: string; previewId: string }) => {
      const capture = source(roomId, trackHash);
      if (
        !active ||
        !capture ||
        capture !== shared ||
        !previewId ||
        previewId !== message.previewId ||
        document.hidden ||
        peers.size >= PREVIEW_PEERS ||
        peers.has(message.id)
      ) {
        if (port.connected) port.emit('preview:end', { id: message.id });
        return;
      }
      try {
        let ended = false;
        const close = openPreviewPeer({
          id: message.id,
          port,
          source: capture,
          onEnd: () => {
            ended = true;
            peers.delete(message.id);
            if (active) setCount(peers.size);
          }
        });
        if (!ended) peers.set(message.id, close);
        setCount(peers.size);
      } catch {
        if (port.connected) port.emit('preview:end', { id: message.id });
        withdraw();
        setStatus('unavailable');
      }
    };
    port.on('preview:request', request);
    port.on('disconnect', withdraw);
    audio.addEventListener('playing', update);
    const stops = ['pause', 'ended', 'emptied', 'error', 'waiting'];
    for (const event of stops) audio.addEventListener(event, withdraw);
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pagehide', withdraw);
    window.addEventListener('pageshow', update);
    update();
    return () => {
      active = false;
      port.off('preview:request', request);
      port.off('disconnect', withdraw);
      audio.removeEventListener('playing', update);
      for (const event of stops) audio.removeEventListener(event, withdraw);
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', withdraw);
      window.removeEventListener('pageshow', update);
      withdraw();
    };
  }, [enabled, visible, roomId, port, trackHash, generation, audioRef, source]);
  return { enabled, allow, status, count, setEnabled: (value: boolean) => allow(value ? roomId : '') };
}
