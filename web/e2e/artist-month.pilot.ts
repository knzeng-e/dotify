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
  await expect(button('Acheter Plein ciel · 0,50 CASH')).toBeVisible();
  await button('S’abonner pour un mois').click();
  const dialog = page.getByRole('dialog', { name: 'Un mois avec Naya' });
  await expect(dialog).toContainText('Simulation uniquement');
  await expect(dialog).toContainText('Naya Studio');
  await expect(dialog).toContainText('Le renouvellement est manuel.');
  await expect(dialog).toContainText('Réserver ce crédit n’envoie aucun paiement à Naya.');
  await expect(dialog.getByRole('button', { name: /Réserver 2,00 CASH/ })).toBeEnabled();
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

for (const french of [true, false]) {
  test('A copy travels with its balance, never with someone else’s proof · ' + (french ? 'FR mobile' : 'EN desktop'), async ({ page }) => {
    test.setTimeout(90000);
    page.setDefaultTimeout(12000);
    await page.setViewportSize(french ? { width: 375, height: 812 } : { width: 1400, height: 950 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(lang => localStorage.setItem('dotify.language', lang), french ? 'fr' : 'en');
    await page.route('**/*', route => (['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
    const text = (en: string, fr: string) => (french ? fr : en);
    const button = (en: string, fr: string) => page.getByRole('button', { name: text(en, fr), exact: true });
    const field = (en: string, fr: string) => page.getByRole('textbox', { name: text(en, fr), exact: true });
    const me = button('You', 'Moi');
    const dialog = page.getByRole('dialog');
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const check = async (selector: string, step: string) => {
      const element = page.locator(selector);
      await expect(element).toBeVisible();
      expect(await element.evaluate(el => el.clientWidth >= el.scrollWidth - 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
      if (process.env.DOTIFY_REVIEW_DIR)
        await element.screenshot({ path: process.env.DOTIFY_REVIEW_DIR + '/' + step + '-' + text('en', 'fr') + '.png', animations: 'disabled' });
    };
    await page.goto('/');
    await me.click();
    await button('Reserve credit', 'Réserver du crédit').click();
    await page.getByText('Studio · Naya', { exact: true }).click();
    if (french) {
      // Exercise an artist's stricter policy in one walkthrough. The other accepts an attested account.
      const studio = page.locator('.month-studio[open]');
      const recording = studio.locator('summary').filter({ hasText: 'Les voix du soir' });
      await recording.click();
      await studio.getByRole('combobox', { name: 'Vérification', exact: true }).selectOption({ label: 'Preuve d’humanité · Full' });
      await studio.getByRole('button', { name: 'Enregistrer les conditions', exact: true }).click();
      await recording.click();
    }
    await page.locator('.month-studio[open]').getByText(text('Holder offers', 'Avantages des détenteurs'), { exact: true }).click();
    await field('Extension price per track in CASH', 'Prix de la recharge par titre en CASH').fill('0.25');
    await field('Offer for all your copies', 'Avantage pour tous tes exemplaires').fill(text('Concert · 20% off', 'Concert · une place'));
    if (french) await page.locator('.month-studio[open]').getByRole('combobox', { name: 'Quand en profiter' }).selectOption('event');
    await button('Save holder options', 'Enregistrer les avantages').click();
    await page.locator('.month-studio[open]').getByText(text('Build an album', 'Composer un album'), { exact: true }).click();
    await field('Album title', 'Titre de l’album').fill('Les deux rives');
    await field('Album price in CASH', 'Prix de l’album en CASH').fill('1.10');
    for (const name of ['Sur le quai', 'Plein ciel', 'Les voix du soir', 'Estuaire']) {
      await page.getByRole('checkbox', { name: text('Add ' + name + ' to the album', 'Ajouter « ' + name + ' » à l’album'), exact: true }).check();
    }
    await button('Move Plein ciel up', 'Monter « Plein ciel »').click();
    await page.getByRole('checkbox', { name: text('Include Les voix du soir in the purchase', 'Inclure « Les voix du soir » dans l’achat') }).check();
    await check('.album-builder[open]', 'builder');
    await button('Preview album', 'Aperçu de l’album').click();
    await expect(dialog.getByRole('listitem').first()).toContainText('Plein ciel');
    await button('Publish this album', 'Publier cet album').click();
    await button('View Naya', 'Voir Naya').click();
    await check('.album-offer', 'album');
    await button('Review album · 1.10 CASH', 'Voir l’achat · 1,10 CASH').click();
    await expect(dialog).toContainText(text('Outside the purchase', 'Hors achat'));
    await expect(dialog).toContainText(text('Account check · Lite or Full', 'Preuve d’humanité · Full'));
    await expect(dialog).toContainText(text('4 downloads', '4 téléchargements'));
    await check('.edition-review', 'review');
    const confirm = button('Confirm purchase · 1.10 CASH', 'Confirmer l’achat · 1,10 CASH');
    await expect(confirm).toHaveCount(0);
    const later = dialog.getByRole('checkbox');
    await later.check();
    await expect(confirm).toBeEnabled();
    await later.uncheck();
    await expect(confirm).toHaveCount(0);
    await button('Verify before purchase', 'Vérifier avant l’achat').click();
    await button('Confirm purchase · 1.10 CASH', 'Confirmer l’achat · 1,10 CASH').click();
    await expect(page.getByText(text('Owned · You → My copies', 'Dans ta collection · Moi → Mes exemplaires'))).toBeVisible();
    await me.click();
    const take = async () => {
      await button('Download Les voix du soir', 'Télécharger « Les voix du soir »').click();
      const [download] = await Promise.all([page.waitForEvent('download'), button('Save test file', 'Enregistrer le fichier test').click()]);
      expect(download.suggestedFilename()).toMatch(/^Dotify-demo-/);
      expect(await download.failure()).toBeNull();
      await download.delete();
    };
    await expect(page.locator('.copy-row')).toHaveCount(3);
    const testFile = '**/e2e/fixtures/continuity-tone.mp3';
    await page.route(testFile, r => r.fulfill({ status: 503, body: 'Unavailable' }), { times: 1 });
    await button('Download Les voix du soir', 'Télécharger « Les voix du soir »').click();
    await button('Save test file', 'Enregistrer le fichier test').click();
    await expect(dialog.getByRole('alert')).toContainText(text('Download unavailable', 'Téléchargement indisponible'));
    await page.keyboard.press('Escape');
    await expect(page.locator('.copy-row .slots')).toHaveText([/4 (of|sur) 4/, /4 (of|sur) 4/, /4 (of|sur) 4/]);
    await take();
    await button('Transfer copy', 'Céder cet exemplaire').click();
    await expect(dialog).toContainText('3 / 4');
    await check('.edition-review', 'gift');
    await button('Confirm transfer to Ari', 'Confirmer la cession à Ari').click();
    await expect(page.locator('.copy-card')).toHaveCount(0);
    const wallet = page.getByRole('combobox', { name: text('Test wallet', 'Portefeuille de démo') });
    await wallet.selectOption('Ari');
    await expect(button('Download Les voix du soir', 'Télécharger « Les voix du soir »')).toHaveCount(0);
    // The recipient is not subscribed and has no proof. Only the gated track stays locked.
    await button('Download Plein ciel', 'Télécharger « Plein ciel »').click();
    const [included] = await Promise.all([page.waitForEvent('download'), button('Save test file', 'Enregistrer le fichier test').click()]);
    expect(await included.failure()).toBeNull();
    await included.delete();
    await expect(button('Download Les voix du soir', 'Télécharger « Les voix du soir »')).toHaveCount(0);
    await button('Verify for Les voix du soir', 'Vérifier pour « Les voix du soir »').click();
    await expect(dialog).toContainText(text('Account check · Lite or Full', 'Preuve d’humanité · Full'));
    await button('Simulate verification', 'Simuler la vérification').click();
    await expect(page.locator('.copy-card')).toContainText(text('3 of 4', '3 sur 4'));
    for (let i = 0; i < 3; i++) await take();
    await expect(page.locator('.copy-card')).toContainText(text('0 of 4', '0 sur 4'));
    await expect(page.locator('.holder-offer')).toContainText('Concert');
    await check('.copy-card', 'certificate');
    await button('Show copy', 'Présenter mon exemplaire').click();
    await expect(dialog).toContainText(text('Your balance and downloads stay the same.', 'Ton crédit et tes téléchargements restent intacts.'));
    await check('.edition-review', 'holder');
    await button('Check holder', 'Utiliser mon entrée').click();
    await expect(page.locator('.copy-card')).toContainText(text('0 of 4', '0 sur 4'));
    await button('Transfer copy', 'Céder cet exemplaire').click();
    if (french) await expect(dialog).toContainText('Entrée déjà utilisée');
    await button('Confirm transfer to First listener', 'Confirmer la cession à Premier compte').click();
    await wallet.selectOption('demo-listener');
    await page.reload();
    await me.click();
    await expect(button('Show copy', 'Présenter mon exemplaire')).toHaveCount(french ? 0 : 1);
    await button('Extend Les voix du soir · 0.25 CASH', 'Recharger « Les voix du soir » · 0,25 CASH').click();
    await button('Confirm extension · 0.25 CASH', 'Confirmer la recharge · 0,25 CASH').click();
    await expect(page.locator('.copy-row .slots')).toHaveText([/3 (of|sur) 4/, /4 (of|sur) 4/, /4 (of|sur) 4/]);
    await expect(page.locator('.copy-card')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}
