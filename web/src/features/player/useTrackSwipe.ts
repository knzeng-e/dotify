import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import type { PlaybackControls } from '../../hooks/usePlayback';

const threshold = 48;
type Gesture = { id: number; x: number; y: number; dragging: boolean; element: HTMLDivElement };

function clearFeedback(active: Gesture | null) {
  if (!active) return;
  active.element.style.removeProperty('--track-offset');
  delete active.element.dataset.dragTrack;
}

function onControl(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('button:not(.player-dock-meta, .player-dock-art), a, input, [role="slider"]');
}

/** The cover and compact player share the ordinary transport. A release
 * commits at most one change. Moving the pointer never prepares a track. */
export function useTrackSwipe({ canSkip, skip }: PlaybackControls, identity: string) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const blockClick = useRef(false);
  const wheel = useRef({ time: -Infinity, distance: 0, consumed: false });
  const enabled = canSkip && Boolean(identity);

  function cancel() {
    clearFeedback(gesture.current);
    gesture.current = null;
  }

  useLayoutEffect(() => cancel, [identity, enabled]);

  // Keep the consumed flag through a track change. Trackpad momentum can
  // outlive the cover, especially when decoding the next track is fast.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!enabled || !element) return;
    function scroll(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || event.shiftKey || onControl(event.target) || gesture.current) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY) * 2) return;
      event.preventDefault();
      const now = event.timeStamp;
      const burst = wheel.current;
      if (now - burst.time > 240) {
        burst.consumed = false;
        burst.distance = 0;
      }
      burst.time = now;
      if (burst.consumed) return;
      burst.distance += event.deltaX * (event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : 100);
      if (Math.abs(burst.distance) >= 80) {
        burst.consumed = true;
        skip(burst.distance > 0 ? 'next' : 'previous', 'swipe');
      }
    }
    element.addEventListener('wheel', scroll, { passive: false });
    return () => element.removeEventListener('wheel', scroll);
  }, [enabled, identity, skip]);

  return {
    ref,
    'data-track-swipe': enabled || undefined,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!event.isPrimary) return cancel();
      blockClick.current = false;
      if (!enabled || event.button !== 0 || onControl(event.target) || event.ctrlKey || event.metaKey) return;
      if (event.clientX < 20 || event.clientX > window.innerWidth - 20) return;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, element: event.currentTarget };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const active = gesture.current;
      if (!active || event.pointerId !== active.id) return;
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      if (!active.dragging) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) <= 2 * Math.abs(dy)) return cancel();
        active.dragging = true;
        blockClick.current = true;
        active.element.setPointerCapture(active.id);
      }
      active.element.dataset.dragTrack = Math.abs(dx) < threshold ? 'moving' : dx < 0 ? 'next' : 'previous';
      active.element.style.setProperty('--track-offset', Math.max(-22, Math.min(22, dx * 0.25)) + 'px');
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const active = gesture.current;
      if (!active || event.pointerId !== active.id) return;
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      cancel();
      if (enabled && Math.abs(dx) >= threshold && Math.abs(dx) > 2 * Math.abs(dy)) {
        blockClick.current = true;
        skip(dx < 0 ? 'next' : 'previous', 'swipe');
      }
    },
    onPointerCancel: cancel,
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (event.target === event.currentTarget) cancel();
    },
    onPointerLeave(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType === 'mouse' && !gesture.current?.dragging) cancel();
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (!event.detail || !blockClick.current) return;
      blockClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };
}
