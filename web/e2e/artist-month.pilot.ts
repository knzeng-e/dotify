import { test, expect } from '@playwright/test';

test('French rehearsal keeps following, a single and a month distinct before any approval', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' || url.hostname === 'localhost' ? route.continue() : route.abort();
  });
  await page.goto('/');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Moi').click();
  await expect(page.getByRole('heading', { name: 'Crédit d’écoute' })).toBeVisible();
  await expect(button('Réserver du crédit')).toBeVisible();
  await button('Voir Naya').click();
  await expect(button('Suivre gratuitement')).toBeVisible();
  await expect(button('Acheter Plein ciel · 0.50 CASH')).toBeVisible();
  await button('S’abonner pour un mois').click();
  const dialog = page.getByRole('dialog', { name: 'Un mois avec Naya' });
  await expect(dialog).toContainText('Simulation uniquement');
  await expect(dialog).toContainText('Naya Studio');
  await expect(dialog).toContainText('Le renouvellement est manuel.');
  await expect(dialog).toContainText('Réserver ce crédit n’envoie aucun paiement à Naya.');
  await expect(dialog.getByRole('button', { name: /Réserver 2.00 CASH/ })).toBeEnabled();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
});

for (const purchase of [true, false])
  test('host month survives reload, expiry with permanent purchase ' + purchase, async ({ page, browser }) => {
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    page.setDefaultTimeout(16000);
    await page.goto('/', { waitUntil: 'commit' });
    await button('You').click();
    await button('Reserve credit').click();
    await button('View Naya').click();
    await button('Subscribe for one month').click();
    await page.getByRole('button', { name: /Confirm simulated payment/ }).click();
    await button('Check payment').click();
    await page.reload({ waitUntil: 'commit' });
    await button('You').click();
    await button('View Naya').click();
    await button('Verify access').click();
    await expect(page.getByText(/Active until/)).toBeVisible();
    await expect(page.getByText(/3.00 CASH available/)).toBeVisible();
    if (purchase) {
      await button('Buy Plein ciel · 0.50 CASH').click();
      await expect(page.getByText(/You can already listen/)).toBeVisible();
      await button('Confirm purchase · 0.50 CASH').click();
      await expect(page.getByText(/Purchased · yours/)).toBeVisible();
    }
    await button('Music').click();
    await button('Open a room').first().click();
    await page.getByRole('button', { name: /Select Plein ciel/ }).click();
    await page.getByLabel('Your name or nickname').fill('Room host');
    await button('Open the room').click();
    const code = page.getByTestId('room-code');
    await expect(code).toHaveText(/[A-Z0-9]{4,}/, { timeout: 16000 });
    const room = (await code.textContent())!.trim();
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await guest.goto('/#/rooms/' + room, { waitUntil: 'commit' });
      await guest.getByLabel('Your name or nickname').fill('Room guest');
      await guest.getByRole('button', { name: 'Join and listen' }).click();
      await expect(guest.getByTestId('room-code')).toHaveText(room);
      await expect(guest.getByTestId('player-access-price')).toContainText('Live room stream');
      await expect(guest.getByTestId('access-warning')).toHaveCount(0);
      await expect(page.getByTestId('locked-player-state')).toHaveCount(0);
      await expect
        .poll(
          () =>
            guest
              .locator('.persistent-audio > audio')
              .evaluate((a: HTMLAudioElement) => a.srcObject instanceof MediaStream && a.srcObject.getAudioTracks().some(t => t.readyState === 'live')),
          { timeout: 10000 }
        )
        .toBe(true);
      const local = page.locator('.persistent-audio span audio');
      await expect(local).toHaveAttribute('src', /^(blob:|.*continuity-tone)/);
      const playingSource = await local.getAttribute('src');
      await page.clock.setFixedTime(new Date(Date.now() + 35 * 86400000));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      if (purchase) {
        await expect(local).toHaveAttribute('src', playingSource!);
        await expect(page.getByTestId('access-warning')).toHaveCount(0);
      } else {
        await expect(page.getByTestId('access-warning')).toBeVisible();
        await expect(local).not.toHaveAttribute('src', /^(blob:|.*continuity-tone)/);
      }
      await expect(code).toHaveText(room);
      await expect(guest.getByTestId('room-code')).toHaveText(room);
      await expect(guest.getByTestId('access-warning')).toHaveCount(0);
    } finally {
      await guest.close();
    }
  });

test('mobile artist can add a single price and listener can buy without a month', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'commit' });
  await button('You').click();
  await page.getByText('Mobile Money · Gabon simulation').click();
  await button('Get quote').click();
  await button('Confirm simulated top-up').click();
  await page.reload({ waitUntil: 'commit' });
  await button('You').click();
  await page.getByText('Mobile Money · Gabon simulation').click();
  await button('Check top-up').click();
  await expect(page.getByText(/Main purse · 10.00/)).toBeVisible();
  await button('Reserve credit').click();
  await page.getByText('Studio · Sola', { exact: true }).click();
  await page.locator('summary').filter({ hasText: 'Bord de mer' }).click();
  await page.getByRole('checkbox', { name: 'Also sell this track separately' }).check();
  await page.getByRole('textbox', { name: 'Single price in CASH' }).fill('0.45');
  await button('Save terms').click();
  await button('Music').click();
  await button('Libreville').click();
  await expect(button('Discover Naya')).toBeVisible();
  await expect(button('Discover Sola')).toHaveCount(0);
  await button('You').click();
  await button('View Sola').click();
  await button('Buy Bord de mer · 0.45 CASH').click();
  await button('Cancel').click();
  await expect(page.getByText(/5.00 CASH available/)).toBeVisible();
  await button('Buy Bord de mer · 0.45 CASH').click();
  await button('Confirm purchase · 0.45 CASH').click();
  await expect(page.getByText(/4.55 CASH available/)).toBeVisible();
  await page.reload({ waitUntil: 'commit' });
  await button('You').click();
  await expect(page.getByText(/Bord de mer · Purchased for 0.45 CASH/)).toBeVisible();
  await button('View Sola').click();
  await expect(button('Subscribe for one month')).toBeEnabled();
  await expect(page.getByText(/Purchased · yours/)).toBeVisible();
  await expect(button('Buy Bord de mer · 0.45 CASH')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('mobile verification stays in the player and starts audio only on Play', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'commit' });
  await page.getByRole('button', { name: /^View listening options for Les voix du soir/ }).click();
  await button('Verify access').click();
  await page.keyboard.press('Escape');
  await expect(button('Verify access')).toBeFocused();
  await button('Verify access').click();
  await button('Simulate verification').click();
  await expect(page.getByTestId('locked-player-state')).toHaveCount(0);
  await expect(button('Play').first()).toBeEnabled();
  await button('Play').first().click();
  await expect(page.locator('.persistent-audio span audio')).toHaveAttribute('src', /^(blob:|.*continuity-tone)/);
  await expect(page.locator('.persistent-audio span audio')).toHaveJSProperty('paused', false, { timeout: 16000 });
  await expect(button('Pause').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('the player offers a month or a single, with a separate credit reservation', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/', { waitUntil: 'commit' });
  await page.getByRole('button', { name: /^View listening options for Plein ciel/ }).click();
  await button('One month · 2.00 CASH').click();
  await expect(page.getByRole('dialog')).toContainText('Naya Studio');
  await button('Cancel').click();
  await button('Buy · 0.50 CASH').click();
  await button('Reserve 0.50 CASH from main purse').click();
  await expect(page.getByRole('dialog')).toContainText('Credit reserved');
  await button('Cancel').click();
  await expect(page.getByTestId('locked-player-state')).toBeVisible();
  await button('Buy · 0.50 CASH').click();
  await button('Confirm purchase · 0.50 CASH').click();
  await expect(page.getByTestId('locked-player-state')).toHaveCount(0);
  await expect(page.getByTestId('player-access-price')).toContainText('Purchased');
  await button('Play').first().click();
  await expect(page.locator('.persistent-audio span audio')).toHaveJSProperty('paused', false, { timeout: 16000 });
  await expect(button('Pause').first()).toBeVisible();
});

test('withdrawal requires confirmation and leaves the rehearsal catalog intact on cancel', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/', { waitUntil: 'commit' });
  await button('You').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  const summary = page.locator('summary').filter({ hasText: 'Plein ciel' });
  await expect(summary).toContainText('0.50 CASH');
  await summary.click();
  await button('Withdraw').click();
  await expect(button('Cancel')).toBeFocused();
  await button('Cancel').click();
  await expect(button('Save terms')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await button('Withdraw').click();
  await button('Confirm withdrawal').click();
  await expect(summary).toContainText('withdrawn');
});

test('a subscription can be checked and activated without leaving the player', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto('/', { waitUntil: 'commit' });
  await page.getByRole('button', { name: /^View listening options for Bord de mer/ }).click();
  await button('One month · 1.00 CASH').click();
  await button('Reserve 1.00 CASH from main purse').click();
  const review = page.getByRole('dialog');
  await expect(review).toContainText('Credit reserved');
  expect(await review.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button('Confirm simulated payment · 1.00 CASH').click();
  await expect(button('One month · 1.00 CASH')).toHaveCount(0);
  await button('Check payment').click();
  await button('Verify access').click();
  await expect(page.getByTestId('player-access-price')).toHaveText('Included this month');
  await expect(button('Play').first()).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
