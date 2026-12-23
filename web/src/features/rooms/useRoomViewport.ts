import { useLayoutEffect, useRef } from 'react';
import { keyboardOccludesRoom, roomComposerSelector } from './roomViewport';

// Focus arms composition; valid visual viewport measurements own its geometry.
export function useRoomViewport(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const shell = ref.current;
    if (!active || !shell) return;
    const viewport = window.visualViewport;
    let baselineHeight = 0;
    let restingInset = 0;
    let layoutWidth = 0;
    let initialized = false;
    let wasKeyboardOpen = false;
    let frame = 0;
    let pressingControl = false;
    const timers: number[] = [];
    const update = () => {
      // Blur can precede click. Do not move a tapped control before release.
      if (pressingControl) return;
      const height = viewport?.height ?? window.innerHeight;
      const width = viewport?.width ?? window.innerWidth;
      const scale = viewport?.scale ?? 1;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      // WKWebView may briefly report empty geometry during native transitions.
      // Keep the last painted frame, including its keyboard state and baseline.
      if (
        ![height, width, scale, window.innerHeight, window.innerWidth].every(value => Number.isFinite(value) && value > 0) ||
        ![top, left].every(Number.isFinite)
      )
        return;
      const focused = document.activeElement;
      const editing = focused instanceof HTMLElement && shell.contains(focused) && focused.matches(`${roomComposerSelector}, .room-composer-done`);
      if (!initialized) {
        baselineHeight = window.innerHeight;
        // A keyboard may already be opening before the first valid sample.
        // Learn browser chrome only at rest, never from an editing frame.
        restingInset = editing ? 0 : Math.max(0, baselineHeight - height * scale);
        layoutWidth = window.innerWidth;
        initialized = true;
      }
      if (Math.abs(window.innerWidth - layoutWidth) > 80) {
        baselineHeight = window.innerHeight;
        // Rotation can arrive while the keyboard is still open. Keep the
        // last known chrome inset instead of learning keyboard-time geometry.
        restingInset = Math.min(restingInset, baselineHeight);
      }
      layoutWidth = window.innerWidth;
      baselineHeight = Math.max(baselineHeight, window.innerHeight);
      // Existing browser chrome is not keyboard occlusion. Measure changes
      // from the resting viewport, including during the closing animation.
      const restingHeight = baselineHeight - restingInset;
      const keyboardOpen = (editing && keyboardOccludesRoom(restingHeight, height, scale)) || (wasKeyboardOpen && restingHeight - height * scale > 40);
      // Focus precedes the keyboard animation. Compact only with measured
      // occlusion, avoiding a full-height flash and hardware-keyboard jumps.
      const composing = keyboardOpen;
      wasKeyboardOpen = keyboardOpen;
      if (!editing && !keyboardOpen) {
        restingInset = Math.max(0, baselineHeight - height * scale);
      }
      // A pinch magnifies a portion of the resting Room. Keep its layout
      // steady so the browser can pan to the conversation and composer.
      const magnified = !composing && scale > 1;
      const roomHeight = magnified ? Math.min(window.innerHeight, height * scale) : height;
      shell.style.setProperty('--room-viewport-height', `${roomHeight}px`);
      shell.style.setProperty('--room-viewport-top', `${magnified ? 0 : top}px`);
      shell.style.setProperty('--room-viewport-width', `${composing ? width : window.innerWidth}px`);
      shell.style.setProperty('--room-viewport-left', `${composing ? left : 0}px`);
      shell.dataset.keyboardOpen = String(keyboardOpen);
      shell.dataset.composing = String(composing);
      shell.toggleAttribute('data-short-composer', composing && height < 375);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const focusChanged = () => {
      schedule();
      timers.splice(0).forEach(clearTimeout);
      // WebKit can publish keyboard geometry only after its opening/closing
      // animation. Bounded follow-up reads cover that delay without polling.
      for (const delay of [80, 240, 500]) timers.push(window.setTimeout(schedule, delay));
    };
    const pointerStarted = (event: PointerEvent) => {
      pressingControl = event.target instanceof Element && shell.contains(event.target) && Boolean(event.target.closest('button'));
    };
    const pointerFinished = () => {
      if (!pressingControl) return;
      pressingControl = false;
      schedule();
    };
    update();
    window.addEventListener('pointerdown', pointerStarted, true);
    // Reply controls consume pointerup to avoid a swipe. Release the layout
    // lock in capture too, before the editor opens the software keyboard.
    window.addEventListener('pointerup', pointerFinished, true);
    window.addEventListener('pointercancel', pointerFinished, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    document.addEventListener('focusin', focusChanged);
    document.addEventListener('focusout', focusChanged);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', pointerStarted, true);
      window.removeEventListener('pointerup', pointerFinished, true);
      window.removeEventListener('pointercancel', pointerFinished, true);
      timers.forEach(clearTimeout);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('focusin', focusChanged);
      document.removeEventListener('focusout', focusChanged);
      for (const name of ['height', 'top', 'width', 'left']) shell.style.removeProperty(`--room-viewport-${name}`);
      delete shell.dataset.keyboardOpen;
      delete shell.dataset.composing;
      shell.removeAttribute('data-short-composer');
    };
  }, [active]);
  return ref;
}
