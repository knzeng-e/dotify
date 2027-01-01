import { expect, test } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`prepared release recovery requires explicit confirmation and preserves cancel at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    // The recovery preview reads public artwork only. No live network required.
    const covers: URL[] = [];
    await page.route('**/api/assets/**', route => {
      covers.push(new URL(route.request().url()));
      return route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'image/webp',
        body: Buffer.from(
          'UklGRnQAAABXRUJQVlA4IGgAAABwCACdASqgAKAAPm02mUmkIyKhIGgAgA2JaW7hdfAAO6HVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbJiHVUmyYh1VJsmIdVSbIIAAP7/Rz7FXr//4Vr+Vr+Vq4//HQj8IAAAAAAAAA==',
          'base64'
        )
      });
    });
    const relative: string[] = [];
    page.on('request', request => {
      if (/\/(?:e2e\/fixtures\/)?bafy[^/]+\/cover\//.test(request.url()) && !request.url().includes('/api/assets/ipfs/')) relative.push(request.url());
    });
    await page.goto('/e2e/fixtures/prepared-release.html');
    await page.getByRole('button', { name: 'Show conflict' }).click();
    await page.getByRole('button', { name: 'Review prepared track', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Restore your track details?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Thot Nzeng');
    if (process.env.VITE_DOTIFY_API_URL) {
      await expect.poll(() => covers.length).toBeGreaterThan(0);
      await expect
        .poll(() => dialog.locator('.prepared-release-heading img').evaluate(image => (image as HTMLImageElement).currentSrc.startsWith('data:')))
        .toBe(false);
      await expect(dialog.locator('.prepared-release-heading img')).toHaveJSProperty('complete', true);
      for (const url of covers) {
        expect(url.origin).toBe(new URL(process.env.VITE_DOTIFY_API_URL).origin);
        expect(url.pathname).toMatch(/^\/api\/assets\/ipfs\/bafykbzacedkn3434glr32ntnw2eaopqkwdiio7mhk2k4uqbgqkd5cgaoukxz6\/cover\/(64|160|320|640)\.webp$/);
      }
    }
    expect(relative).toEqual([]);
    await expect(dialog).toContainText('1.21 PAS');
    await expect(dialog).toContainText('100%');
    await expect(page.getByTestId('restores')).toHaveText('0');
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath(`prepared-release-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Keep current draft', exact: true }).last().click();
    await expect(page.getByTestId('draft')).toHaveText('Current unsaved values');
    await page.getByRole('button', { name: 'Show conflict' }).click();
    await page.getByRole('button', { name: 'Review prepared track', exact: true }).click();
    await page.getByRole('button', { name: 'Use prepared track', exact: true }).click();
    await expect(page.getByTestId('restores')).toHaveText('1');
    await expect(page.getByTestId('draft')).toContainText('Bulletin pilot - 8s');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}
for (const change of ['account', 'chain', 'audio', 'runtime', 'disconnect']) {
  test(`stale feedback cannot restore after ${change} changes`, async ({ page }) => {
    await page.goto('/e2e/fixtures/prepared-release.html');
    await page.getByRole('button', { name: 'Show conflict' }).click();
    await page.evaluate(id => document.getElementById(id)!.click(), change === 'disconnect' ? 'disconnect' : `switch-${change}`);
    await page.getByRole('button', { name: 'Review prepared track', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Restore your track details?' })).toHaveCount(0);
    await expect(page.getByTestId('restores')).toHaveText('0');
  });
}
test('an open preview expires when the artist account changes', async ({ page }) => {
  await page.goto('/e2e/fixtures/prepared-release.html');
  await page.getByRole('button', { name: 'Show conflict' }).click();
  await page.getByRole('button', { name: 'Review prepared track', exact: true }).click();
  await page.evaluate(() => document.getElementById('switch-account')!.click());
  await expect(page.getByRole('dialog', { name: 'Restore your track details?' })).toHaveCount(0);
  await expect(page.getByTestId('restores')).toHaveText('0');
});
