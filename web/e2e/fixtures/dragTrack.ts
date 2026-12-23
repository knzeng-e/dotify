import type { Locator } from '@playwright/test';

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
