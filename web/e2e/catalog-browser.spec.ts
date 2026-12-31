import { mockPaseo } from './helpers/listeningRequests';
import { expect, test } from '@playwright/test';

for (const width of [390, 1440]) {
  test(`catalog row, search and all-tracks view work at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockPaseo(page);
    await page.goto('/?e2eRoom=public&e2eCatalog=wide');
    const catalog = page.getByRole('region', { name: 'Music catalog' });
    await expect(page.getByTestId('track-card')).toHaveCount(13);
    await catalog.scrollIntoViewIfNeeded();
    expect(await catalog.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
    if (width <= 768) {
      await expect(page.getByRole('button', { name: 'Next tracks', exact: true })).toBeHidden();
      await catalog.focus();
      await catalog.press('ArrowRight');
    } else await page.getByRole('button', { name: 'Next tracks', exact: true }).click();
    await expect.poll(() => catalog.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    await catalog.focus();
    await catalog.press('Home');
    await expect.poll(() => catalog.evaluate(element => element.scrollLeft)).toBeLessThanOrEqual(2);
    if (width > 768) await expect(page.getByRole('button', { name: 'Previous tracks', exact: true })).toBeDisabled();
    await catalog.press('End');
    await expect.poll(() => catalog.evaluate(element => element.scrollWidth - element.clientWidth - element.scrollLeft)).toBeLessThanOrEqual(2);
    if (width > 768) await expect(page.getByRole('button', { name: 'Next tracks', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Show all tracks', exact: true }).click();
    await expect(catalog).toHaveAttribute('data-layout', 'grid');
    await expect(page.getByTestId('track-card')).toHaveCount(13);
    await page.getByRole('button', { name: 'Show as a row', exact: true }).click();
    const search = page.getByRole('searchbox', { name: 'Find a track or artist' });
    await search.fill('7 sélectión');
    await expect(page.getByTestId('track-card')).toHaveCount(1);
    await expect(catalog).toContainText('Session selection 7');
    await search.fill('nothing matching');
    await expect(catalog).toContainText('No tracks match');
    await page.getByRole('button', { name: 'Clear music search' }).click();
    await expect(search).toBeFocused();
    await expect(page.getByTestId('track-card')).toHaveCount(13);
    await catalog.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('.catalogue-section').evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
    await page
      .getByTestId('track-card')
      .first()
      .evaluate(element => element.scrollIntoView({ block: 'center', inline: 'start', behavior: 'instant' }));
    await page.screenshot({ path: testInfo.outputPath(`catalog-${width}.png`) });
    await search.fill('Protected Room');
    await expect(page.getByTestId('track-card')).toContainText('0.5 PAS');
    await page.getByTestId('track-card-open').click();
    await expect(page.getByTestId('locked-player-state')).toBeVisible();
  });
}

test('an empty directory leaves Music uncluttered and Rooms is still one tap away', async ({ page }) => {
  await page.goto('/?e2eRoom=public');
  await expect(page.getByTestId('track-card').first()).toBeVisible();
  await expect(page.locator('.live-section')).toHaveCount(0);
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await expect(page.locator('.rooms-landing-focused')).toBeVisible();
});

test.describe('Turkish browser locale', () => {
  test.use({ locale: 'tr-TR' });

  test('catalog row search matches uppercase and lowercase titles and artists consistently', async ({ page }) => {
    // Browser locale emulation does not consistently update String's default
    // locale on every runner. Exercise native Turkish casing deterministically.
    await page.addInitScript(() => {
      const lower = String.prototype.toLocaleLowerCase;
      String.prototype.toLocaleLowerCase = function (locales?: string | string[]) {
        return lower.call(this, locales ?? 'tr-TR');
      };
    });
    await page.goto('/?e2eRoom=public');
    await expect(page.getByTestId('track-card')).toHaveCount(3);
    // Verify this browser really uses Turkish case rules for the old code path.
    expect(await page.evaluate(() => 'PUBLIC'.toLocaleLowerCase())).toBe('publıc');
    const search = page.getByRole('searchbox', { name: 'Find a track or artist' });
    for (const query of ['public', 'PUBLIC']) {
      await search.fill(query);
      await expect(page.getByTestId('track-card')).toHaveCount(1);
      await expect(page.getByTestId('track-card')).toContainText('E2E Public Room Track');
    }
    for (const query of ['dotify room host', 'DOTIFY ROOM HOST']) {
      await search.fill(query);
      await expect(page.getByTestId('track-card')).toHaveCount(2);
    }
  });
});

test('new covers expose responsive browser hints while legacy cards remain compatible', async ({ page }) => {
  const requested = new Set<string>();
  const webp = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACwAQCdASoCAAIAAUAmJaACdLoABdQAAP6k15FIsZW//DlP/DlP/DlP+F/AAA==', 'base64');
  await page.route('**/ipfs/bafy-e2e-cover/cover/**', async route => {
    requested.add(new URL(route.request().url()).pathname);
    await route.fulfill({ status: 200, contentType: 'image/webp', body: webp });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eRoom=public&e2eResponsiveCover=on');

  const image = page.getByTestId('track-card').filter({ hasText: 'E2E Public Room Track' }).locator('img');
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveAttribute('loading', 'lazy');
  await expect(image).toHaveAttribute('decoding', 'async');
  await expect(image).toHaveAttribute('sizes', '(max-width: 520px) 42vw, 190px');
  await expect(image).toHaveAttribute('srcset', /cover\/64\.webp 64w.*cover\/640\.webp 640w/);
  await expect(image).toHaveAttribute('data-cover-loaded', 'true');
  await expect.poll(() => Array.from(requested).some(path => /\/cover\/(64|160|320|640)\.webp$/.test(path))).toBe(true);
});

test('cached artwork stays visible and resumes native loading if its blob cannot be displayed', async ({ page }) => {
  const cid = `bafy${'a'.repeat(50)}`;
  const webp = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACwAQCdASoCAAIAAUAmJaACdLoABdQAAP6k15FIsZW//DlP/DlP/DlP+F/AAA==', 'base64');
  const fetched = new Set<string>();
  await page.route(`**/ipfs/${cid}/cover/**`, route => {
    fetched.add(new URL(route.request().url()).pathname);
    return route.fulfill({
      status: 200,
      contentType: 'image/webp',
      body: webp,
      headers: { 'access-control-allow-origin': '*' }
    });
  });
  await page.goto('/?e2eRoom=public&e2eCachedCover=on');
  const image = page.getByTestId('track-card').filter({ hasText: 'E2E Public Room Track' }).locator('img');
  await image.scrollIntoViewIfNeeded();
  await expect(image).toHaveAttribute('src', /^blob:/);
  await expect(image).toHaveAttribute('data-cover-loaded', 'true');
  await expect(image).toHaveCSS('opacity', '1');
  // A bad blob must recover at the same measured size. Falling back to
  // the largest upload would silently undo the catalogue's transfer budget.
  const pixels = await image.evaluate(node => node.getBoundingClientRect().width * Math.min(devicePixelRatio, 2));
  expect(pixels).toBeGreaterThan(0);
  const width = [64, 160, 320, 640].find(size => size >= pixels) ?? 640;
  const path = `/ipfs/${cid}/cover/${width}.webp`;
  expect(fetched.has(path)).toBe(true);
  await image.dispatchEvent('error');
  await expect.poll(() => image.evaluate(node => new URL((node as HTMLImageElement).src).pathname)).toBe(path);
  await expect(image).toHaveAttribute('data-cover-loaded', 'true');
  await expect(image).toHaveCSS('opacity', '1');
});

test('a flat legacy directory recovers its real artwork after the recorded nested path returns 404', async ({ page }) => {
  const webp = Buffer.from('UklGRjgAAABXRUJQVlA4ICwAAACwAQCdASoCAAIAAUAmJaACdLoABdQAAP6k15FIsZW//DlP/DlP/DlP+F/AAA==', 'base64');
  await page.route('**/ipfs/bafy-e2e-cover/**', route =>
    route.fulfill(route.request().url().includes('/cover/') ? { status: 404, body: 'Not found' } : { status: 200, contentType: 'image/webp', body: webp })
  );
  await page.goto('/?e2eRoom=public&e2eResponsiveCover=on');
  const image = page.getByTestId('track-card').filter({ hasText: 'E2E Public Room Track' }).locator('img');
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(image).toHaveAttribute('src', /\/bafy-e2e-cover\/640\.webp$/);
});
