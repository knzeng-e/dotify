import { useRef, useState, type PointerEvent } from 'react';
import { horizontalIntent } from '../../shared/ui/horizontalDrag';

const replyDistance = 52;

/** A touch shortcut only: vertical scrolling, zoom and the visible action button stay available. */
export function useSwipeReply(onReply: () => void) {
  const gesture = useRef<{ id: number; x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  function cancel() {
    gesture.current = null;
    setOffset(0);
  }
  return {
    offset,
    replyReady: offset >= replyDistance,
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary) {
        cancel();
        return;
      }
      if (event.pointerType !== 'touch' || event.clientX < 24 || (event.target as Element).closest('button, a, input, summary')) return;
      gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const intent = horizontalIntent(dx, event.clientY - start.y);
      if (dx < -10 || intent === 'scroll') return cancel();
      if (intent !== 'horizontal' || dx <= 0) return setOffset(0);
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
      setOffset(Math.min(dx, 72));
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      const start = gesture.current;
      if (!start || start.id !== event.pointerId) return;
      cancel();
      const dx = event.clientX - start.x;
      if (dx >= replyDistance && horizontalIntent(dx, event.clientY - start.y) === 'horizontal' && !window.getSelection()?.toString()) onReply();
    },
    onPointerCancel: cancel,
    onLostPointerCapture(event: PointerEvent<HTMLElement>) {
      // Touch starts with implicit capture on the text node. Moving capture to
      // the row bubbles a loss from that child; only losing the row cancels us.
      if (event.target === event.currentTarget && event.pointerId === gesture.current?.id) cancel();
    }
  };
}
