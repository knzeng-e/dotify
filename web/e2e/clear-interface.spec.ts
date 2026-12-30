import { expect, test } from '@playwright/test';
import { mockPaseo } from './helpers/listeningRequests';

test.beforeEach(async ({ page }) => mockPaseo(page));

for (const width of [390, 1440]) {
  test.describe(`clear interface ${width}px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 1000 }, hasTouch: width === 390 });

    test('artwork is a real action and can resume the same source', async ({ page }, testInfo) => {
      // A two-second fixture can auto-advance while the test changes views.
      await page.goto('/?e2eRoom=public&e2eCatalog=wide&e2eAutoplay=on&e2eSync=on');
      const action = page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ });
      await action.scrollIntoViewIfNeeded();
      await action.focus();
      await expect(action.locator('.track-artwork-action')).toHaveCSS('translate', /^(none|0px)$/);
      const artwork = await action.boundingBox();
      const icon = await action.locator('.track-artwork-action').boundingBox();
      expect(icon!.width).toBeGreaterThanOrEqual(44);
      expect(Math.abs(icon!.x + icon!.width + 12 - artwork!.x - artwork!.width)).toBeLessThan(1);
      expect(Math.abs(icon!.y + icon!.height + 12 - artwork!.y - artwork!.height)).toBeLessThan(1);
      await expect(action.locator('.track-artwork-action')).toHaveCSS('opacity', '1');
      await expect(page.locator('.catalogue-card-action')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`music-${width}.png`), fullPage: false });
      await action.click();
      const audio = page.locator('audio.native-player-source').first();
      await expect(audio).toHaveJSProperty('paused', false);
      await page.evaluate(() => Reflect.set(window, '__artworkAudio', document.querySelector('audio')));
      await page.getByRole('button', { name: 'Pause', exact: true }).click();
      await expect(audio).toHaveJSProperty('paused', true);
      await page.getByRole('button', { name: width <= 768 ? 'Back to Music' : 'Music', exact: true }).click();
      await expect(action).toBeFocused();
      await action.click();
      await expect(audio).toHaveJSProperty('paused', false);
      expect(await page.evaluate(() => Reflect.get(window, '__artworkAudio') === document.querySelector('audio'))).toBe(true);
      await page.getByRole('button', { name: width <= 768 ? 'Back to Music' : 'Music', exact: true }).click();
      // Inspecting a locked release keeps the active player intact until
      // the listener explicitly replaces it.
      const locked = page.getByRole('button', { name: /^View listening options for E2E Protected Room Track by Dotify Room Host,/ });
      await locked.click();
      await expect(page.getByRole('dialog')).toContainText('0.5 PAS');
      await expect(audio).toHaveJSProperty('paused', false);
      await expect(page.getByTestId('access-warning')).toHaveCount(0);
      await page.getByRole('button', { name: 'Open in player' }).click();
      await expect(page.getByTestId('access-warning')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Unlock listening', exact: true })).toBeVisible();
    });

    test('cover affordances distinguish playback from opening access options', async ({ page }, testInfo) => {
      await page.goto('/?e2eRoom=public&e2eCatalog=wide');
      const actions = page.getByTestId('track-artwork-action');
      const row = page.getByRole('region', { name: 'Music catalog', exact: true });
      await expect(actions.first()).toBeVisible();
      await expect(row.locator('.catalogue-card-open .lucide-arrow-right')).toHaveCount(0);
      await expect(row.locator('.catalogue-access-line')).toHaveCount(0);
      await expect(row.locator('.catalogue-access-cue')).toHaveCount(0);
      // Each card states its access in one short visible cue.
      await expect(row.locator('.catalogue-card-access').filter({ hasText: '0.5 PAS' }).first()).toBeVisible();
      await expect(row.getByText('Verified humans', { exact: true })).toHaveCount(0);
      const playable = row.getByRole('button', { name: /^Play / });
      const inspectable = row.getByRole('button', { name: /^View listening options for / });
      expect(await playable.count()).toBeGreaterThan(0);
      expect(await inspectable.count()).toBeGreaterThan(0);
      await expect(playable.locator('.lucide-play')).toHaveCount(await playable.count());
      await expect(inspectable.locator('.lucide-arrow-right')).toHaveCount(await inspectable.count());
      await expect(inspectable.locator('.lucide-play')).toHaveCount(0);
      await expect
        .poll(() => actions.locator('.track-artwork-action').evaluateAll(elements => elements.every(el => getComputedStyle(el).opacity === '0')))
        .toBe(true);
      if (width === 1440) {
        await actions.first().hover();
        await expect(actions.first().locator('.track-artwork-action')).toHaveCSS('opacity', '1');
        await expect(actions.nth(1).locator('.track-artwork-action')).toHaveCSS('opacity', '0');
        await actions.nth(1).hover();
        await expect(actions.first().locator('.track-artwork-action')).toHaveCSS('opacity', '0');
        await expect(actions.nth(1).locator('.track-artwork-action')).toHaveCSS('opacity', '1');
        await page.mouse.move(0, 0);
      }
      await row.evaluate(element => (element.scrollLeft = element.scrollWidth));
      await expect.poll(() => row.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
      await expect
        .poll(() => actions.locator('.track-artwork-action').evaluateAll(elements => elements.every(el => getComputedStyle(el).opacity === '0')))
        .toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`catalog-scroll-${width}.png`), animations: 'disabled' });
      // Selecting a locked release stays calm; disclosure starts from the
      // explicit player CTA rather than opening over the catalog.
      await page.getByLabel('Find a track or artist').fill('E2E Protected Room Track');
      const protectedCard = page.getByTestId('track-card').filter({ hasText: 'E2E Protected Room Track' });
      await expect(protectedCard).toContainText('0.5 PAS');
      await protectedCard.getByTestId('track-artwork-action').click();
      await expect(page.getByTestId('access-warning')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Unlock listening', exact: true })).toBeVisible();
    });

    test('artist and personal screens lead with useful content', async ({ page }, testInfo) => {
      await page.goto('/?e2eRoom=public&e2eCatalog=wide');
      await page.locator('.catalogue-card .artist-text-button').first().click();
      await expect(page.getByRole('heading', { name: 'Tracks', exact: true })).toBeVisible();
      await expect(page.getByLabel('Verified artist')).toHaveCount(0);
      await expect(page.getByText('Why it matters', { exact: true })).toHaveCount(0);
      await expect(page.locator('.artist-release-card .catalogue-access-cue')).toHaveCount(0);
      const release = await page.locator('.artist-release-card').first().boundingBox();
      await expect(page.locator('.player-dock')).toHaveCount(0);
      expect(release!.y).toBeLessThan(page.viewportSize()!.height);
      await expect(page.getByRole('button', { name: 'View listening options', exact: true })).toHaveAccessibleDescription(
        /Deterministic Classic Unlock.*0\.5 PAS/
      );
      await expect(page.locator('.artist-release-card').first()).toContainText('0.5 PAS');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`artist-${width}.png`), fullPage: false });
      await page.getByRole('button', { name: 'You', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Connect your account', exact: true })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Your collection' })).toBeVisible();
      await expect(page.locator('.account-summary,.account-detail-grid,.wallet-pass-panel')).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath(`you-${width}.png`), fullPage: false });
      await page.getByRole('button', { name: 'Connect your account', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    });
  });
}

test('room presence stays quiet when online and remains honest offline', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/?e2eRoom=public');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Quiet room host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  const code = (await page.getByTestId('room-code').innerText()).trim();
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await expect(page.locator('.room-live-card,[data-testid="sky-of-rooms"]')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Room galaxy', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Inspect E2E Public Room Track/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Return to your room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(code);
  const presence = page.locator('.room-live-chip');
  await expect(presence).toHaveText('Hosting');
  await expect(page.locator('.room-orbit .ava')).toHaveCount(1);
  await expect(presence.locator('.live-dot')).toHaveCSS('background-color', 'rgb(63, 224, 171)');
  await expect(page.getByText('Room signal online', { exact: true })).toHaveCount(0);
  await expect(page.locator('.room-doctrine,.room-chat-connection')).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('rooms-online.png'), fullPage: false });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await presence.locator('.live-dot').evaluate(element => getComputedStyle(element, '::after').animationName)).toBe('none');
  await page.getByRole('textbox', { name: 'Message the room', exact: true }).fill('A draft to keep');
  await page.context().setOffline(true);
  await expect(presence).toHaveText('Reconnecting', { timeout: 15_000 });
  await expect(page.locator('.room-orbit')).toHaveCount(0);
  await expect(presence.locator('.live-dot')).toHaveAttribute('data-online', 'false');
  await expect(page.locator('.room-chat-connection')).toHaveText('Reconnecting. Your draft stays here.');
  await expect(page.getByRole('textbox', { name: 'Message the room', exact: true })).toHaveValue('A draft to keep');
  await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeDisabled();
});

test('clear interface supports doubled text on a narrow screen', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eRoom=public&e2eCatalog=wide');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  for (const surface of ['Music', 'Rooms', 'You', 'Artist']) {
    if (surface === 'Artist') {
      await page.getByRole('button', { name: 'Music', exact: true }).click();
      await page.locator('.catalogue-card .artist-text-button').first().click();
    } else if (surface !== 'Music') await page.getByRole('button', { name: surface, exact: true }).click();
    await expect(page.getByRole('main')).toBeVisible();
    const geometry = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      viewport: innerWidth,
      wide: Array.from(document.querySelectorAll<HTMLElement>('main,section,header,nav,button,input,div'))
        .filter(element => {
          const box = element.getBoundingClientRect();
          return box.width > innerWidth && !element.closest('.catalogue-grid');
        })
        .slice(0, 16)
        .map(element => [element.className, element.getBoundingClientRect().width])
    }));
    expect(geometry.width, `${surface}: ${JSON.stringify(geometry.wide)}`).toBeLessThanOrEqual(geometry.viewport);
  }
  await page.screenshot({ path: testInfo.outputPath('artist-large-text.png') });
});

test('clear interface restores individual playback after leaving a room', async ({ page, browser }) => {
  // Two clients establish real shared playback before the return to solo.
  test.setTimeout(60_000);
  await page.goto('/?e2eRoom=public');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Interface host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  const code = (await page.getByTestId('room-code').innerText()).trim();
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await mockPaseo(guest);
    await guest.goto(`/?e2eRoom=public&e2eAutoplay=on#/rooms/${code}`);
    await expect(guest.locator('#join-room-title')).toContainText('Join this listening room');
    await guest.getByLabel('Your name or nickname').fill('Returning listener');
    await guest.getByRole('button', { name: 'Join and listen', exact: true }).click();
    await expect(guest.getByTestId('room-code')).toHaveText(code);
    await guest.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    const cover = guest.getByTestId('track-artwork-action').filter({ has: guest.locator('img') });
    await expect(guest.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ })).toHaveCount(0);
    await expect(cover.first()).toBeVisible();
    await guest.getByRole('button', { name: /^View listening options for E2E Public Room Track by Dotify Room Host,/ }).click();
    await expect(guest.getByRole('dialog')).toContainText('Track details');
    // Deliver the sheet's history cleanup while the next player capture is
    // pending. The browser's order varies with the runner's rendering load.
    const dismissal = await guest.evaluateHandle(() => {
      const back = history.back.bind(history);
      const start = document.startViewTransition;
      const race: { pop?: () => Promise<void>; commit?: () => void } = {};
      history.back = () => {
        history.back = back;
        race.pop = () =>
          new Promise<void>(resolve => {
            window.addEventListener('popstate', () => resolve(), { once: true });
            back();
          });
      };
      document.startViewTransition = ((update: () => void) => {
        document.startViewTransition = start;
        let finish!: () => void;
        const done = new Promise<void>(resolve => {
          finish = resolve;
        });
        race.commit = () => {
          update();
          finish();
        };
        return { ready: Promise.resolve(), finished: done, updateCallbackDone: done, skipTransition() {} };
      }) as typeof document.startViewTransition;
      return race;
    });
    await guest.getByRole('button', { name: 'Stay in room', exact: true }).click();
    await expect(guest.getByRole('dialog')).toHaveCount(0);
    await guest.locator('.player-dock-art').click();
    await expect(guest.locator('html')).toHaveAttribute('data-player-motion', 'open');
    await dismissal.evaluate(async race => {
      await race.pop!();
      race.commit!();
    });
    await expect(guest.getByTestId('room-code')).toHaveText(code);
    await guest.getByRole('tab', { name: /People/ }).click();
    await guest.getByRole('button', { name: 'Leave', exact: true }).click();
    await guest.getByRole('button', { name: 'Leave room', exact: true }).click();
    await expect(guest.locator('audio.native-player-source').last()).toHaveJSProperty('srcObject', null);
    await expect(guest.locator('audio.native-player-source').first()).toHaveJSProperty('paused', true);
    await guest.getByRole('button', { name: 'Music', exact: true }).click();
    await guest.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    await expect(guest.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
    await expect(guest.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
    await expect(guest.getByRole('slider', { name: /Seek/ })).toBeEnabled();
    await expect(page.getByTestId('room-code')).toHaveText(code);
  } finally {
    await guestContext.close();
  }
});

test('clear interface lets guests inspect releases without changing their listening source', async ({ page, browser }, testInfo) => {
  await page.goto('/?e2eRoom=public');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Interface host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  const code = (await page.getByTestId('room-code').innerText()).trim();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const guest = await guestContext.newPage();
    await mockPaseo(guest);
    await guest.goto(`/?e2eRoom=public#/rooms/${code}`);
    await expect(guest.locator('#join-room-title')).toContainText('Join this listening room');
    await guest.getByLabel('Your name or nickname').fill('Curious listener');
    await guest.getByRole('button', { name: 'Join and listen', exact: true }).click();
    await expect(guest.getByTestId('room-code')).toHaveText(code);
    await guest.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    const originalSource = await guest.locator('audio.native-player-source').first().getAttribute('src');
    const selectedTitle = await guest.locator('.catalogue-card[data-selected="true"] .catalogue-card-open').innerText();
    const keyRequests = await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests);
    const protectedAction = guest.getByRole('button', { name: /^View listening options for E2E Protected Room Track by Dotify Room Host,/ });
    await expect(protectedAction.locator('.lucide-arrow-right')).toHaveCount(1);
    await expect(guest.getByTestId('track-artwork-action').locator('.lucide-play')).toHaveCount(0);
    // Keyboard focus returns to the trigger; Safari pointer clicks do not focus buttons.
    await protectedAction.focus();
    await protectedAction.press('Enter');
    const dialog = guest.getByRole('dialog', { name: 'E2E Protected Room Track', exact: true });
    await expect(dialog).toContainText('Leave the room');
    // The ordinary-web harness resolves the native symbol from its active
    // runtime, so local and CI chains may expose different test symbols.
    await expect(dialog.locator('.room-release-terms')).toHaveText(/^0\.5 [A-Z][A-Z0-9]*$/);
    await expect(guest.getByTestId('access-warning')).toHaveCount(0);
    expect(await guest.locator('audio.native-player-source').first().getAttribute('src')).toBe(originalSource);
    expect(await guest.locator('.catalogue-card[data-selected="true"] .catalogue-card-open').innerText()).toBe(selectedTitle);
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(keyRequests);
    await guest.screenshot({ path: testInfo.outputPath('guest-release-details.png'), animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Stay in room', exact: true }).click();
    await expect(protectedAction).toBeFocused();
    // Artist release actions must use the same read-only inspection path.
    await guest
      .getByTestId('track-card')
      .filter({ hasText: 'E2E Protected Room Track' })
      .getByRole('button', { name: 'Dotify Room Host', exact: true })
      .click();
    await protectedAction.click();
    await expect(dialog).toBeVisible();
    expect(await guest.locator('audio.native-player-source').first().getAttribute('src')).toBe(originalSource);
    await dialog.getByRole('button', { name: 'Leave and open track', exact: true }).click();
    const exit = guest.getByRole('dialog', { name: 'Leave this room?', exact: true });
    // At 390px the confirmation slides up from below the viewport. Exercise
    // both choices on the presented sheet, without a fixed delay or retries.
    const presented = () => expect.poll(() => exit.evaluate(sheet => sheet.getAnimations().some(animation => animation.playState === 'running'))).toBe(false);
    await presented();
    await exit.getByRole('button', { name: 'Stay in room', exact: true }).click();
    await expect(exit).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /^Return to room/ })).toBeVisible();
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(keyRequests);
    await protectedAction.click();
    await dialog.getByRole('button', { name: 'Leave and open track', exact: true }).click();
    await presented();
    await exit.getByRole('button', { name: 'Leave room', exact: true }).click();
    await expect(exit).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(guest.getByTestId('room-code')).toHaveCount(0);
    await expect(guest.getByTestId('access-warning')).toHaveCount(0);
    await expect(guest.getByRole('button', { name: 'Unlock listening', exact: true })).toBeVisible();
    await expect(guest.locator('audio.native-player-source').first()).toHaveJSProperty('paused', true);
    await expect(page.getByTestId('room-code')).toHaveText(code);
  } finally {
    await guestContext.close();
  }
});

for (const blocked of [false, true]) {
  test(`wallet address stays private until requested and collection is reachable (clipboard blocked: ${blocked})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(deny => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(text: string) {
            if (deny) throw new DOMException('Denied', 'NotAllowedError');
            Reflect.set(window, '__copiedAddress', text);
          }
        }
      });
    }, blocked);
    await page.goto('/artists?e2eArtist=happy');
    await expect(page.locator('.wallet-pill-disconnect')).not.toBeVisible();
    await page.locator('.wallet-pill-open').click();
    const wallet = page.getByRole('dialog', { name: 'Your wallet' });
    const address = wallet.locator('code').first();
    await expect(address).not.toBeVisible();
    await expect(wallet.getByText('Disconnect', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => Reflect.get(window, '__copiedAddress'))).toBeUndefined();
    await wallet.getByRole('button', { name: 'Copy wallet address' }).click();
    if (blocked) {
      await expect(wallet.getByRole('status')).toHaveText('Select and copy the address below.');
      await expect(address).toBeVisible();
    } else {
      await expect(wallet.getByRole('status')).toContainText('Copied');
      await expect(address).not.toBeVisible();
      await wallet.getByText('Address and network').click();
      expect(await page.evaluate(() => Reflect.get(window, '__copiedAddress'))).toBe(await address.textContent());
    }
    await expect(address).toHaveText(/^0x[0-9a-f]{40}$/i);
    expect(await wallet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(wallet).toHaveCount(0);
    await page.locator('.wallet-pill-open').click();
    await expect(address).not.toBeVisible();
    await wallet.getByRole('button', { name: /Your collection/ }).click();
    await expect(wallet).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Your collection', exact: true })).toBeFocused();
  });
}
