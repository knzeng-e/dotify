export type SwipeDirection = 'previous' | 'next';
export type HorizontalDrag = { direction: SwipeDirection; ready: boolean };

/** Let a thumb follow a slight arc, while leaving vertical scrolling to the browser. */
export function horizontalIntent(dx: number, dy: number, armed = false) {
  const horizontal = Math.abs(dx);
  const vertical = Math.abs(dy);
  if (Math.max(horizontal, vertical) < 10) return 'pending';
  if (vertical > horizontal * 1.25) return 'scroll';
  return horizontal >= vertical * (armed ? 1.1 : 1.4) ? 'horizontal' : 'pending';
}

// A room cover can be only 72px wide. A thumb starting in its centre must
// reach Next before it hits the screen edge. Keep a dead zone for taps.
export function horizontalDrag(dx: number, dy: number, width: number, previous?: HorizontalDrag): HorizontalDrag | 'pending' | 'scroll' {
  const direction = dx < 0 ? 'next' : 'previous';
  const distance = Math.min(42, Math.max(32, width * 0.28));
  // The cue and the release use the same decision. A few pixels of drift
  // on lift should not undo the cue. Pulling back to centre still cancels.
  const armed = previous?.ready && previous.direction === direction;
  const intent = horizontalIntent(dx, dy, armed);
  if (!previous && intent !== 'horizontal') return intent;
  const ready = intent === 'horizontal' && Math.abs(dx) >= distance - (armed ? 8 : 0);
  return { direction, ready };
}
