import { expect, test, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return route.continue();
    if (url.hostname !== 'eth-rpc-testnet.polkadot.io') return route.abort();
    const request = route.request().postDataJSON();
    if (request?.method !== 'eth_chainId') return route.abort();
    await route.fulfill({ json: { jsonrpc: '2.0', id: request.id, result: `0x${(420420417).toString(16)}` } });
  });
});

test('the artist sees personal listening options while the release information keeps the public price', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eClassic=bulletin-author&e2eAuthor=first');
  const card = page.getByTestId('track-card');
  await expect(card).toContainText('Your track');
  await expect(card).not.toContainText('0.5 PAS');
  await expect(page.getByTestId('track-card-open')).toHaveAccessibleName(/Your track/);
  await card.getByRole('button', { name: /Options for Deterministic/ }).click();
  const options = page.getByRole('dialog');
  await expect(options).toContainText('Your track');
  await expect(options.getByRole('button', { name: 'Listen solo', exact: true })).toBeEnabled();
  await expect(options.getByRole('button', { name: /^Pay / })).toHaveCount(0);
  await options.getByRole('button', { name: 'Track info' }).click();
  await page.getByText('Listening & support', { exact: true }).click();
  await expect(page.locator('.release-access-summary')).toContainText('0.5 PAS');
  expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
});

function counters(page: Page) {
  return page.evaluate(() => {
    const state = window.__DOTIFY_E2E_CLASSIC_UNLOCK__;
    return { requests: state?.fullKeyRequests ?? 0, payments: state?.paymentAttempts ?? 0, completed: state?.completedKeyRequests ?? 0 };
  });
}

test.describe('French catalog', () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
  });

  test('on mobile the artist can check the public price separately from personal access', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?e2eClassic=bulletin-author&e2eAuthor=first');
    await expect(page.getByTestId('track-card-open')).toHaveAccessibleName('Ouvrir Deterministic Classic Unlock de Dotify Test Artist, Ton titre');
    await page.getByRole('button', { name: 'Options de Deterministic Classic Unlock' }).click();
    const options = page.getByRole('dialog');
    await expect(options).toContainText('Ton titre');
    await expect(options.getByRole('button', { name: 'Écouter en solo' })).toBeEnabled();
    await expect(options.getByRole('button', { name: /^Payer / })).toHaveCount(0);
    await options.getByRole('button', { name: 'Fiche du titre' }).click();
    await page.getByText('Écoute et soutien', { exact: true }).click();
    await expect(page.locator('.release-access-summary')).toContainText(/Tarif public.*0,5 PAS/);
    await expect(page.getByText('Ton titre · Aucun paiement requis')).toBeVisible();
    expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  });

  test('a listener can review the native quote and beneficiaries without paying', async ({ page }) => {
    await page.goto('/?e2eClassic=bulletin-author');
    await expect(page.getByTestId('track-card')).toContainText('0,5 PAS');
    await page.getByTestId('track-card-open').click();
    await page.locator('.listening-choice .choice-action').click();
    const gate = page.getByTestId('access-warning');
    await expect(gate).toContainText('Débloquer l’écoute');
    await expect(gate).toContainText('Répartition du paiement');
    await expect(gate.getByTestId('classic-unlock-button')).toHaveAccessibleName('Payer 0,5 PAS pour débloquer Deterministic Classic Unlock');
    expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  });

  test('a changed quote explains the interruption in French without submitting', async ({ page }) => {
    await page.goto('/?e2eClassic=changed-price');
    await expect(page.getByTestId('track-card')).toContainText('0,5 PAS');
    await page.getByTestId('track-card-open').click();
    await page.locator('.listening-choice .choice-action').click();
    await page.getByTestId('classic-unlock-button').click();
    const status = page.getByTestId('unlock-transaction-status');
    await expect(status).toContainText('Vérifier les conditions d’écoute');
    await expect(status).toContainText('Aucun paiement n’a été envoyé.');
    expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  });

  test('a voluntary gift stays distinct from paid access', async ({ page }, info) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/?e2eClassic=bulletin-author');
    await page.getByRole('button', { name: 'Options de Deterministic Classic Unlock' }).click();
    await page.getByRole('button', { name: 'Faire un don' }).click();
    const gift = page.getByRole('dialog');
    await expect(gift).toContainText('Ton don va à l’artiste ou aux bénéficiaires de son choix. Il ne débloque pas l’écoute.');
    await expect(gift.getByRole('heading', { name: /^Don pour / })).toBeVisible();
    await page.screenshot({ path: info.outputPath('don-fr.png'), animations: 'disabled' });
    await expect(gift.getByRole('button', { name: 'Vérifier le don' })).toBeVisible();
    const field = gift.getByLabel('Montant du don (PAS)');
    const suggested = gift.getByRole('button', { name: '0,5 PAS', exact: true });
    await suggested.click();
    await expect(suggested).toHaveAttribute('aria-pressed', 'true');
    await expect(field).toHaveValue('0,5');
    await field.fill('0,25');
    await expect(field).toHaveValue('0,25');
    expect(await gift.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  });

  test('the profile keeps its release and favorite when the language changes elsewhere', async ({ page }) => {
    await page.goto('/?e2eClassic=bulletin-author&e2eAuthor=first');
    await page.getByTestId('track-card').getByRole('button', { name: 'Dotify Test Artist', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dotify Test Artist' })).toBeVisible();
    const release = page.locator('#artist-featured-release');
    await expect(release).toContainText('Ton titre');
    const favorite = page.getByRole('button', { name: 'Ajouter Deterministic Classic Unlock aux favoris sur cet appareil' });
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => {
      const key = 'dotify.language';
      localStorage.setItem(key, 'en');
      window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage, oldValue: 'fr', newValue: 'en' }));
    });
    await expect(release).toContainText('Your track');
    await expect(page.getByRole('button', { name: 'Save Deterministic Classic Unlock on this device' })).toHaveAttribute('aria-pressed', 'true');
    expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  });
});

async function expectArtistPlayer(page: Page) {
  await expect(page.locator('.track-copy')).toContainText('Your track');
  await expect(page.getByTestId('access-warning')).toHaveCount(0);
  await expect(page.getByTestId('locked-player-state')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unlock listening' })).toHaveCount(0);
  await expect(page.getByTestId('classic-unlock-button')).toHaveCount(0);
}

test('connecting the original artist in an open player replaces the price with an explicit Play action', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-author&e2eAuthor=first&e2eGift=connect');
  await expect(page.getByTestId('track-card')).toContainText('0.5 PAS');
  await page.getByTestId('track-card-open').click();
  await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
  await page.getByRole('button', { name: 'Choose account' }).click();
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  await expectArtistPlayer(page);
  await expect(page.locator('audio[src]')).toHaveCount(0);
  expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
  await page.locator('.transport-play').click();
  await expect(page.locator('audio').first()).toHaveAttribute('src', /^data:audio\/wav/);
  expect(await counters(page)).toEqual({ requests: 1, payments: 0, completed: 1 });
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(page.locator('.track-copy')).not.toContainText('Your track');
  await expect(page.locator('audio[src]')).toHaveCount(0);
});

test('a switch to the artist retires another listener’s open receipt without asking for a key', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-account-switch&e2eAuthor=second');
  await expect(page.getByTestId('track-card')).toContainText('0.5 PAS');
  await page.getByTestId('track-card-open').click();
  await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
  await expect(page.getByTestId('classic-unlock-button')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:change-account')));
  await expectArtistPlayer(page);
  await expect(page.locator('.transport-play')).toBeEnabled();
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  const dock = page.locator('.player-dock');
  await expect(dock.locator('.dock-own-release')).toBeVisible();
  await expect(dock.getByRole('button', { name: 'Unlock', exact: true })).toHaveCount(0);
  await expect(dock.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
});

test('the solo queue distinguishes a personal release from another artist’s locked track', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-author&e2eAuthor=first&e2eRoom=public&e2eCatalog=artist');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  await expect(page.getByTestId('track-card').filter({ hasText: 'Deterministic Classic Unlock' })).toContainText('Your track');
  await page.getByRole('button', { name: /^Open Échos du large/ }).click();
  await expect(page.getByTestId('locked-player-state')).toBeVisible();
  await page.getByRole('button', { name: 'Queue', exact: true }).click();
  const choice = page.getByRole('button', { name: 'Open Deterministic Classic Unlock, Your track' });
  await expect(choice).toContainText('Your track');
  await expect(choice).not.toContainText('0.5 PAS');
  expect(await counters(page)).toEqual({ requests: 0, payments: 0, completed: 0 });
});

for (const [scenario, requests] of [
  ['bulletin-artist-denied', 0],
  ['bulletin-key-denied', 3]
] as const) {
  test(`the artist can retry but cannot play or buy on ${scenario}`, async ({ page }) => {
    await page.goto(`/?e2eClassic=${scenario}&e2eAuthor=first`);
    await expect(page.getByTestId('track-card')).toContainText('Your track');
    await page.getByTestId('track-card-open').click();
    await expect(page.getByTestId('playback-failure')).toHaveAttribute('data-kind', 'access-not-confirmed', { timeout: 10_000 });
    await expectArtistPlayer(page);
    await expect(page.locator('audio[src]')).toHaveCount(0);
    expect(await counters(page)).toEqual({ requests, payments: 0, completed: 0 });
  });
}

test('disconnecting the artist before the key arrives leaves the player silent', async ({ page }) => {
  await page.goto('/?e2eClassic=bulletin-key-pending&e2eAuthor=first');
  await expect(page.getByTestId('track-card')).toContainText('Your track');
  await page.getByTestId('track-card-open').click();
  await expect.poll(async () => (await counters(page)).requests).toBe(1);
  await page.getByRole('button', { name: 'Disconnect wallet', exact: true }).click();
  await expect(page.getByTestId('playback-failure')).toHaveAttribute('data-kind', 'account-required');
  await page.evaluate(() => window.dispatchEvent(new Event('dotify:e2e:release-key')));
  await expect.poll(() => counters(page)).toEqual({ requests: 1, payments: 0, completed: 1 });
  await expect(page.locator('.track-copy')).not.toContainText('Your track');
  await expect(page.locator('audio[src]')).toHaveCount(0);
});
