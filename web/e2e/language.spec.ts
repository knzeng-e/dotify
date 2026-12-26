import { expect, test, type Page } from '@playwright/test';

const fixture = '/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on';
function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true });
}
async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const width of [320, 390, 1440]) {
  test(`the language changes during a listen without losing the draft at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 678 : 900 });
    await page.goto(fixture);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByRole('button', { name: /^Play Second room track by/ }).click();
    const audio = page.locator('audio.native-player-source').first();
    await expect(audio).toHaveJSProperty('paused', false);
    const handle = await audio.elementHandle();
    await audio.evaluate(element => {
      for (const event of ['pause', 'emptied', 'abort', 'ended', 'loadstart']) {
        element.addEventListener(event, () => element.setAttribute('data-interrupted', event));
      }
    });
    if (width <= 768) await button(page, 'Back to Music').click();
    await button(page, 'You').click();
    const draft = page.locator('#listener-alias');
    await draft.fill('Music');
    await button(page, 'Settings').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAccessibleName('Settings');
    await page.getByRole('radio', { name: 'Français' }).check();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(dialog).toHaveAccessibleName('Réglages');
    await expect(page.getByRole('radio', { name: 'Français' })).toBeChecked();
    await fits(page);
    await page.screenshot({ path: info.outputPath('settings-fr.png'), animations: 'disabled' });
    await button(page, 'Fermer les réglages').click();
    await expect(dialog).toHaveCount(0);
    await expect(button(page, 'Réglages')).toBeFocused();
    await expect(draft).toHaveValue('Music');
    await expect(button(page, 'Mes favoris')).toBeVisible();
    await fits(page);
    await page.screenshot({ path: info.outputPath('you-fr.png'), animations: 'disabled' });
    await button(page, 'Musique').click();
    await expect(page.getByRole('heading', { name: 'Nouveautés' })).toBeVisible();
    await expect(page.locator('.live-section')).toHaveCount(0);
    await expect(page.locator('.player-dock')).toContainText('Second room track');
    await expect(audio).toHaveJSProperty('paused', false);
    await expect(audio).not.toHaveAttribute('data-interrupted', /.+/);
    expect(await audio.evaluate((node, original) => node === original, handle)).toBe(true);
    await fits(page);
    await page.screenshot({ path: info.outputPath('music-fr.png'), animations: 'disabled' });
    await button(page, 'Chercher de la musique').click();
    const search = page.getByRole('dialog', { name: 'Rechercher' });
    const query = search.getByRole('searchbox', { name: 'Une salle, un titre, un artiste…' });
    await query.fill('Second room track');
    await expect(search.getByRole('heading', { name: 'Titres' })).toBeVisible();
    await expect(search.getByRole('button', { name: /Second room track/ })).toBeVisible();
    await query.fill('Une très longue recherche sans résultat pour vérifier la mise en page des petits écrans');
    await expect(search).toContainText('Aucun résultat.');
    await fits(page);
    await button(page, 'Fermer la recherche').click();
    await expect(audio).not.toHaveAttribute('data-interrupted', /.+/);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page).toHaveTitle(/La musique nous relie/);
    const connect = page.locator('button.wallet-pill:visible span');
    await expect(connect).toHaveText('Connexion');
    expect(await connect.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await button(page, 'Moi').click();
    await button(page, 'Réglages').click();
    await page.getByRole('radio', { name: 'English' }).check();
    await page.keyboard.press('Escape');
    await expect(button(page, 'My favorites')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle(/Let the music/);
  });
}

test('language stays usable if this device will not retain the choice', async ({ page }) => {
  await page.addInitScript(() => {
    const { getItem, setItem } = Storage.prototype;
    Storage.prototype.getItem = function (name) {
      if (name === 'dotify.language') throw new Error('private');
      return getItem.call(this, name);
    };
    Storage.prototype.setItem = function (name, value) {
      if (name === 'dotify.language') throw new Error('private');
      return setItem.call(this, name, value);
    };
  });
  await page.goto(fixture);
  await button(page, 'You').click();
  await button(page, 'Settings').click();
  await page.getByRole('radio', { name: 'Français' }).check();
  await button(page, 'Fermer les réglages').click();
  await expect(button(page, 'Musique')).toBeVisible();
  await page.reload();
  await expect(button(page, 'Music')).toBeVisible();
});

test.describe('a French device', () => {
  test.use({ locale: 'fr-GA' });
  test('opens in French and shares an explicit choice between tabs', async ({ context, page }) => {
    await page.goto(fixture);
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(button(page, 'Connexion')).toBeVisible();
    const second = await context.newPage();
    await second.goto(fixture);
    await expect(button(second, 'Musique')).toBeVisible();
    await button(page, 'Moi').click();
    await button(page, 'Réglages').click();
    await page.getByRole('radio', { name: 'English' }).check();
    await expect(button(second, 'Music')).toBeVisible();
    await expect(second.locator('html')).toHaveAttribute('lang', 'en');
    await second.reload();
    await expect(button(second, 'Connect')).toBeVisible();
    await second.close();
  });
});
