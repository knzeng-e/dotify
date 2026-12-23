import { syntheticWav } from './fixtures/syntheticWav';
import { expect, test, type Page } from '@playwright/test';

const fixture = '/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on';
const source = (page: Page) => page.locator('audio').first();
async function play(page: Page) {
  await page.goto(fixture);
  await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
  await expect(source(page)).toHaveJSProperty('paused', false);
}
async function browseMusic(page: Page, width: number) {
  const back = page.getByRole('button', { name: 'Back to Music', exact: true });
  if (await back.isVisible()) await back.click();
  else
    await page
      .locator(width <= 768 ? '.bottom-nav' : '.topbar')
      .getByRole('button', { name: 'Music', exact: true })
      .click();
}

async function installSystemProbe(page: Page) {
  await page.addInitScript(() => {
    const handlers = new Map<string, MediaSessionActionHandler | null>();
    Reflect.set(window, '__systemHandlers', handlers);
    Object.defineProperty(navigator, 'mediaSession', {
      value: {
        metadata: null,
        playbackState: 'none',
        setPositionState() {},
        setActionHandler: (name: string, handler: MediaSessionActionHandler | null) => handlers.set(name, handler)
      }
    });
  });
}

test('system controls are idempotent, follow the selected track and clear after dismissal', async ({ page }) => {
  await installSystemProbe(page);
  await play(page);
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('E2E Public Room Track');
  const action = (name: string, detail = {}) =>
    page.evaluate(
      ({ name, detail }) => {
        const handler = (Reflect.get(window, '__systemHandlers') as Map<string, MediaSessionActionHandler>).get(name);
        handler?.({ action: name as MediaSessionAction, ...detail });
      },
      { name, detail }
    );
  await action('pause');
  await action('pause');
  await expect(source(page)).toHaveJSProperty('paused', true);
  await action('play');
  await action('play');
  await expect(source(page)).toHaveJSProperty('paused', false);
  await action('seekto', { seekTime: 17 });
  await expect.poll(() => source(page).evaluate(audio => audio.currentTime)).toBeGreaterThanOrEqual(17);
  await action('nexttrack');
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title)).toBe('Second room track');
  await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.playbackState)).toBe('none');
  expect(await page.evaluate(() => [...(Reflect.get(window, '__systemHandlers') as Map<string, unknown>).values()].every(value => value === null))).toBe(true);
});

for (const width of [320, 1440])
  test(`listening resumes only while the player is open at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await play(page);
    await source(page).evaluate(audio => {
      audio.currentTime = 17;
      audio.dispatchEvent(new Event('timeupdate'));
      Reflect.set(window, '__activeListeningAudio', audio);
    });
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await browseMusic(page, width);
    const progress = page.getByTestId('track-resume-progress');
    await expect(progress).toBeVisible();
    await expect(page.locator('.player-stage')).toHaveCount(0);
    await expect(page.locator('html')).not.toHaveAttribute('data-player-motion');
    await progress.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`paused-cover-${width}.png`) });
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    expect(await source(page).evaluate(audio => audio === Reflect.get(window, '__activeListeningAudio'))).toBe(true);
    expect(await source(page).evaluate(audio => audio.currentTime)).toBeGreaterThanOrEqual(17);
    await browseMusic(page, width);
    await expect(progress).toHaveCount(0);
    await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
    await expect(page.locator('audio[src]')).toHaveCount(0);
    await expect(progress).toHaveCount(0);
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    expect(await source(page).evaluate(audio => audio === Reflect.get(window, '__activeListeningAudio'))).toBe(false);
    expect(await source(page).evaluate(audio => audio.currentTime)).toBeLessThan(5);
    await page.evaluate(() => {
      localStorage.setItem('dotify:listening-checkpoint:v1', JSON.stringify({ version: 1, trackId: 'e2e-room-public', position: 17 }));
    });
    await page.reload();
    await expect(page.getByRole('region', { name: 'Saved listening' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('dotify:listening-checkpoint:v1'))).toBeNull();
    await expect(source(page)).toHaveJSProperty('paused', true);
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    expect(await source(page).evaluate(audio => audio.currentTime)).toBeLessThan(5);
  });

test('a system Pause during source preparation prevents deferred autoplay', async ({ page }) => {
  await installSystemProbe(page);
  let release!: () => void;
  const held = new Promise<void>(resolve => {
    release = resolve;
  });
  const wav = syntheticWav();
  await page.route('**/__dotify_e2e__/room-sequence.wav', async route => {
    await held;
    await route.fulfill({ body: wav, contentType: 'audio/wav' });
  });
  await page.goto(fixture + '&e2eTrackDelay=on');
  await page.getByRole('button', { name: /^Play Second room track by/ }).click();
  await expect.poll(() => page.evaluate(() => typeof (Reflect.get(window, '__systemHandlers') as Map<string, unknown>).get('pause') === 'function')).toBe(true);
  await page.evaluate(() => (Reflect.get(window, '__systemHandlers') as Map<string, MediaSessionActionHandler>).get('pause')!({ action: 'pause' }));
  release();
  await expect.poll(() => source(page).evaluate(audio => audio.readyState)).toBeGreaterThanOrEqual(3);
  await expect(source(page)).toHaveJSProperty('paused', true);
  await page.locator('.transport-play').click();
  await expect(source(page)).toHaveJSProperty('paused', false);
});

test.describe('track gestures', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('cover and mini-player change one track, preserve taps and ignore other gestures', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP dispatches real touch sequences.');
    await play(page);
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    await expect(cover).toHaveAttribute('data-track-swipe', 'true');
    const touch = await page.context().newCDPSession(page);
    async function drag(target: typeof cover, dx: number, dy = 0, cancel = false) {
      await target.tap({ trial: true });
      const rect = (await target.boundingBox())!;
      const start = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
      for (const step of [0.25, 0.5, 0.75, 1]) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + step * dx, y: start.y + step * dy }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
    }
    await drag(cover, -30);
    await drag(cover, -90, 0, true);
    await drag(cover, 15, -75);
    await expect(cover).not.toHaveAttribute('data-drag-track');
    await expect(heading).toHaveText('E2E Public Room Track');
    await drag(cover, -98);
    await expect(heading).toHaveText('Second room track');
    await expect(source(page)).toHaveJSProperty('paused', false);
    await source(page).evaluate(audio => {
      audio.currentTime = 17;
    });
    await drag(cover, 100);
    await expect(heading).toHaveText('E2E Public Room Track');
    await browseMusic(page, 390);
    const dock = page.locator('.player-dock-meta');
    await expect(dock).toBeVisible();
    await expect(dock.locator('..')).toHaveAttribute('data-track-swipe', 'true');
    await drag(dock, -80);
    await expect(dock.locator('.player-dock-title')).toHaveText('Second room track');
    await expect(cover).toHaveCount(0);
    await dock.tap();
    await expect(heading).toHaveText('Second room track');
  });

  test('trackpad momentum skips once, vertical scroll and zoom remain available', async ({ page }) => {
    await play(page);
    const cover = page.locator('.player-stage .cover');
    await expect(cover).toBeVisible();
    const consumed = await cover.evaluate(el => {
      const wheel = (deltaX: number, deltaY: number, ctrlKey = false) =>
        !el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX, deltaY, ctrlKey }));
      return [wheel(3, 100), wheel(100, 0, true), wheel(41, 0), wheel(45, 0), wheel(91, 0), wheel(105, 0)];
    });
    expect(consumed).toEqual([false, false, true, true, true, true]);
    await expect(page.locator('.player-track-heading h2')).toHaveText('Second room track');
    await expect(source(page)).toHaveJSProperty('paused', false);
  });
});
