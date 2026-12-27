import { expect, test } from '@playwright/test';
import { changeLanguage } from './fixtures/change-language';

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

test('the French room menu preserves presence, wallet access and the chat draft as text grows', async ({ page }, info) => {
  await page.setViewportSize({ width: 367, height: 768 });
  await page.goto(fixture);
  await page.getByRole('button', { name: 'Open a room' }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
  await page.getByLabel('Your name or nickname').fill('Maëlle');
  await page.getByRole('button', { name: 'Open the room' }).click();
  const draft = page.getByRole('textbox', { name: 'Message the room' });
  await draft.fill('On écoute ensemble ?');
  await draft.blur();
  await changeLanguage(page, 'fr');
  const menu = page.getByRole('button', { name: 'Menu de la salle', exact: true });
  const share = page.getByRole('button', { name: 'Partager la salle' });
  const presence = page.locator('.room-presence-label');
  await expect(presence).toHaveText('Tu animes');
  await expect(menu.getByText('Menu')).toBeVisible();
  await expect(share).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fermer la salle' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('room-host-fr.png'), animations: 'disabled' });
  await menu.click();
  const sheet = page.getByRole('dialog', { name: 'Menu de la salle' });
  await expect(sheet.getByRole('button', { name: 'Modifier la salle' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Fermer la salle' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('room-menu-fr.png'), animations: 'disabled' });
  await sheet.getByRole('button', { name: /Portefeuille.*Connexion/ }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator('.wallet-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  // Layout can switch after focus has already returned to the opener.
  // Exercise that order in both directions, without relying on frame timing.
  await page.setViewportSize({ width: 932, height: 362 });
  await expect(menu).toBeHidden();
  await expect(share).toBeFocused();
  const edit = page.getByRole('button', { name: 'Modifier la salle', exact: true });
  await edit.focus();
  await expect(edit).toBeFocused();
  await page.setViewportSize({ width: 430, height: 932 });
  await expect(edit).toBeHidden();
  await expect(share).toBeFocused();
  // Rotating a large phone can replace the opener with direct actions.
  // Keep the keyboard in the room header, even after handing off to Wallet.
  for (const wallet of [false, true]) {
    await page.setViewportSize({ width: 430, height: 932 });
    await menu.click();
    await expect(sheet).toBeVisible();
    if (wallet) {
      await sheet.getByRole('button', { name: /Portefeuille.*Connexion/ }).click();
      await expect(page.locator('.wallet-modal')).toBeVisible();
    }
    await page.setViewportSize({ width: 932, height: 362 });
    await page.keyboard.press('Escape');
    await expect(share).toBeFocused();
    await expect(menu).toBeHidden();
  }
  await expect(page.getByRole('textbox', { name: 'Écrire à la salle' })).toHaveValue('On écoute ensemble ?');
  await expect(page.locator('audio').first()).toHaveJSProperty('paused', false);
  for (const [width, scale, height = 768] of [
    [320, 100, 640],
    [367, 150],
    [367, 200],
    [320, 200],
    [720, 150, 450],
    [1024, 150]
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(size => {
      document.documentElement.style.fontSize = size + '%';
    }, scale);
    await expect(menu).toBeVisible();
    await expect.poll(() => presence.evaluate(label => label.clientWidth > 0 && label.scrollWidth <= label.clientWidth)).toBe(true);
    const header = page.locator('.room-header');
    await expect.poll(() => header.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    const tip = page.locator('.player-stage .contribution-action');
    await expect(tip).toBeVisible();
    await expect
      .poll(() => tip.evaluate(button => button.getBoundingClientRect().right <= button.closest('.player-stage')!.getBoundingClientRect().right))
      .toBe(true);
    if (height === 640) await expect(page.getByRole('log').locator('.room-chat-empty')).toBeInViewport({ ratio: 0.99 });
    if (scale === 200) {
      const input = page.getByRole('textbox', { name: 'Écrire à la salle' });
      await input.scrollIntoViewIfNeeded();
      await expect(input).toBeInViewport({ ratio: 0.99 });
    }
  }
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

test('the catalogue leaves room for titles, artists and options as text grows', async ({ page }) => {
  await page.setViewportSize({ width: 367, height: 705 });
  await page.goto(fixture);
  const card = page.getByTestId('track-card').filter({ hasText: 'E2E Public Room Track' });
  await expect(card).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const enlarged of [false, true]) {
    if (enlarged) {
      await page.setViewportSize({ width: 320, height: 640 });
      await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
      await page.getByRole('button', { name: 'Show all tracks' }).click();
      await expect(page.locator('.catalogue-grid')).toHaveCSS('grid-template-columns', /^[\d.]+px$/);
    }
    await card.scrollIntoViewIfNeeded();
    const title = card.getByTestId('track-card-open');
    await expect(title).toHaveText('E2E Public Room Track');
    expect(await title.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    for (const selector of ['.catalogue-card-open', '.artist-text-button', '.catalogue-options']) {
      const bounds = (await card.locator(selector).boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(enlarged ? 320 : 367);
    }
  }
});

test('French search, track options and settings keep a readable title and a reachable close control', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(fixture);
  await expect(page.getByTestId('track-card').first()).toBeVisible();
  await changeLanguage(page, 'fr');
  await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
  await page.evaluate(() => document.fonts.ready);
  for (const trigger of ['.lagon-shortcuts button', '.catalogue-options', '.settings-trigger']) {
    if (trigger === '.settings-trigger') await page.getByRole('button', { name: 'Moi', exact: true }).click();
    await page.locator(trigger).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const close = dialog.locator('.library-close, .modal-close');
    await expect(close).toBeInViewport({ ratio: 0.99 });
    const lines = await dialog
      .locator('h2')
      .first()
      .evaluate(el => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      });
    expect(lines).toBeLessThanOrEqual(trigger === '.catalogue-options' ? 4 : 1);
    await close.click();
    await expect(dialog).toHaveCount(0);
  }
  await page.setViewportSize({ width: 367, height: 768 });
  await page.evaluate(() => (document.documentElement.style.fontSize = ''));
  const name = page.locator('#listener-alias');
  await name.fill('Lou');
  await page.locator('.listening-profile form button').click();
  await expect(name).toHaveValue('Lou');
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
