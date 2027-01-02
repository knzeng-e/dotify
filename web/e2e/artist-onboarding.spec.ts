import { expect, test } from '@playwright/test';
import { mockPaseo } from './helpers/listeningRequests';

for (const width of [320, 390, 1440]) {
  test(`an artist can finish a press during a same-network check at ${width}px`, async ({ page }) => {
    const french = width === 320;
    if (french) await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
    let confirmNetwork!: () => void;
    await mockPaseo(
      page,
      new Promise<void>(resolve => {
        confirmNetwork = resolve;
      })
    );
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto('/artists?e2eArtist=happy');
    const name = page.getByTestId('artist-name-input');
    const consent = page.getByLabel(french ? /Je comprends et j’accepte/ : /I understand and consent/i);
    const create = page.getByTestId('create-artist-profile');
    const status = page.locator('.registration-status');
    await name.fill('E2E Artist');
    await expect(create).toBeDisabled();
    await consent.check();
    await expect(create).toBeEnabled();
    await expect(status).toHaveCount(0);
    await create.hover();

    // Hold only the second directory lookup. Unlike locator.click(), a
    // real press cannot follow a button that moves after pointerdown.
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 500));
    await page.mouse.down();
    const before = await create.boundingBox();
    expect(before).not.toBeNull();
    confirmNetwork();
    await expect(status).toHaveText(french ? 'Vérification de ton espace artiste' : 'Checking your artist space');
    await expect(name).toHaveValue('E2E Artist');
    await expect(consent).toBeChecked();
    await expect(create).toBeEnabled();
    expect(await create.boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const transactions = () => page.evaluate(() => window.__DOTIFY_E2E_ARTIST_PUBLISH__?.registerArtistTransactions ?? 0);
    expect(await transactions()).toBe(0);
    if (width === 1440) {
      // Releasing elsewhere cancels the gesture. A fresh press can still
      // complete while the status disappears.
      await page.mouse.move(2, 2);
      await page.mouse.up();
      expect(await transactions()).toBe(0);
      await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
      await page.mouse.down();
      await page.clock.runFor(100);
      await expect(status).toHaveCount(0);
      expect(await create.boundingBox()).toEqual(before);
    }
    await page.mouse.up();
    await page.clock.resume();
    await expect(page.getByRole('dialog')).toContainText(french ? 'Profil créé' : 'Artist registered');
    expect(await transactions()).toBe(1);
  });
}
