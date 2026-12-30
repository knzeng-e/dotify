import { expect, test, type Page } from '@playwright/test';

const studio = '/artists?e2eArtist=happy';
const real = 'Demo allowance · real upload';
const example = 'My artist account · local simulation';
const confirm = 'Simulate storage for this track only';
const finished = 'Storage simulation complete. This test didn’t publish the track or give listeners access.';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const panel = (page: Page) => page.getByRole('tabpanel');

async function open(page: Page, language: 'en' | 'fr' = 'en') {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(lang => {
    localStorage.setItem('dotify.language', lang);
    // Seed a registered fixture directly. No registration or wallet prompt.
    const key = 'dotify:e2e:artist-publish';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({ runtimeCreated: true }));
  }, language);
  await page.goto(studio);
  await openChoice(page, language);
}

async function openChoice(page: Page, language: 'en' | 'fr' = 'en') {
  await button(page, language === 'fr' ? 'Publier un titre' : 'Publish a track').click();
  const heading = language === 'fr' ? 'Quel quota de stockage utiliser ?' : 'Whose storage allowance?';
  await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  await expect(panel(page).locator('input')).toHaveCount(0);
  await expect(panel(page).getByTestId('publish-release-button')).toHaveCount(0);
}

async function capture(page: Page, name: string) {
  const box = panel(page).locator('.funding-panel');
  await expect(box).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await box.screenshot({ path: test.info().outputPath(name + '.png'), animations: 'disabled' });
}

async function checkWidth(page: Page) {
  expect(await panel(page).evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.beforeEach(async ({ baseURL, page }) => {
  const origin = new URL(baseURL!).origin;
  // Only serve the local Vite app and read-only fixtures. Even an unexpected
  // request must never reach an outside origin.
  await page.routeWebSocket(
    url => url.host !== new URL(origin).host,
    socket => socket.close()
  );
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/funding-rpc' && req.method() === 'POST') {
      const rpc = ({ id, method }: { id: number; method: string }) => {
        expect(method).not.toMatch(/sign|send|wallet|submit/i);
        const result = method === 'eth_chainId' ? '0x' + (420420417).toString(16) : method === 'eth_getLogs' ? [] : '0x0';
        return { jsonrpc: '2.0', id, result };
      };
      const data = req.postDataJSON();
      return route.fulfill({ json: Array.isArray(data) ? data.map(rpc) : rpc(data) });
    }
    if (req.method() !== 'GET') return route.abort();
    return route.continue();
  });
});

test.afterEach(async ({ page }) => {
  const mock = await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_ARTIST_PUBLISH__'));
  expect(mock).toMatchObject({
    runtimeCreated: true,
    uploadRequests: { audio: 0, cover: 0, metadata: 0 },
    registerArtistTransactions: 0,
    registerTrackTransactions: 0,
    devAccountFallbackUsed: false,
    tracks: []
  });
});

test('the service editor requires an explicit choice and keeps a separate real draft', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await open(page);
  await checkWidth(page);
  await expect(button(page, real)).toHaveAccessibleDescription('Choosing a cover may make it public right away. You decide when to publish the track.');
  await capture(page, 'choice-en');
  await button(page, real).press('Enter');
  await expect(page.getByTestId('artist-audio-input')).toHaveCount(1);
  await expect(page.getByTestId('artist-cover-input')).toHaveCount(1);
  await button(page, 'Continue').click();
  await page.getByTestId('release-title-input').fill('Private draft title');
  await button(page, 'Change storage choice').click();
  await button(page, example).press('Enter');
  await expect(panel(page).locator('input[type=file]')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('Private draft title');
  await expect(panel(page)).toContainText('This simulation sends no files, uses no allowance and publishes nothing.');
  await expect(panel(page)).toContainText('66 operations for this track');
  await expect(page.getByText('33 for storage, 33 for the first renewal.')).toBeVisible();
  await expect(page.getByText('266 operations in all, including 200 kept in reserve.')).toBeVisible();
  await page.getByText('Storage details', { exact: true }).press('Enter');
  await expect(page.getByText('200 operations · 50,331,648 bytes')).toBeVisible();
  await expect(panel(page)).toContainText('33 operations · 1,454,699 bytes');
  await expect(panel(page)).toContainText('200 operations · 50,331,648 bytes');
  await expect(panel(page)).toContainText('266 operations in all');
  await expect(panel(page)).toContainText('Review on February 28, 2027');
  await checkWidth(page);
  await button(page, 'Decline').press('Enter');
  await expect(panel(page).locator('input')).toHaveCount(0);
  await button(page, example).click();
  await button(page, confirm).click();
  await expect(panel(page)).toContainText(finished);
  await button(page, 'Back to choices').click();
  await button(page, real).click();
  await expect(page.getByTestId('release-title-input')).toHaveValue('Private draft title');
  await page.getByRole('tab', { name: 'Tracks', exact: true }).click();
  await openChoice(page);
});

test('a lost reply survives reload and requires matching evidence and fresh consent', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  await button(page, example).click();
  await page.getByRole('radio', { name: '12 months' }).check();
  await expect(panel(page)).toContainText('Review on August 31, 2027');
  await page.getByRole('radio', { name: 'Lose the second reply' }).check();
  await button(page, confirm).click();
  await expect(panel(page)).toContainText('1 confirmed · 1 to check');
  await page.reload();
  await openChoice(page);
  await button(page, example).click();
  await expect(panel(page)).toContainText('1 confirmed · 1 to check');
  await expect(button(page, confirm)).toHaveCount(0);
  await expect(button(page, 'Start a new simulation')).toHaveCount(0);
  await button(page, 'Check again').click();
  await button(page, 'Check again').click();
  await expect(panel(page)).toContainText('Still no matching receipt. Nothing was resent.');
  await expect(panel(page)).toContainText('1 confirmed · 1 to check');
  await checkWidth(page);
  await button(page, 'Stop for now').click();
  await button(page, example).click();
  await button(page, 'Simulate a matching receipt after 24 hours').click();
  await expect(panel(page)).toContainText('2 of 66 operations confirmed');
  await expect(panel(page)).toContainText('32 storage operations and 32 prepayments left');
  await expect(panel(page)).toContainText('Review on September 1, 2027');
  await checkWidth(page);
  await capture(page, 'resume-en');
  await button(page, 'Decline').click();
  await button(page, example).click();
  await expect(panel(page)).toContainText('2 of 66 operations confirmed');
  await button(page, 'Simulate the remaining 64 operations').click();
  await expect(panel(page)).toContainText(finished);
  await expect(panel(page)).toContainText('66 of 66 operations confirmed');
  await expect(panel(page).locator('input[type=file]')).toHaveCount(0);
});

test('French narrow view names the payer, forecast and limits of a completed simulation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await open(page, 'fr');
  await expect(button(page, 'Quota de la démo · envoi réel')).toHaveAccessibleDescription(
    'Ta pochette peut devenir publique dès sa sélection. Tu choisis quand publier le titre.'
  );
  await checkWidth(page);
  await capture(page, 'choice-fr');
  await button(page, 'Mon compte artiste · simulation locale').click();
  await expect(panel(page)).toContainText('Faire le point le 28 février 2027');
  await expect(panel(page)).toContainText('ne consomme aucun quota');
  await expect(panel(page)).toContainText('peuvent continuer après cette date');
  await checkWidth(page);
  await expect(page.getByRole('radio', { name: 'Sans incident' })).toBeChecked();
  await capture(page, 'review-fr');
  await page.getByText('Détail du quota', { exact: true }).click();
  await expect(page.getByText(/200 opérations · 50.331.648 octets/)).toBeVisible();
  await checkWidth(page);
  await button(page, 'Simuler le stockage de ce titre uniquement').click();
  await expect(panel(page)).toContainText('Simulation du stockage terminée. Ce test n’a pas publié le titre ni ouvert l’écoute.');
  await checkWidth(page);
});
