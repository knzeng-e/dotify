import { useEffect, useRef, useState, type PointerEvent, type TouchEvent } from 'react';
import type { LiveRoom } from './roomDiscoveryPresentation';

export const ROOM_SLIDE_MS = 8500;

export function useRoomSlides(rooms: LiveRoom[]) {
  const available = rooms.filter(room => !room.unavailable);
  const [selected, select] = useState('');
  const [paused, pause] = useState(false);
  const [hovering, hover] = useState(false);
  const [hidden, hide] = useState(document.hidden);
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const touch = useRef<{ x: number; y: number; roomId: string } | null>(null);
  const index = Math.max(
    0,
    available.findIndex(room => room.roomId === selected)
  );
  const featured = available[index];
  // Pin the first real choice too, even if a refresh changes listing order.
  if ((featured?.roomId ?? '') !== selected) select(featured?.roomId ?? '');
  const nextId = available[index + 1]?.roomId ?? available[0]?.roomId;
  const multiple = available.length > 1;

  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => reduce(media.matches);
    const visibility = () => hide(document.hidden);
    media.addEventListener('change', motion);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      media.removeEventListener('change', motion);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  // Presence updates replace summary objects. Only identity changes reset the clock.
  useEffect(() => {
    if (!multiple || paused || reduced || hovering || hidden) return;
    const timer = setTimeout(() => select(nextId), ROOM_SLIDE_MS);
    return () => clearTimeout(timer);
  }, [featured?.roomId, nextId, multiple, paused, reduced, hovering, hidden]);

  function move(direction: number) {
    if (!multiple) return;
    pause(true);
    select(available[(index + direction + available.length) % available.length].roomId);
  }
  return {
    featured,
    index,
    count: available.length,
    multiple,
    paused,
    pause,
    reduced,
    move,
    handlers: {
      onPointerEnter: (e: PointerEvent) => hover(e.pointerType === 'mouse'),
      onPointerLeave: () => hover(false),
      onTouchCancel: () => {
        touch.current = null;
      },
      // A finger can hold a target for longer than a whole rotation. Touch
      // focus is often assigned only at release, too late to stop the timer.
      // Pin even a lone invitation. Another can appear after focus.
      onPointerDownCapture: (e: PointerEvent) => {
        if (featured && e.target instanceof Element && !e.target.closest('[data-rotation]')) pause(true);
      },
      onFocusCapture: (e: React.FocusEvent) => {
        if (featured && (e.target.matches(':focus-visible') || !e.target.closest('[data-rotation]'))) pause(true);
      },
      onTouchStart: (e: TouchEvent) => {
        touch.current = multiple && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, roomId: featured.roomId } : null;
      },
      onTouchEnd: (e: TouchEvent) => {
        const start = touch.current;
        touch.current = null;
        if (!start || start.roomId !== featured?.roomId || !e.changedTouches.length) return;
        const dx = e.changedTouches[0].clientX - start.x;
        const dy = e.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) move(dx > 0 ? -1 : 1);
      }
    }
  };
}
