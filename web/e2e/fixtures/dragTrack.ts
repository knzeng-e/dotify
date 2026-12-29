import type { Locator } from '@playwright/test';

type TouchOutcome = 'release' | 'cancel' | 'pinch' | 'scroll' | 'withdraw' | 'suspend' | 'other finger';

/** Reproduce the event ordering of an interrupted pointer stream with a
 * continuing touch. WebKit exposes Touch but doesn't let script construct it. */
export function coverTouch(cover: Locator, outcome: TouchOutcome, dx = -123, dy = 12) {
  return cover.evaluate(
    (element, { outcome, dx, dy }) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      const point = (mx: number, my: number, identifier = 3) => ({ identifier, clientX: x + width / 2 + mx, clientY: y + height / 2 + my });
      const send = (type: string, touches: ReturnType<typeof point>[], changedTouches = touches) =>
        element.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches }));
      const pointer = { pointerType: 'touch', bubbles: true, pointerId: 7, isPrimary: true };
      const end = point(dx, dy);
      element.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, ...point(0, 0) }));
      send('touchstart', [point(0, 0)]);
      const firstMove = send('touchmove', [outcome === 'scroll' ? point(-1, 6) : point(6 * Math.sign(dx), 1)]);
      const allowed = send('touchmove', [outcome === 'scroll' ? point(-4, 54) : point(dx * 0.8, dy * 0.8)]);
      element.dispatchEvent(new PointerEvent('pointercancel', pointer));
      if (outcome === 'suspend') document.dispatchEvent(new Event('visibilitychange'));
      if (outcome === 'pinch') send('touchstart', [end, point(75, 4, 4)]);
      if (outcome === 'cancel') send('touchcancel', [], [end]);
      else if (outcome === 'other finger') send('touchend', [], [point(-120, 10, 4)]);
      else send('touchend', [], [outcome === 'withdraw' ? point(-9, 0) : end]);
      return [firstMove, allowed];
    },
    { outcome, dx, dy }
  );
}

/** Exercise the browser's touch handling, including cancellation and click synthesis. */
export async function dragTrack(target: Locator, dx: number, dy = 0, cancel = false) {
  const page = target.page();
  await target.tap({ trial: true });
  const rect = (await target.boundingBox())!;
  const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  const touch = await page.context().newCDPSession(page);
  try {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    for (const step of [0.25, 0.5, 0.75, 1]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + step * dx, y: start.y + step * dy }] });
    }
    await touch.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
  } finally {
    await touch.detach();
  }
}
