import { expect, test } from '@playwright/test';

const fixture = '/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on';
for (const width of [320, 390, 768, 1440]) {
  test(`Lagon keeps the playing source when browsing at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 320 ? 650 : 844 });
    await page.goto(fixture, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('data-dotify-preview', 'lagon');
    await expect(page.getByTestId('track-card').first()).toBeVisible();
    await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(9, 14, 22)');
    await page.evaluate(() => document.fonts.ready);
    const credit = page.getByRole('button', { name: /Toile · Le fil/ });
    const scene = page.locator('.canvas-scene img');
    await scene.evaluate((img: HTMLImageElement) => img.decode());
    expect(await scene.evaluate((img: HTMLImageElement) => img.naturalWidth === img.naturalHeight)).toBe(width <= 768);
    await page.locator('.lagon-hero').screenshot({ path: testInfo.outputPath('le-fil.png'), animations: 'disabled' });
    await page.screenshot({ path: testInfo.outputPath('discover.png'), animations: 'disabled' });
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    const audio = page.locator('audio').first();
    await expect(audio).toHaveJSProperty('paused', false);
    const original = await audio.elementHandle();
    const start = await audio.evaluate(element => element.currentTime);
    const favorite = page.locator('.player-track-heading .favorite-action');
    await expect(favorite).toHaveAccessibleName('Save E2E Public Room Track on this device');
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    const invite = page.locator('.solo-room-invite button');
    await expect(invite).toHaveCSS('border-radius', '19px');
    await expect(page.locator('.transport-play')).toHaveCSS('color', 'rgb(5, 38, 45)');
    await expect(page.locator('html')).toHaveJSProperty('scrollWidth', width);
    await page.screenshot({ path: testInfo.outputPath('solo.png'), animations: 'disabled', fullPage: true });
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (width <= 768) await page.getByRole('button', { name: 'Back to Music', exact: true }).click();
    else await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
    await expect(page.locator('.player-dock-play')).toBeVisible();
    const dockFavorite = page.locator('.player-dock .favorite-action');
    await expect(dockFavorite).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).not.toHaveAttribute('data-player-motion', 'close');
    await page.screenshot({ path: testInfo.outputPath('favorite-dock.png'), animations: 'disabled' });
    await dockFavorite.click();
    await expect(dockFavorite).toHaveAttribute('aria-pressed', 'false');
    await credit.locator('.lucide-eye').click();
    const artwork = page.getByRole('dialog', { name: 'Le fil' });
    await expect(artwork).toBeVisible();
    await expect(artwork).toContainText('Generated with ImageGen');
    await artwork.locator('img').evaluate(img => img.decode());
    await expect(audio).toHaveJSProperty('paused', false);
    await page.screenshot({ path: testInfo.outputPath('artwork.png'), animations: 'disabled' });
    await page.keyboard.press('Escape');
    await expect(credit).toBeFocused();
    await page.locator('.catalogue-card .artist-text-button').first().click();
    await expect(page.locator('.catalogue-grid')).toHaveCount(0);
    await expect(page.locator('.player-dock-play')).toBeVisible();
    await expect(audio).toHaveJSProperty('paused', false);
    expect(await audio.evaluate((element, source) => element === source, original)).toBe(true);
    await expect.poll(() => audio.evaluate(element => element.currentTime)).toBeGreaterThan(start);
  });
}

test('opening a link-only room from the playing work is reversible and keeps its position', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Reflect.set(window, 'locationReads', 0);
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        watchPosition: () => {
          Reflect.set(window, 'locationReads', Reflect.get(window, 'locationReads') + 1);
          return 1;
        },
        clearWatch: () => {}
      }
    });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text: string) => Reflect.set(window, 'copiedLink', text) } });
  });
  await page.goto(fixture + '&e2eCapture=web-audio');
  const open = page.locator('.lagon-hero').getByRole('button', { name: 'Open a room', exact: true });
  await page.getByRole('button', { name: /^Play Second room track by/ }).click();
  const audio = page.locator('audio.native-player-source').first();
  await expect.poll(() => audio.evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0.4);
  await audio.evaluate(el => {
    const a = el as HTMLAudioElement;
    const src = a.currentSrc;
    const position = a.currentTime;
    const events: string[] = [];
    for (const type of ['pause', 'emptied', 'seeking', 'abort', 'ended']) a.addEventListener(type, () => events.push(type));
    Reflect.set(window, 'continuity', () => ({
      same: a === document.querySelector('audio.native-player-source'),
      source: a.currentSrc === src,
      advancing: !a.paused && a.currentTime > position,
      events
    }));
  });
  const check = () => page.evaluate(() => Reflect.get(window, 'continuity')());
  const unchanged = { same: true, source: true, advancing: true, events: [] };
  await page.getByRole('button', { name: 'Back to Music', exact: true }).click();
  // Let the catalog restore the selected card before aiming at the invitation.
  await expect(page.locator('.player-dock-play')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-player-motion', 'close');
  await open.click();
  const setup = page.getByRole('dialog', { name: 'Open a room' });
  await expect(setup.locator('.create-room-preview strong')).toHaveText('Second room track');
  await expect(setup.getByRole('radio', { name: 'Link only', exact: true })).toBeChecked();
  await setup.getByRole('radio', { name: 'Nearby', exact: true }).check();
  await setup.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(setup).toHaveCount(0);
  await expect(page.getByTestId('room-code')).toHaveCount(0);
  await expect(page.locator('.player-dock-title')).toHaveText('Second room track');
  await expect.poll(check).toEqual(unchanged);
  await page.getByRole('button', { name: 'Join by link', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect.poll(check).toEqual(unchanged);
  await open.click();
  await expect(setup.getByRole('radio', { name: 'Link only', exact: true })).toBeChecked();
  await setup.getByLabel('Your name or nickname').fill('Maya');
  await setup.getByRole('button', { name: 'Open the room' }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{6}/);
  await expect(page.locator('.track-copy h2')).toHaveText('Second room track');
  await expect.poll(check).toEqual(unchanged);
  await page.getByRole('button', { name: 'Share room', exact: true }).click();
  const share = page.getByRole('dialog', { name: 'Listen together' });
  await share.getByRole('button', { name: 'Copy link', exact: true }).click();
  const link = await share.locator('.room-share-link').textContent();
  expect(link).toContain('#/rooms/' + (await page.getByTestId('room-code').textContent()));
  await expect.poll(() => page.evaluate(() => Reflect.get(window, 'copiedLink'))).toBe(link);
  expect(await page.evaluate(() => Reflect.get(window, 'locationReads'))).toBe(0);
  expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(0);
});

test('classic development comparison applies to one URL only', async ({ page }) => {
  await page.goto(fixture + '&ui=classic', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('track-card').first()).toBeVisible();
  await expect(page.locator('.lagon-hero')).toHaveCount(0);
  await expect(page.locator('html')).toHaveCSS('background-color', 'rgb(5, 13, 26)');
  await page.goto(fixture, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.lagon-hero')).toBeVisible();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#090e16');
});

test('cover hover reveals the correct action and respects reduced motion', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?e2eRoom=public&e2eCatalog=wide');
  const cover = page.getByRole('button', { name: /^Play E2E Public Room Track by/ });
  await expect(cover.locator('.track-artwork-action')).toHaveCSS('opacity', '0');
  await cover.hover();
  await expect(cover.locator('.track-artwork-action')).toHaveCSS('opacity', '1');
  await expect(cover.locator('.lucide-play')).toBeVisible();
  await expect(cover.locator('img')).toHaveCSS('transform', /matrix\(1\.055,/);
  await page.screenshot({ path: testInfo.outputPath('cover-hover.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const locked = page.getByRole('button', { name: /^View listening options for E2E Protected Room Track by/ });
  await locked.hover();
  await expect(locked.locator('.track-artwork-action')).toHaveCSS('opacity', '1');
  await expect(locked.locator('.lucide-arrow-right')).toBeVisible();
  await expect(locked.locator('img')).toHaveCSS('transform', 'none');
  await expect(cover.locator('.track-artwork-action')).toHaveCSS('opacity', '0');
});

test('Lagon track options keep favorites local and search across artists and tracks', async ({ page }, info) => {
  await page.goto('/?e2eRoom=public&e2eCatalog=wide');
  const menu = page.getByRole('button', { name: 'Options for E2E Public Room Track', exact: true });
  await menu.click();
  const dialog = page.getByRole('dialog', { name: 'E2E Public Room Track' });
  await expect(dialog.getByRole('button', { name: 'Listen solo' })).toBeVisible();
  await dialog.getByRole('button', { name: /Save .* on this device/ }).click();
  await page.screenshot({ path: info.outputPath('options.png') });
  await dialog.getByRole('button', { name: 'Send a gift' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.getByRole('button', { name: 'Close gift' }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await page.reload();
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await page.getByRole('button', { name: 'My favorites' }).click();
  await expect(page.getByTestId('track-card')).toHaveCount(1);
  await menu.click();
  await expect(dialog.getByRole('button', { name: /Save .* on this device/ })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: /Track info/ }).click();
  await expect(page.getByRole('dialog', { name: 'Track info' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('/');
  await page.getByRole('searchbox', { name: 'Find a room, track or artist' }).fill('Dotify Room Host');
  const search = page.getByRole('dialog', { name: 'Search' });
  await expect(search.getByRole('heading', { name: 'Artists' })).toBeVisible();
  await expect(search.getByRole('heading', { name: 'Tracks' })).toBeVisible();
  await search.getByRole('button', { name: /E2E Public Room Track/ }).click();
  await expect(dialog).toBeVisible();
  await expect(page.locator('.player-dock')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Open a room' }).click();
  await expect(page.getByRole('dialog')).toContainText('E2E Public Room Track');
});
