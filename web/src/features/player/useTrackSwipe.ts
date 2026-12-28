import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { PlaybackControls } from '../../hooks/usePlayback';
import type { CatalogTrack, TrackInfo } from '../../shared/types';
import { horizontalDrag, type SwipeDirection as Direction, type HorizontalDrag } from '../../shared/ui/horizontalDrag';

type Sleeve = { id: string; title: string; imageRef?: string };
export type TrackSwipeScene = {
  phase: 'pull' | 'throw' | 'return';
  direction: Direction;
  roomId: string;
  from: Sleeve;
  to: Sleeve;
  fromRest?: boolean;
};

type Gesture = { id: number; x: number; y: number; width: number; drag?: HorizontalDrag; animate: boolean; tapTarget?: Element | null };

function onControl(target: EventTarget | null) {
  return target instanceof Element && !!target.closest('button:not(.player-dock-meta, .player-dock-art), a, input, [role="slider"]');
}

function sleeve({ id, title, imageRef }: Sleeve) {
  return { id, title, imageRef };
}

function motionAllowed() {
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isSleeveAnimation(animation: Animation) {
  if (!('animationName' in animation) || typeof animation.animationName !== 'string') return false;
  return animation.animationName === 'dock-arrive' || animation.animationName.startsWith('sleeve-');
}

// The pointer surface stays still. Only the two sleeves move. Measure once
// at press, then write compositor inputs without re-rendering the player.
function pose(element: HTMLElement, dx: number, dy: number, width: number) {
  const x = Math.sign(dx) * Math.min(Math.abs(dx), width * 1.1);
  const pull = Math.min(1, Math.abs(dx) / Math.max(width * 0.55, 42));
  const y = Math.max(-12, Math.min(12, dy * 0.42)) - pull * Math.min(5, width * 0.03);
  element.style.setProperty('--swipe-x', x + 'px');
  element.style.setProperty('--swipe-y', y + 'px');
  element.style.setProperty('--swipe-angle', Math.sign(x) * pull * 13 + 'deg');
  element.style.setProperty('--swipe-pull', String(pull));
}

/** A gesture borrows the ordinary transport. The release, never an animation
 * callback, selects the next song. A cancelled drag cannot start playback. */
export function useTrackSwipe(
  { canSkip, skip, peekSkip, lastStep }: PlaybackControls,
  roomId: string,
  track: CatalogTrack | TrackInfo | null | undefined,
  onDockTap?: () => void
) {
  const current = useMemo(() => track && ('id' in track ? track : { id: track.hash, title: track.title, imageRef: track.imageRef }), [track]);
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const blockClick = useRef(false);
  const wheel = useRef({ time: -Infinity, distance: 0, consumed: false });
  const running = useRef<Animation[]>([]);
  const [motion, setMotion] = useState<TrackSwipeScene | null>(null);
  const enabled = canSkip && !!current;
  const [shown, setShown] = useState(() => ({ roomId, card: current && sleeve(current), lastStep }));
  const from = shown.card;
  // Reconcile before committing the new image. A transport command, natural
  // advance or guest snapshot keeps the existing keyed cover for the throw.
  // A real swipe has already supplied its starting pose and must run once.
  if (shown.roomId !== roomId || from?.id !== current?.id) {
    setShown({ roomId, card: current && sleeve(current), lastStep });
    if (shown.roomId !== roomId || !from?.id || !current?.id || document.hidden || !motionAllowed()) {
      setMotion(null);
    } else if (motion?.phase !== 'throw' || motion.from.id !== from.id || motion.to.id !== current.id) {
      const step = canSkip && lastStep !== shown.lastStep && lastStep?.from === from.id && lastStep.to === current.id ? lastStep : null;
      setMotion({ phase: 'throw', direction: step?.direction ?? 'next', roomId, from, to: sleeve(current), fromRest: true });
    }
  } else if (from?.title !== current?.title || from?.imageRef !== current?.imageRef) {
    setShown({ ...shown, card: current && sleeve(current) });
  }
  const scene =
    motion?.roomId === roomId && (motion.phase === 'throw' ? motion.to.id === current?.id : enabled && motion.from.id === current?.id) ? motion : null;

  // Previous can take the song back to zero. Acknowledge that command once,
  // without fabricating a song change or repeating it when the player opens.
  const restarted = !!(enabled && lastStep?.restart && lastStep.to === current?.id && lastStep !== shown.lastStep);
  useEffect(() => {
    if (!restarted) return;
    const timer = window.setTimeout(() => setShown(previous => ({ ...previous, lastStep })), 1100);
    return () => window.clearTimeout(timer);
  }, [restarted, lastStep]);

  useLayoutEffect(() => {
    if (scene?.fromRest && ref.current) pose(ref.current, 0, 0, 1);
  }, [scene]);

  const draw = useCallback(
    (direction: Direction, phase: 'pull' | 'throw') => {
      const target = peekSkip(direction);
      if (!current || !target || target.id === current.id) return setMotion(null);
      setMotion({ direction, phase, roomId, from: sleeve(current), to: sleeve(target) });
    },
    [current, peekSkip, roomId]
  );

  function cancel() {
    if (!gesture.current) return;
    gesture.current = null;
    if (ref.current) delete ref.current.dataset.dragTrack;
    setMotion(previous => (previous?.phase === 'pull' ? { ...previous, phase: 'return' } : previous));
  }

  useLayoutEffect(() => {
    const element = ref.current;
    return () => {
      gesture.current = null;
      if (element) delete element.dataset.dragTrack;
    };
  }, [roomId, current?.id, enabled]);

  // A busy renderer can start the first frame after the nominal CSS duration.
  // Let the actual sleeves finish. A superseded scene cannot retire its successor.
  useEffect(() => {
    const previous = running.current;
    running.current = [];
    if (!motion || scene?.phase === 'pull') return;
    const retire = () => setMotion(active => (active === motion ? null : active));
    const animations = scene ? ref.current?.getAnimations?.({ subtree: true }).filter(isSleeveAnimation) : undefined;
    if (animations?.length) {
      running.current = animations;
      // The dock keeps its focusable buttons across songs. Consecutive
      // commands can therefore reuse a CSS animation still in progress.
      for (const animation of animations) {
        if (previous.includes(animation)) {
          animation.cancel();
          animation.play();
        }
      }
      void Promise.allSettled(animations.map(animation => animation.finished)).then(retire);
    }
    // A hidden or partially supported Host may never report completion.
    const timeout = window.setTimeout(retire, scene ? 2000 : 0);
    return () => window.clearTimeout(timeout);
  }, [motion, scene]);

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
        const direction = burst.distance > 0 ? 'next' : 'previous';
        if (motionAllowed() && element) {
          pose(element, 0, 0, 1);
          draw(direction, 'throw');
        }
        skip(direction, 'swipe');
      }
    }
    element.addEventListener('wheel', scroll, { passive: false });
    return () => element.removeEventListener('wheel', scroll);
  }, [enabled, draw, skip]);

  const bind = {
    ref,
    'data-track-swipe': enabled || undefined,
    'data-swipe-phase': scene?.phase,
    'data-swipe-direction': scene?.direction,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!event.isPrimary) return cancel();
      blockClick.current = false;
      if (!enabled || event.button !== 0 || onControl(event.target) || event.ctrlKey || event.metaKey) return;
      if (event.clientX < 20 || event.clientX > window.innerWidth - 20) return;
      // Touching the player again is not a new swipe yet. Let the previous
      // cover finish travelling until the new finger actually takes over.
      const tapTarget =
        onDockTap && event.pointerType === 'touch' && event.target instanceof Element ? event.target.closest('.player-dock-meta, .player-dock-art') : null;
      gesture.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        width: event.currentTarget.offsetWidth,
        animate: motionAllowed(),
        tapTarget
      };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const active = gesture.current;
      if (!active || event.pointerId !== active.id) return;
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      const drag = horizontalDrag(dx, dy, active.width, active.drag);
      if (drag === 'pending') return;
      if (drag === 'scroll') return cancel();
      if (!active.drag) {
        blockClick.current = true;
        event.currentTarget.setPointerCapture(active.id);
      }
      if (active.animate) {
        pose(event.currentTarget, dx, dy, active.width);
        if (active.drag?.direction !== drag.direction) draw(drag.direction, 'pull');
      }
      active.drag = drag;
      event.currentTarget.dataset.dragTrack = drag.ready ? drag.direction : 'moving';
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const active = gesture.current;
      if (!active || event.pointerId !== active.id) return;
      const dx = event.clientX - active.x;
      const dy = event.clientY - active.y;
      const drag = horizontalDrag(dx, dy, active.width, active.drag);
      // Following pointer capture, a browser may omit the compatibility
      // click. Resolve a touch on the same dock button at release instead.
      if (drag === 'pending' && active.tapTarget && active.tapTarget.contains(document.elementFromPoint(event.clientX, event.clientY))) {
        gesture.current = null;
        blockClick.current = true;
        onDockTap?.();
        return;
      }
      if (!enabled || typeof drag !== 'object' || !drag.ready) return cancel();
      gesture.current = null;
      delete event.currentTarget.dataset.dragTrack;
      blockClick.current = true;
      const { direction } = drag;
      if (active.animate) {
        pose(event.currentTarget, dx, dy, active.width);
        draw(direction, 'throw');
      }
      skip(direction, 'swipe');
    },
    onPointerCancel(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerId === gesture.current?.id) cancel();
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (event.target === event.currentTarget && event.pointerId === gesture.current?.id) cancel();
    },
    onPointerLeave(event: PointerEvent<HTMLDivElement>) {
      if (event.pointerType === 'mouse' && !gesture.current?.drag) cancel();
    },
    onClickCapture(event: MouseEvent<HTMLDivElement>) {
      if (!event.detail || !blockClick.current) return;
      blockClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    }
  };
  return { bind, scene, restarted: restarted && !scene };
}
