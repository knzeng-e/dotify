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
