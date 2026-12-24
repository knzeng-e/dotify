import { useEffect, useRef, useState, type KeyboardEvent, type RefObject, type PointerEvent, type TouchEvent } from 'react';
import type { LiveRoom } from './roomDiscoveryPresentation';
import { revealAbovePlayer } from '../../shared/ui/listeningViewport';

export const ROOM_SLIDE_MS = 8500;

export function useRoomSlides(rooms: LiveRoom[], section: RefObject<HTMLElement>, blocked = false) {
  const available = rooms.filter(room => !room.unavailable);
  const [selected, select] = useState('');
  const [paused, pause] = useState(false);
  const [hovering, hover] = useState(false);
  const [hidden, hide] = useState(document.hidden);
  const [offscreen, outside] = useState(false);
  const swiped = useRef(false);
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const touch = useRef<{ x: number; y: number; roomId: string } | null>(null);
  const index = Math.max(
    0,
    available.findIndex(room => room.roomId === selected)
  );
  const featured = available[index];
  // Pin the first real choice too, even if a refresh changes listing order.
  if ((featured?.roomId ?? '') !== selected) select(featured?.roomId ?? '');
  const multiple = available.length > 1;
  const rotating = multiple && !paused && !reduced && !hovering && !hidden && !blocked && !offscreen;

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

  useEffect(() => {
    if (!section.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => outside(!entry.isIntersecting));
    observer.observe(section.current);
    return () => observer.disconnect();
  }, [section]);

  // Only the animated segment can advance the invitation. Presence and order
  // updates keep its identity. Backgrounding and hovering freeze its progress.
  function advance(roomId: string) {
    if (rotating && !document.hidden && featured.roomId === roomId) select(available[(index + 1) % available.length].roomId);
  }

  function move(direction: number) {
    if (!multiple) return;
    pause(true);
    select(available[(index + direction + available.length) % available.length].roomId);
  }
  return {
    featured,
    rotating,
    advance,
    ids: available.map(room => room.roomId),
    index,
    count: available.length,
    multiple,
    offscreen,
    paused,
    pause,
    toggleRotation: () => {
      // An explicit Resume also releases the temporary mouse hover pause.
      // Otherwise a desktop click would appear to do nothing until mouseout.
      if (paused) hover(false);
      pause(!paused);
    },
    reduced,
    move,
    onArrow: (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      move(event.key === 'ArrowLeft' ? -1 : 1);
    },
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
        swiped.current = false;
        if (featured && e.target instanceof Element && !e.target.closest('[data-rotation]')) pause(true);
      },
      onFocusCapture: (e: React.FocusEvent) => {
        const target = e.target;
        const keyboard = target.matches(':focus-visible');
        if (featured && (keyboard || !target.closest('[data-rotation]'))) pause(true);
        // Native Tab scrolling can leave the focused action behind the dock.
        // Let it finish first, and never follow a focus that moved elsewhere.
        if (keyboard && target instanceof HTMLButtonElement) {
          requestAnimationFrame(() => {
            if (document.activeElement === target) revealAbovePlayer(target);
          });
        }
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
        if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) {
          swiped.current = true;
          move(dx > 0 ? -1 : 1);
        }
      },
      onClickCapture: (event: React.MouseEvent) => {
        if (event.detail && swiped.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      }
    }
  };
}
