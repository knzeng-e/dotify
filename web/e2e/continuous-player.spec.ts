import { changeLanguage } from './fixtures/change-language';
import { coverTouch, dragTrack } from './fixtures/dragTrack';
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
  await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThanOrEqual(17);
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
    // Capture the position as playback starts. On a busy runner the elapsed
    // audio can exceed five seconds before the next driver round trip.
    await page.addInitScript(() => {
      document.addEventListener(
        'playing',
        event => {
          const audio = event.target;
          if (audio instanceof HTMLAudioElement && !audio.hasAttribute('data-first-playing')) {
            audio.setAttribute('data-first-playing', String(audio.currentTime));
          }
        },
        true
      );
    });
    const checkFreshStart = async () => {
      await expect(source(page)).toHaveAttribute('data-first-playing', /^\d+(?:\.\d+)?$/);
      expect(Number(await source(page).getAttribute('data-first-playing'))).toBeLessThan(5);
    };
    await play(page);
    await source(page).evaluate((audio: HTMLAudioElement) => {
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
    expect(await source(page).evaluate((audio: HTMLAudioElement) => audio === Reflect.get(window, '__activeListeningAudio'))).toBe(true);
    expect(await source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThanOrEqual(17);
    await browseMusic(page, width);
    await expect(progress).toHaveCount(0);
    await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
    await expect(page.locator('audio[src]')).toHaveCount(0);
    await expect(progress).toHaveCount(0);
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    expect(await source(page).evaluate((audio: HTMLAudioElement) => audio === Reflect.get(window, '__activeListeningAudio'))).toBe(false);
    await checkFreshStart();
    await page.evaluate(() => {
      localStorage.setItem('dotify:listening-checkpoint:v1', JSON.stringify({ version: 1, trackId: 'e2e-room-public', position: 17 }));
    });
    await page.reload();
    await expect(page.getByRole('region', { name: 'Saved listening' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('dotify:listening-checkpoint:v1'))).toBeNull();
    await expect(source(page)).toHaveJSProperty('paused', true);
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    await checkFreshStart();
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
  await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.readyState)).toBeGreaterThanOrEqual(3);
  await expect(source(page)).toHaveJSProperty('paused', true);
  await page.locator('.transport-play').click();
  await expect(source(page)).toHaveJSProperty('paused', false);
});

test.describe('track gestures', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('Previous continues through the catalog after the last song in listening history', async ({ page }) => {
    await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=wide&e2eAutoplay=on');
    await page.getByRole('button', { name: /^Play Session selection 6 by/ }).click();
    const seek = page.getByRole('slider', { name: 'Seek' });
    await expect(seek).toBeEnabled();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await seek.press('Home');
    const previous = page.getByRole('button', { name: 'Previous track', exact: true });
    for (const index of [5, 4, 3]) {
      await previous.tap();
      await expect(page.locator('.player-track-heading h2')).toHaveText('Session selection ' + index);
      await expect(seek).toBeEnabled();
    }
    await expect(source(page)).toHaveJSProperty('paused', true);
  });

  test('a host can reverse an unfinished change without chasing the buttons', async ({ page }) => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route('**/__dotify_e2e__/room-sequence.wav', async route => {
      await pending;
      await route.fulfill({ body: syntheticWav(), contentType: 'audio/wav' });
    });
    try {
      await page.goto(fixture + '&e2eTrackDelay=on&e2eCapture=web-audio');
      await page.getByRole('button', { name: 'Open a room' }).click();
      await page.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
      await page.getByLabel('Your name or nickname').fill('Room host');
      await page.getByRole('button', { name: 'Open the room' }).click();
      const seek = page.getByRole('slider', { name: 'Seek' });
      await expect(seek).toBeEnabled();
      const previous = page.getByRole('button', { name: 'Previous track', exact: true });
      const next = page.getByRole('button', { name: 'Next track', exact: true });
      const heading = page.locator('.player-track-heading h2');
      // Wait out room entry before recording the finger positions.
      await previous.tap({ trial: true });
      const before = (await previous.boundingBox())!;
      await next.tap();
      await expect(heading).toHaveText('Second room track');
      await expect(seek).toBeDisabled();
      const during = (await previous.boundingBox())!;
      expect(Math.abs(during.y - before.y)).toBeLessThan(1);
      expect(Math.abs(during.x - before.x)).toBeLessThan(1);
      await page.touchscreen.tap(before.x + before.width / 2, before.y + before.height - 5);
      await expect(heading).toHaveText('E2E Public Room Track');
      await expect(seek).toBeEnabled();
    } finally {
      release();
    }
    await expect(source(page)).toHaveJSProperty('paused', false);
    await expect(page.locator('.player-stage .cover')).not.toHaveAttribute('data-swipe-phase');
  });

  test('a longer title and an access check keep Next under the finger without requesting access', async ({ page }) => {
    await play(page);
    await expect(page.locator('.track-attribution .contribution-action')).toHaveCount(0);
    await expect(page.locator('#tip-status')).toHaveCount(0);
    await changeLanguage(page, 'fr');
    const next = page.getByRole('button', { name: 'Titre suivant', exact: true });
    await next.tap({ trial: true });
    const before = (await next.boundingBox())!;
    await page.getByRole('button', { name: 'Titre précédent', exact: true }).tap();
    await expect(page.getByTestId('locked-player-state')).toBeVisible();
    await expect(page.getByTestId('player-access-price')).toContainText('PAS');
    const locked = (await next.boundingBox())!;
    expect(Math.abs(locked.y - before.y)).toBeLessThanOrEqual(1);
    await page.touchscreen.tap(before.x + before.width / 2, before.y + 5);
    await expect(page.locator('.player-track-heading h2')).toHaveText('E2E Public Room Track');
    await expect(source(page)).toHaveJSProperty('paused', false);
    await expect(page.getByTestId('access-warning')).toHaveCount(0);
    expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
  });

  test('cover and mini-player change one track, preserve taps and ignore other gestures', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP dispatches real touch sequences.');
    await play(page);
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    await expect(cover).toHaveAttribute('data-track-swipe', 'true');
    await dragTrack(cover, -30);
    await dragTrack(cover, -90, 0, true);
    await dragTrack(cover, 15, -75);
    await expect(cover).not.toHaveAttribute('data-drag-track');
    await expect(heading).toHaveText('E2E Public Room Track');
    await dragTrack(cover, -98);
    await expect(heading).toHaveText('Second room track');
    await expect(source(page)).toHaveJSProperty('paused', false);
    await source(page).evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 17;
    });
    await dragTrack(cover, 100);
    await expect(heading).toHaveText('E2E Public Room Track');
    await browseMusic(page, 390);
    const dock = page.locator('.player-dock-meta');
    await expect(dock).toBeVisible();
    await expect(dock.locator('..')).toHaveAttribute('data-track-swipe', 'true');
    // Keep the arrival at its first frame so the tap lands while the
    // title is still travelling. Use the original target, as a finger would.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // The production animation shorthand is more specific than a descendant
    // delay. Pause the actual CSS animations until the next finger lands.
    const hold = await page.addStyleTag({ content: ".player-dock-track[data-swipe-phase='throw'] * { animation-play-state: paused !important; }" });
    await dock.tap({ trial: true });
    const target = (await dock.boundingBox())!;
    await dragTrack(dock, -80);
    await expect(dock.locator('.player-dock-title')).toHaveText('Second room track');
    await expect(cover).toHaveCount(0);
    await expect(dock.locator('..')).toHaveAttribute('data-swipe-phase', 'throw');
    // Model a browser that delivers the tap but omits its compatibility
    // click after the previous pointer capture.
    await dock.evaluate(el => {
      el.addEventListener('touchend', event => event.preventDefault(), { once: true, passive: false });
      el.addEventListener(
        'pointerdown',
        () => {
          const title = el.querySelector('.player-dock-title')!;
          const held = title.getAnimations().some(a => a instanceof CSSAnimation && a.animationName === 'dock-arrive' && a.playState === 'paused');
          Reflect.set(window, '__dockHeldAtTap', held);
        },
        { once: true }
      );
    });
    await page.touchscreen.tap(target.x + 13, target.y + target.height / 2);
    expect(await page.evaluate(() => Reflect.get(window, '__dockHeldAtTap'))).toBe(true);
    await hold.evaluate((element: HTMLStyleElement) => element.remove());
    await expect(heading).toHaveText('Second room track');

    // A normal touch with a generated click must open just once. A cancelled
    // gesture on the same button must leave Music and the song in place.
    await browseMusic(page, 390);
    await expect(page.locator('html')).not.toHaveAttribute('data-player-motion');
    await dragTrack(dock, 12, 0, true);
    await expect(cover).toHaveCount(0);
    await expect(dock.locator('.player-dock-title')).toHaveText('Second room track');
    const historySize = await page.evaluate(() => history.length);
    await page.locator('.player-dock-art').tap();
    await expect(heading).toHaveText('Second room track');
    await expect(page.locator('html')).not.toHaveAttribute('data-player-motion');
    expect(await page.evaluate(() => history.length)).toBe(historySize + 1);
    await expect(source(page)).toHaveJSProperty('paused', false);
  });

  test('repeated solo swipes change the song, artwork and audio even when capture ends early', async ({ page, browserName }) => {
    await page.setViewportSize({ width: 390, height: 740 });
    // WebKit can label fetch and native media requests alike. Count only
    // explicit JS reads of the audio, independently of artwork and ranges.
    await page.addInitScript(() => {
      const load = window.fetch.bind(window);
      Reflect.set(window, '__soloCaptureReads', 0);
      window.fetch = (...args) => {
        const input = args[0];
        const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
        if (/^\/__dotify_e2e__\/solo-\d+\.wav$/.test(path)) {
          Reflect.set(window, '__soloCaptureReads', Reflect.get(window, '__soloCaptureReads') + 1);
        }
        return load(...args);
      };
    });
    await page.route('**/__dotify_e2e__/solo-*', route => {
      const url = route.request().url();
      const index = Number(url.match(/solo-(\d+)\./)![1]);
      if (url.endsWith('.wav')) return route.fulfill({ contentType: 'audio/wav', body: syntheticWav(20 + index, 440 + 20 * index) });
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><text fill="white" x="45" y="52">${index}</text></svg>`
      });
    });
    await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=wide&e2eAutoplay=on&e2eTrackMedia=distinct');
    await page.getByRole('button', { name: /^Play Session selection 2 by/ }).click();
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    const playing = async (index: number) => {
      await expect(heading).toHaveText('Session selection ' + index);
      await expect(cover.locator('img[data-current-cover]')).toHaveAttribute('src', '/__dotify_e2e__/solo-' + index + '.svg');
      // Keep the selected URL throughout playback. Each fixture has a unique decoded duration.
      await expect(source(page)).toHaveAttribute('src', '/__dotify_e2e__/solo-' + index + '.wav');
      await expect(source(page)).toHaveJSProperty('duration', 20 + index);
      await expect(source(page)).toHaveJSProperty('paused', false);
      await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
      expect(await page.evaluate(() => Reflect.get(window, '__soloCaptureReads'))).toBe(0);
    };
    await playing(2);
    const swipe = (dx: number, dy: number) => (browserName === 'chromium' ? dragTrack(cover, dx, dy) : coverTouch(cover, 'release', dx, dy));
    if (browserName === 'chromium')
      await cover.evaluate((element: HTMLDivElement) => {
        // The scrolling solo surface can lose capture while the finger is
        // still down. Release it after the cue, before the final movement.
        const release = (event: PointerEvent) => {
          if (element.getAttribute('data-drag-track') !== 'next' || !element.hasPointerCapture(event.pointerId)) return;
          element.removeEventListener('pointermove', release);
          element.addEventListener('lostpointercapture', () => (element.dataset.lostAt = element.dataset.dragTrack ?? 'none'), { once: true });
          element.releasePointerCapture(event.pointerId);
        };
        element.addEventListener('pointermove', release);
      });
    for (const [index, dx, dy] of [
      [3, -156, 18],
      [4, -62, -13],
      [5, -98, 36],
      [6, -142, -16]
    ]) {
      await swipe(dx, dy);
      if (browserName === 'chromium' && index === 3) await expect(cover).toHaveAttribute('data-lost-at', 'next');
      await playing(index);
    }
    await source(page).evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 14;
    });
    await swipe(148, -12);
    await playing(5);
  });

  test('returning from a Room keeps the solo cover responsive to the next swipe', async ({ page, browserName }) => {
    await page.goto(fixture + '&e2eCapture=web-audio');
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
    await page.getByLabel('Your name or nickname').fill('Returning host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    const cover = page.locator('.player-stage .cover');
    await expect(cover).toHaveAttribute('data-live', 'true');
    await page.getByRole('button', { name: 'Room menu', exact: true }).click();
    await page.getByRole('button', { name: 'Close room', exact: true }).click();
    await page.getByRole('button', { name: 'Close room and keep listening', exact: true }).click();
    await page.locator('.player-dock-art').tap();
    await expect(cover).toHaveAttribute('data-track-swipe', 'true');
    await expect(page.locator('html')).not.toHaveAttribute('data-player-motion');
    if (browserName === 'chromium') await dragTrack(cover, -148, 18);
    else await coverTouch(cover, 'release');
    await expect(page.locator('.player-track-heading h2')).toHaveText('Second room track');
    await expect(source(page)).toHaveJSProperty('paused', false);
    await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0);
  });

  test('only the final horizontal touch can commit a solo change', async ({ page }) => {
    await play(page);
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    for (const outcome of ['scroll', 'withdraw', 'cancel', 'pinch', 'suspend', 'other finger'] as const) {
      expect(await coverTouch(cover, outcome)).toEqual([outcome === 'scroll', outcome === 'scroll']);
      await expect(heading).toHaveText('E2E Public Room Track');
      await expect(cover).not.toHaveAttribute('data-drag-track');
    }
    await coverTouch(cover, 'release');
    await expect(heading).toHaveText('Second room track');
    await expect(source(page)).toHaveJSProperty('paused', false);
  });

  test('the sleeve follows the finger, throws over the next cover and springs back on a short drag', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await play(page);
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    await expect(cover).toHaveAttribute('data-track-swipe', 'true');
    await cover.evaluate(element => {
      const animations: string[] = [];
      element.addEventListener('animationstart', event => animations.push((event as AnimationEvent).animationName));
      Reflect.set(window, '__sleeveAnimations', animations);
    });
    const started = () => page.evaluate(() => Reflect.get(window, '__sleeveAnimations') as string[]);
    const drag = async (dx: number) => {
      const box = (await cover.boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx, y, { steps: 4 });
    };
    await drag(-110);
    await expect(cover).toHaveAttribute('data-swipe-phase', 'pull');
    const pose = await cover.evaluate(element => {
      const front = element.querySelector('.sleeve-front')!;
      const under = element.querySelector('.sleeve-under')!;
      const matrix = new DOMMatrixReadOnly(getComputedStyle(front).transform);
      Reflect.set(window, '__nextSleeve', under);
      return { x: matrix.e, tilt: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI, distance: document.documentElement.scrollWidth - innerWidth };
    });
    expect(pose.x).toBeCloseTo(-110, 0);
    expect(pose.tilt).toBeLessThan(-7);
    expect(pose.distance).toBeLessThanOrEqual(1);
    await expect(heading).toHaveText('E2E Public Room Track');
    await expect(source(page)).toHaveJSProperty('paused', false);
    await page.mouse.up();
    await expect(heading).toHaveText('Second room track');
    await expect.poll(started).toEqual(expect.arrayContaining(['sleeve-throw', 'sleeve-land']));
    await expect(cover.locator('img')).toHaveCount(1);
    expect(await cover.locator('img').evaluate(image => image === Reflect.get(window, '__nextSleeve'))).toBe(true);
    expect((await started()).filter(name => name === 'sleeve-throw')).toHaveLength(1);
    await drag(36);
    await page.mouse.up();
    await expect.poll(started).toContain('sleeve-return');
    await expect(cover.locator('img')).toHaveCount(1);
    await expect(heading).toHaveText('Second room track');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await drag(105);
    await expect(cover).toHaveAttribute('data-drag-track', 'previous');
    await expect(cover).not.toHaveAttribute('data-swipe-phase');
    await expect(cover.locator('img')).toHaveCount(1);
    await page.mouse.up();
    await expect(heading).toHaveText('E2E Public Room Track');
    await expect(cover).not.toHaveAttribute('data-swipe-phase');
  });

  test('buttons and a natural ending throw one sleeve per song in the right direction', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await play(page);
    const cover = page.locator('.player-stage .cover');
    const heading = page.locator('.player-track-heading h2');
    const previous = page.getByRole('button', { name: 'Previous track', exact: true });
    const next = page.getByRole('button', { name: 'Next track', exact: true });
    await expect(page.locator('.solo-player-header .sound-bars')).toBeVisible();
    await expect(cover.locator('.sound-bars')).toHaveCount(0);
    await expect(page.getByRole('status', { name: 'Playback status' })).toHaveText('Playing');
    await expect(page.getByRole('status', { name: 'Playback status' })).toHaveCSS('clip-path', 'inset(50%)');
    await cover.evaluate(element => {
      const turns: string[] = [];
      let card = element.querySelector('img[data-current-cover]');
      element.addEventListener('animationstart', event => {
        if ((event as AnimationEvent).animationName !== 'sleeve-throw') return;
        turns.push(event.target === card ? element.dataset.swipeDirection! : 'replaced before exit');
        card = element.querySelector('img[data-current-cover]');
      });
      Reflect.set(window, '__coverTurns', turns);
    });
    const turns = () => page.evaluate(() => Reflect.get(window, '__coverTurns') as string[]);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await next.click();
    await expect(heading).toHaveText('Second room track');
    await expect.poll(turns).toEqual(['next']);
    await expect(cover.locator('img')).toHaveCount(1);
    await expect(source(page)).toHaveJSProperty('paused', true);
    // Previous after three seconds restarts the same track. Keep its cover.
    await source(page).evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = 17;
    });
    await previous.click();
    await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeLessThan(1);
    await expect(heading).toHaveText('Second room track');
    await expect(cover.getByRole('status')).toHaveText('Back to the start');
    await expect(cover).not.toHaveAttribute('data-swipe-phase');
    await previous.press('Enter');
    await expect(heading).toHaveText('E2E Public Room Track');
    await expect(cover.locator('.track-restart-cue')).toHaveCount(0);
    await expect.poll(turns).toEqual(['next', 'previous']);
    await expect(cover.locator('img')).toHaveCount(1);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(source(page)).toHaveJSProperty('paused', false);
    await source(page).evaluate((audio: HTMLAudioElement) => {
      audio.currentTime = audio.duration - 0.4;
    });
    await expect(heading).toHaveText('Second room track');
    await expect.poll(turns).toEqual(['next', 'previous', 'next']);
    await expect(source(page)).toHaveJSProperty('paused', false);
    await expect(cover.locator('img')).toHaveCount(1);
    // Playback has advanced naturally. Keep Previous inside its three-second
    // window even while WebKit waits for the reduced-motion layout to settle.
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(source(page)).toHaveJSProperty('paused', true);
    await page.getByRole('slider', { name: 'Seek' }).press('Home');
    await expect.poll(() => source(page).evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeLessThan(1);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await previous.click();
    await expect(heading).toHaveText('E2E Public Room Track');
    await expect(cover).not.toHaveAttribute('data-swipe-phase');
    expect(await turns()).toEqual(['next', 'previous', 'next']);
  });

  test('rapid reversals take over the moving sleeve and a touch alone never cancels a turn', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await play(page);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    const cover = page.locator('.player-stage .cover');
    // Keep the first transition in flight even on a busy runner. The next
    // command must not wait for, or be retired by, its predecessor.
    await page.addStyleTag({ content: '.cover .sleeve-under { animation-duration: 1.4s !important }' });
    await cover.evaluate(element => {
      const turns: string[] = [];
      element.addEventListener('animationstart', event => {
        if ((event as AnimationEvent).animationName === 'sleeve-throw') turns.push(element.dataset.swipeDirection!);
      });
      Reflect.set(window, '__rapidTurns', turns);
    });
    const turns = () => page.evaluate(() => Reflect.get(window, '__rapidTurns') as string[]);
    const expected: string[] = [];
    for (const direction of ['next', 'previous', 'next', 'previous']) {
      const next = direction === 'next';
      await page.getByRole('button', { name: next ? 'Next track' : 'Previous track', exact: true }).tap();
      expected.push(direction);
      await expect.poll(turns).toEqual(expected);
      await expect(page.locator('.player-track-heading h2')).toHaveText(next ? 'Second room track' : 'E2E Public Room Track');
      await cover.tap();
      await expect(cover).toHaveAttribute('data-swipe-phase', 'throw');
    }
    await expect(cover.locator('img')).toHaveCount(1);
    expect(await turns()).toEqual(expected);
    await expect(source(page)).toHaveJSProperty('paused', true);
  });

  test('the mini-player shows a new sleeve for overlapping button and system commands without leaving Music', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await installSystemProbe(page);
    await play(page);
    await browseMusic(page, 1440);
    const dock = page.locator('.player-dock-track');
    const title = dock.locator('.player-dock-title');
    await dock.evaluate(element => {
      const turns: string[][] = [];
      element.querySelector('.player-dock-art')!.addEventListener('animationstart', event => {
        if ((event as AnimationEvent).animationName !== 'dock-arrive') return;
        turns.push([element.dataset.swipeDirection!, element.querySelector('.player-dock-title')!.textContent!]);
        // Trigger Previous while Next is still moving, independent of driver speed.
        if (turns.length === 1) {
          (Reflect.get(window, '__systemHandlers') as Map<string, MediaSessionActionHandler>).get('previoustrack')!({ action: 'previoustrack' });
        }
      });
      Reflect.set(window, '__dockTurns', turns);
    });
    const turns = () => page.evaluate(() => Reflect.get(window, '__dockTurns') as string[][]);
    await page.locator('.player-dock-play').click();
    await page.locator('.player-dock').getByRole('button', { name: 'Next track', exact: true }).click();
    await expect.poll(turns).toEqual([
      ['next', 'Second room track'],
      ['previous', 'E2E Public Room Track']
    ]);
    await expect(dock).not.toHaveAttribute('data-swipe-phase');
    await expect(title).toHaveText('E2E Public Room Track');
    await expect(page.locator('.player-stage')).toHaveCount(0);
    await expect(source(page)).toHaveJSProperty('paused', true);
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
