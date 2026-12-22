import { useEffect, useRef, type RefObject } from 'react';
import type { useSessionContext } from '../../app/providers';

type Presence = Pick<
  ReturnType<typeof useSessionContext>,
  'roomId' | 'mode' | 'socketStatus' | 'listeners' | 'listenerCount' | 'roomActivity' | 'hostPeersRef'
>;

// Only the host can observe an empty room become a connected pair. A resumed
// listener can receive a fresh socket id without a new arrival announcement.
export function useRoomArrival(
  shell: RefObject<HTMLElement>,
  visible: boolean,
  { roomId, mode, socketStatus, listeners, listenerCount, roomActivity, hostPeersRef }: Presence
) {
  const visit = useRef<{ roomId: string; phase: 'alone' | 'waiting' | 'done'; peer?: string }>();
  const listener = listeners.length === 1 ? listeners[0] : null;
  const empty = listenerCount === 0 && listeners.length === 0;
  const peerId = listener?.id;
  const status = listener?.status;
  const joined = roomActivity.some(event => event.kind === 'joined' || event.kind === 'artist-joined');
  useEffect(() => {
    const online = socketStatus === 'online' && mode === 'host' && !!roomId;
    if (visit.current?.roomId !== roomId) {
      visit.current = { roomId, phase: online && !joined && empty ? 'alone' : 'done' };
    }
    const state = visit.current;
    if (state.phase === 'done') return;
    if (online && state.phase === 'alone' && empty && !joined) return;
    if (!online || !visible || !peerId || listenerCount !== 1 || status === 'disconnected' || (state.peer && state.peer !== peerId)) {
      state.phase = 'done';
      return;
    }
    state.peer = peerId;
    state.phase = 'waiting';
    if (!joined || status !== 'connected') return;
    state.phase = 'done';
    if (hostPeersRef.current?.get(peerId)?.connectionState !== 'connected' || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cover = shell.current?.querySelector<HTMLImageElement>('.player-stage .cover img');
    const light = shell.current?.querySelector<HTMLElement>('.arrival-light');
    if (!cover?.complete || !cover.naturalWidth || !light?.animate) return;
    const art = cover.getBoundingClientRect();
    const dot = light.getBoundingClientRect();
    if (!art.width || !dot.width) return;
    const compact = art.width < 160;
    const x = art.left + art.width / 2 - dot.left;
    const y = art.top - dot.top;
    const glint = light.animate(
      [
        { transform: compact ? 'scale(1)' : `translate(${x}px, ${y}px)`, opacity: 0 },
        { opacity: 1, offset: 0.23 },
        { transform: 'scale(1.5)', opacity: 0.95, offset: 0.85 },
        { transform: 'scale(1)', opacity: 0 }
      ],
      { duration: compact ? 500 : 850, easing: 'ease-in-out' }
    );
    const highlight = compact ? cover.animate([{ opacity: 1 }, { opacity: 0.8 }, { opacity: 1 }], 500) : undefined;
    return () => {
      glint.cancel();
      highlight?.cancel();
    };
  }, [shell, visible, roomId, mode, socketStatus, listenerCount, empty, peerId, status, joined, hostPeersRef]);
}
