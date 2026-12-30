import { test, expect, type Page } from '@playwright/test';

async function localOnly(page: Page) {
  await page.route('**/*', route => (['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort()));
}
test.beforeEach(async ({ page }) => localOnly(page));

test('French rehearsal keeps following, a single and a month distinct before any approval', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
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
      await button('Simulate purchase · 0.50 CASH').click();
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
      await localOnly(guest);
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
  await button('Simulate purchase · 0.45 CASH').click();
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
  await button('Simulate purchase · 0.50 CASH').click();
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
      if (process.env.DOTIFY_REVIEW_DIR) {
        // Keep the tested width for review. Expand only the capture height so
        // the fixed mobile bar cannot obscure choices below the first fold.
        const viewport = page.viewportSize()!;
        const height = await element.evaluate(el => el.scrollHeight + 240);
        if (height > viewport.height) {
          await page.setViewportSize({ width: viewport.width, height });
          await element.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        }
        try {
          await element.screenshot({ path: process.env.DOTIFY_REVIEW_DIR + '/' + step + '-' + text('en', 'fr') + '.png', animations: 'disabled' });
        } finally {
          if (height > viewport.height) await page.setViewportSize(viewport);
        }
      }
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
    const price = field('Album price in CASH', 'Prix de l’album en CASH');
    if (!french) await price.fill('1.10');
    for (const name of ['Sur le quai', 'Plein ciel', 'Les voix du soir', 'Estuaire']) {
      await page.getByRole('checkbox', { name: text('Add ' + name + ' to the album', 'Ajouter « ' + name + ' » à l’album'), exact: true }).check();
    }
    await button('Move Plein ciel up', 'Monter « Plein ciel »').click();
    if (french) await price.fill('1,10');
    const preview = button('Preview album', 'Aperçu de l’album');
    await check('.album-builder[open]', 'selection');
    await preview.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.album-builder[open]').getByRole('alert')).toContainText(text('Choose at least one track', 'inclus au moins un titre'));
    for (const name of ['Plein ciel', 'Sur le quai', 'Les voix du soir']) {
      const checkbox = page.getByRole('checkbox', { name: text('Include ' + name + ' in the purchase', 'Inclure « ' + name + ' » dans l’achat'), exact: true });
      await expect(checkbox).not.toBeChecked();
      await checkbox.check();
    }
    await expect(page.locator('.album-builder[open]').getByRole('alert')).toHaveCount(0);
    await check('.album-builder[open]', 'builder');
    await preview.click();
    await expect(dialog.getByRole('listitem').first()).toContainText('Plein ciel');
    await expect(dialog.getByText(text('Naya · 1.10 CASH', 'Naya · 1,10 CASH'), { exact: true })).toBeVisible();
    await expect(dialog.getByRole('listitem').last()).toContainText(text('Free listening', 'Écoute libre'));
    await expect(dialog).toContainText(
      text(
        'Each copy allows 4 downloads per included track. The balance follows the copy.',
        '4 téléchargements par titre inclus et par exemplaire. Une cession conserve le solde.'
      )
    );
    await check('.edition-review', 'publish');
    await button('Publish this album', 'Publier cet album').click();
    const studio = page.locator('.month-studio[open]');
    await studio.locator('summary').filter({ hasText: 'Estuaire' }).click();
    if (french) {
      await button('Withdraw', 'Retirer').click();
      await button('Confirm withdrawal', 'Confirmer le retrait').click();
    } else {
      await studio.getByRole('combobox', { name: 'Who can listen' }).selectOption('subscription');
      await button('Save terms', 'Enregistrer les conditions').click();
    }
    await button('View Naya', 'Voir Naya').click();
    const outside = page.locator('.album-offer').getByRole('listitem').last();
    const conditions = text('Listen with a subscription', 'Indisponible pour le moment');
    await expect(outside).toContainText(conditions);
    await expect(outside).not.toContainText(text('Free listening', 'Écoute libre'));
    if (french) await expect(outside.getByRole('button')).toBeDisabled();
    else await expect(outside.getByRole('button')).toBeEnabled();
    await check('.album-offer', 'album');
    await button('Review album · 1.10 CASH', 'Voir l’achat · 1,10 CASH').click();
    await expect(dialog.getByRole('listitem').last()).toContainText(conditions);
    await expect(dialog.getByRole('listitem').last()).not.toContainText(text('Free listening', 'Écoute libre'));
    await expect(dialog.getByText(text('Naya · 1.10 CASH', 'Naya · 1,10 CASH'), { exact: true })).toBeVisible();
    await expect(dialog.getByRole('checkbox')).toHaveAccessibleName(
      text('I’ll verify later. This track stays locked until then.', 'Je vérifierai plus tard. Ce titre restera bloqué d’ici là.')
    );
    await expect(dialog.getByText(text('Included in the purchase', 'Inclus dans l’achat'), { exact: true })).toHaveCount(3);
    await expect(dialog).toContainText(text('Outside the purchase', 'Hors achat'));
    await expect(dialog).toContainText(text('Account check · Lite or Full', 'Preuve d’humanité · Full'));
    await expect(dialog).toContainText(text('4 downloads', '4 téléchargements'));
    await expect(dialog.locator('.edition-notice')).toContainText(text('play or download “Les voix du soir”', 'écouter ou télécharger « Les voix du soir »'));
    await check('.edition-review', 'review');
    const confirm = button('Simulate purchase · 1.10 CASH', 'Simuler l’achat · 1,10 CASH');
    await expect(confirm).toHaveCount(0);
    const later = dialog.getByRole('checkbox');
    await later.check();
    await expect(confirm).toBeEnabled();
    await later.uncheck();
    await expect(confirm).toHaveCount(0);
    await button('Verify before purchase', 'Vérifier avant l’achat').click();
    await expect(dialog.locator('.edition-notice')).toHaveCount(0);
    await expect(dialog).toContainText(text('Verified in this rehearsal', 'Vérification simulée'));
    await button('Simulate purchase · 1.10 CASH', 'Simuler l’achat · 1,10 CASH').click();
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
    const copyId = await page.locator('.copy-card .copy-label span').innerText();
    await button('Transfer copy', 'Céder cet exemplaire').click();
    await expect(dialog).toContainText('3 / 4');
    await expect(dialog.locator('.copy-label')).toContainText('Naya');
    await expect(dialog.locator('.copy-label')).toContainText(copyId);
    await expect(dialog.getByRole('heading', { name: text('Downloads left', 'Téléchargements restants') })).toBeVisible();
    await expect(dialog.locator('.holder-offer')).toContainText(text('Concert · 20% off', 'Concert · une place'));
    await expect(dialog.locator('.holder-offer')).toContainText(text('Follows the copy', 'Une entrée par exemplaire'));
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
    await expect(dialog.locator('.copy-number')).toHaveText(copyId);
    await expect(dialog).toContainText(text('Your balance and downloads stay the same.', 'Ton crédit et tes téléchargements restent intacts.'));
    await check('.edition-review', 'holder');
    await button('Check holder', 'Utiliser mon entrée').click();
    await expect(page.locator('.copy-card')).toContainText(text('0 of 4', '0 sur 4'));
    const newEvent = page.getByRole('checkbox', { name: 'Nouvel événement · une nouvelle entrée par exemplaire' });
    const openOffers = async () => {
      await page.getByText('Studio · Naya', { exact: true }).click();
      await studio.getByText('Avantages des détenteurs', { exact: true }).click();
    };
    const balances = page.locator('.copy-row .slots');
    const afterTransfer = [/3 (of|sur) 4/, /4 (of|sur) 4/, /0 (of|sur) 4/];
    if (french) {
      await openOffers();
      await field('Offer for all your copies', 'Avantage pour tous tes exemplaires').fill('Concert · 20 h 30');
      await expect(newEvent).not.toBeChecked();
      await button('Save holder options', 'Enregistrer les avantages').click();
      await expect(page.locator('.copy-card .holder-offer')).toContainText('Entrée déjà utilisée');
      await expect(button('Show copy', 'Présenter mon exemplaire')).toHaveCount(0);
      await expect(balances).toHaveText(afterTransfer);
    }
    await button('Transfer copy', 'Céder cet exemplaire').click();
    if (french) {
      await expect(dialog).toContainText('Concert · 20 h 30');
      await expect(dialog).toContainText('Entrée déjà utilisée');
    }
    await button('Confirm transfer to First listener', 'Confirmer la cession à Premier compte').click();
    await wallet.selectOption('demo-listener');
    await page.reload();
    await me.click();
    await expect(balances).toHaveText(afterTransfer);
    await expect(button('Show copy', 'Présenter mon exemplaire')).toHaveCount(french ? 0 : 1);
    if (french) {
      await expect(page.locator('.copy-card .holder-offer')).toContainText('Entrée déjà utilisée');
      await openOffers();
      await newEvent.check();
      await button('Save holder options', 'Enregistrer les avantages').click();
      await expect(button('Show copy', 'Présenter mon exemplaire')).toBeEnabled();
      await expect(balances).toHaveText(afterTransfer);
    }
    await button('Extend Les voix du soir · 0.25 CASH', 'Recharger « Les voix du soir » · 0,25 CASH').click();
    await expect(dialog.locator('.copy-number')).toHaveText(copyId);
    await check('.edition-review', 'extension');
    await button('Simulate extension · 0.25 CASH', 'Simuler la recharge · 0,25 CASH').click();
    await expect(page.locator('.copy-row .slots')).toHaveText([/3 (of|sur) 4/, /4 (of|sur) 4/, /4 (of|sur) 4/]);
    await expect(page.locator('.copy-card')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test('transfer identifies which copy of the same single carries fewer downloads', async ({ page }) => {
  test.setTimeout(80000);
  await page.setViewportSize({ width: 360, height: 800 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const wallet = page.getByRole('combobox', { name: 'Test wallet' });
  const cards = page.locator('.copy-card');
  const dialog = page.getByRole('dialog');
  const buy = async () => {
    await button('View Naya').click();
    await button('Buy Plein ciel · 0.50 CASH').click();
    await button('Simulate purchase · 0.50 CASH').click();
    await button('You').click();
    await expect(cards).toHaveCount(1);
    return cards.locator('.copy-label span').innerText();
  };
  await page.goto('/');
  await button('You').click();
  await button('Reserve credit').click();
  const first = await buy();
  await button('Download Plein ciel').click();
  const [file] = await Promise.all([page.waitForEvent('download'), button('Save test file').click()]);
  expect(await file.failure()).toBeNull();
  await file.delete();
  await button('Transfer copy').click();
  await button('Confirm transfer to Ari').click();
  const second = await buy();
  expect(first).not.toBe(second);
  await wallet.selectOption('Ari');
  await button('Transfer copy').click();
  await button('Confirm transfer to First listener').click();
  await wallet.selectOption('demo-listener');
  await expect(cards).toHaveCount(2);
  for (const [id, balance] of [
    [first, '3 / 4'],
    [second, '4 / 4']
  ]) {
    const card = cards.filter({ hasText: id });
    await card.getByRole('button', { name: 'Download Plein ciel' }).click();
    await expect(dialog.locator('.copy-number')).toContainText(id);
    await page.keyboard.press('Escape');
    await card.getByRole('button', { name: 'Transfer copy' }).click();
    await expect(dialog.locator('.copy-label')).toContainText(id);
    await expect(dialog.locator('.copy-label')).toContainText('Naya');
    await expect(dialog.locator('.copy-balance')).toContainText(balance);
    await expect(dialog.locator('.holder-offer')).toHaveCount(0);
    await button('Cancel').click();
  }
});

test('an album draft drops a hidden sale choice when a track becomes free', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const studio = page.locator('.month-studio[open]');
  await page.goto('/');
  await button('You').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  await studio.getByText('Build an album', { exact: true }).click();
  await studio.getByRole('textbox', { name: 'Album title' }).fill('Entre deux rives');
  await studio.getByRole('textbox', { name: 'Album price in CASH' }).fill('1');
  for (const name of ['Plein ciel', 'Sur le quai']) {
    await studio.getByRole('checkbox', { name: 'Add ' + name + ' to the album' }).check();
    await studio.getByRole('checkbox', { name: 'Include ' + name + ' in the purchase' }).check();
  }
  await studio.locator('summary').filter({ hasText: 'Sur le quai' }).click();
  const who = studio.getByRole('combobox', { name: 'Who can listen' });
  await who.selectOption('free');
  await button('Save terms').click();
  await expect(studio.getByRole('checkbox', { name: 'Include Sur le quai in the purchase' })).toHaveCount(0);
  await button('Preview album').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('listitem').last()).toContainText('Free listening');
  await expect(dialog.getByRole('listitem').last()).toContainText('Sur le quai');
  await page.keyboard.press('Escape');
  await who.selectOption('subscription');
  await button('Save terms').click();
  await expect(studio.getByRole('checkbox', { name: 'Include Sur le quai in the purchase' })).not.toBeChecked();
  await expect(studio.getByRole('checkbox', { name: 'Include Plein ciel in the purchase' })).toBeChecked();
});

test('a listener with Lite can buy now and defer proof only for the Full title', async ({ page }) => {
  test.setTimeout(80000);
  await page.setViewportSize({ width: 375, height: 812 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const studio = page.locator('.month-studio[open]');
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await button('You').click();
  await button('Reserve credit').click();
  await button('View Naya').click();
  await button('Verify for free').click();
  await button('Simulate verification').click();
  await button('You').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  await studio.locator('summary').filter({ hasText: 'Sur le quai' }).click();
  await studio.getByRole('combobox', { name: 'Who can listen' }).selectOption('human-free');
  await studio.getByRole('combobox', { name: 'Verification', exact: true }).selectOption('2');
  await button('Save terms').click();
  await studio.getByText('Build an album', { exact: true }).click();
  await studio.getByRole('textbox', { name: 'Album title' }).fill('Entre deux rives');
  await studio.getByRole('textbox', { name: 'Album price in CASH' }).fill('1');
  for (const name of ['Les voix du soir', 'Sur le quai']) {
    await studio.getByRole('checkbox', { name: 'Add ' + name + ' to the album' }).check();
    await studio.getByRole('checkbox', { name: 'Include ' + name + ' in the purchase' }).check();
  }
  await button('Preview album').click();
  await button('Publish this album').click();
  await button('View Naya').click();
  await button('Review album · 1.00 CASH').click();
  await expect(dialog.locator('.edition-notice')).toContainText('Sur le quai');
  await expect(dialog.locator('.edition-notice')).not.toContainText('Les voix du soir');
  await expect(dialog.getByRole('checkbox')).toHaveAccessibleName('I’ll verify later. This track stays locked until then.');
  await dialog.getByRole('checkbox').check();
  // Keep the entire interaction and the evidence at the real phone viewport.
  const confirm = button('Simulate purchase · 1.00 CASH');
  await expect(confirm).toBeEnabled();
  expect(await dialog.evaluate(el => el.scrollHeight > el.clientHeight && el.scrollWidth <= el.clientWidth)).toBe(true);
  if (process.env.DOTIFY_REVIEW_DIR) await page.screenshot({ path: process.env.DOTIFY_REVIEW_DIR + '/defer-top-en.png' });
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport({ ratio: 1 });
  expect(page.viewportSize()).toEqual({ width: 375, height: 812 });
  if (process.env.DOTIFY_REVIEW_DIR) await page.screenshot({ path: process.env.DOTIFY_REVIEW_DIR + '/defer-confirm-en.png' });
  await confirm.click();
  await expect(page.getByText('Owned · You → My copies')).toBeVisible();
  await expect(page.getByText(/4.00 CASH available/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Play Les voix du soir by Naya/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^View listening options for Sur le quai/ })).toBeVisible();
  await button('You').click();
  await expect(button('Download Sur le quai')).toHaveCount(0);
  await expect(button('Verify for Sur le quai')).toBeEnabled();
  await button('Download Les voix du soir').click();
  const [file] = await Promise.all([page.waitForEvent('download'), button('Save test file').click()]);
  expect(await file.failure()).toBeNull();
  await file.delete();
  await expect(page.locator('.copy-row .slots')).toHaveText([/3 of 4/, /4 of 4/]);
  await expect(button('Download Sur le quai')).toHaveCount(0);
  await button('View Naya').click();
  await button('Listen to Les voix du soir').click();
  await expect(page.locator('.persistent-audio span audio')).toHaveJSProperty('paused', false, { timeout: 16000 });
});

test('a month has no payable benefit when the last private inclusion becomes Full before activation', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await button('You').click();
  await button('Reserve credit').click();
  await button('View Naya').click();
  await button('Subscribe for one month').click();
  await button('Confirm simulated payment · 2.00 CASH').click();
  await button('Check payment').click();
  await button('You').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  const studio = page.locator('.month-studio[open]');
  await studio.locator('summary').filter({ hasText: 'Plein ciel' }).click();
  await studio.getByRole('combobox', { name: 'Who can listen' }).selectOption('human-free');
  await studio.getByRole('combobox', { name: 'Verification', exact: true }).selectOption('2');
  await button('Save terms').click();
  await button('View Naya').click();
  await button('Verify access').click();
  await expect(page.getByText(/Selection changed before activation · 2.00 CASH returned/)).toBeVisible();
  await expect(page.getByText(/5.00 CASH available/)).toBeVisible();
  await page.reload();
  await button('You').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  await expect(studio).toContainText('No settled months yet.');
  await expect(button('Simulate payout')).toHaveCount(0);
});

test('a cancelled or stalled save, unavailable storage and refused browser actions preserve a retry', async ({ page }) => {
  test.setTimeout(80000);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.install();
  await page.goto('/');
  await button('You').click();
  await button('Reserve credit').click();
  await button('View Naya').click();
  await button('Buy Plein ciel · 0.50 CASH').click();
  await button('Simulate purchase · 0.50 CASH').click();
  await button('You').click();
  const open = button('Download Plein ciel');
  const save = button('Save test file');
  const left = page.locator('.copy-row .slots');
  const root = page.locator('html');
  const sent: string[] = [];
  page.on('download', file => sent.push(file.suggestedFilename()));
  // Deliberately allow an already-started response to arrive after cancellation.
  await page.evaluate(() => {
    const fetch = window.fetch.bind(window);
    let attempts = 0;
    window.fetch = async (...args) => {
      if (args[0] !== '/e2e/fixtures/continuity-tone.mp3' || ++attempts > 2) return fetch(...args);
      const attempt = attempts;
      const response = await fetch(args[0], { redirect: 'error' });
      await new Promise<void>(resume => {
        window.addEventListener('release-' + attempt, () => resume(), { once: true });
        document.documentElement.dataset.request = String(attempt);
      });
      document.documentElement.dataset.aborted = args[1]?.signal?.aborted ? String(attempt) : 'no';
      return response;
    };
  });
  await open.click();
  await save.click();
  await expect(root).toHaveAttribute('data-request', '1');
  await expect(button('Preparing the file…')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await save.click();
  await expect(root).toHaveAttribute('data-request', '2');
  await page.evaluate(() => window.dispatchEvent(new Event('release-1')));
  await expect(root).toHaveAttribute('data-aborted', '1');
  await expect(button('Preparing the file…')).toBeDisabled();
  await page.clock.fastForward(11000);
  const alert = page.getByRole('dialog').getByRole('alert');
  await expect(alert).toContainText('Download unavailable');
  await page.evaluate(() => window.dispatchEvent(new Event('release-2')));
  await expect(root).toHaveAttribute('data-aborted', '2');
  await button('Cancel').click();
  await expect(left).toContainText('4 of 4');
  await page.evaluate(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = source => {
      if (!(source instanceof Blob && source.type === 'audio/mpeg')) return create(source);
      URL.createObjectURL = create;
      throw new Error('Rejected by this browser');
    };
  });
  await open.click();
  await save.click();
  await expect(alert).toContainText('Download unavailable');
  await expect(left).toContainText('4 of 4');
  await page.evaluate(() => {
    const key = 'dotify.artist-month.simulation.v2';
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (this !== sessionStorage || name !== key) return write.call(this, name, value);
      Storage.prototype.setItem = write;
      throw new DOMException('Storage full', 'QuotaExceededError');
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return click.call(this);
      const state = JSON.parse(sessionStorage.getItem(key)!);
      document.documentElement.dataset.reserved = String(state.book.copies[0].songs[0].used);
      HTMLAnchorElement.prototype.click = click;
      throw new Error('Rejected by this browser');
    };
  });
  await save.click();
  await expect(alert).toContainText('Couldn’t save the count. No file was sent.');
  await expect(root).not.toHaveAttribute('data-reserved');
  await expect(left).toContainText('4 of 4');
  expect(sent).toHaveLength(0);
  await save.click();
  await expect(root).toHaveAttribute('data-reserved', '1');
  await expect(alert).toContainText('Download unavailable');
  await expect(left).toContainText('4 of 4');
  expect(sent).toHaveLength(0);
  const [file] = await Promise.all([page.waitForEvent('download'), save.click()]);
  expect(await file.failure()).toBeNull();
  await file.delete();
  await expect(left).toContainText('3 of 4');
  expect(sent).toHaveLength(1);
  // Refuse the rollback itself. Never imply that the slot has been restored.
  await open.click();
  await page.evaluate(() => {
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download) return click.call(this);
      HTMLAnchorElement.prototype.click = click;
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (this !== sessionStorage || name !== 'dotify.artist-month.simulation.v2') return write.call(this, name, value);
        Storage.prototype.setItem = write;
        throw new DOMException('Storage full', 'QuotaExceededError');
      };
      throw new Error('Rejected by this browser');
    };
  });
  await save.click();
  await expect(alert).toContainText('Download count uncertain.');
  await expect(save).toHaveCount(0);
  await expect(left).toContainText('2 of 4');
  expect(sent).toHaveLength(1);
  await page.reload();
  await button('You').click();
  await expect(left).toContainText('2 of 4');
});

test('Ari can verify a transferred Full copy at zero without another purchase', async ({ page }) => {
  test.setTimeout(80000);
  await page.setViewportSize({ width: 375, height: 812 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const studio = page.locator('.month-studio[open]');
  const choose = (title: string) => studio.locator('summary').filter({ hasText: title }).click();
  const policy = studio.getByRole('combobox', { name: 'Who can listen' });
  const level = studio.getByRole('combobox', { name: 'Verification', exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/');
  await button('You').click();
  await button('Reserve credit').click();
  await page.getByText('Studio · Naya', { exact: true }).click();
  await choose('Les voix du soir');
  await level.selectOption('2');
  await button('Save terms').click();
  await choose('Les voix du soir');
  await choose('Sur le quai');
  await policy.selectOption('subscription');
  await button('Save terms').click();
  await choose('Sur le quai');
  await choose('Build an album');
  await studio.getByRole('textbox', { name: 'Album title' }).fill('En partage');
  await studio.getByRole('textbox', { name: 'Album price in CASH' }).fill('1');
  for (const name of ['Les voix du soir', 'Sur le quai', 'Plein ciel']) {
    await studio.getByRole('checkbox', { name: 'Add ' + name + ' to the album' }).check();
    await studio.getByRole('checkbox', { name: 'Include ' + name + ' in the purchase' }).check();
  }
  await button('Preview album').click();
  await button('Publish this album').click();
  await button('View Naya').click();
  const sold = page.locator('.album-choices').getByRole('listitem');
  const updated = sold.filter({ hasText: 'Sur le quai' });
  await expect(updated).toContainText('Also available by subscription');
  await button('Review album · 1.00 CASH').click();
  await button('Verify before purchase').click();
  await button('Simulate purchase · 1.00 CASH').click();
  await button('You').click();
  for (let i = 0; i < 4; i++) {
    await button('Download Les voix du soir').click();
    const [file] = await Promise.all([page.waitForEvent('download'), button('Save test file').click()]);
    expect(await file.failure()).toBeNull();
    await file.delete();
  }
  await page.getByText('Studio · Naya', { exact: true }).click();
  await choose('Les voix du soir');
  await policy.selectOption('classic');
  await studio.getByRole('textbox', { name: 'Single price in CASH' }).fill('0.50');
  await button('Save terms').click();
  await choose('Les voix du soir');
  await choose('Sur le quai');
  await policy.selectOption('human-free');
  await level.selectOption('2');
  await button('Save terms').click();
  await choose('Sur le quai');
  await choose('Plein ciel');
  await button('Withdraw').click();
  await button('Confirm withdrawal').click();
  await button('Transfer copy').click();
  const balance = dialog.locator('.choice-receipt div');
  await expect(balance.filter({ hasText: 'Les voix du soir' })).toContainText('0 / 4 · Full proof');
  await expect(balance.filter({ hasText: 'Sur le quai' })).toContainText('4 / 4 · Full proof');
  await expect(balance.filter({ hasText: 'Plein ciel' })).toContainText('4 / 4 · Currently unavailable');
  if (process.env.DOTIFY_REVIEW_DIR) await dialog.screenshot({ path: process.env.DOTIFY_REVIEW_DIR + '/handoff-zero.png' });
  await button('Confirm transfer to Ari').click();
  await expect(page.getByRole('combobox', { name: 'Test wallet' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Test wallet' }).selectOption('Ari');
  await button('Verify for Les voix du soir').click();
  await expect(dialog).toContainText('Proof of humanity · Full');
  await button('Cancel').click();
  await button('View Naya').click();
  await expect(updated).toContainText('Included in the purchase');
  await expect(updated).toContainText('Proof of humanity · Full');
  await expect(updated).not.toContainText('subscription');
  await expect(sold.filter({ hasText: 'Les voix du soir' })).toContainText('Proof of humanity · Full');
  await expect(sold.filter({ hasText: 'Plein ciel' })).toContainText('Currently unavailable');
  await expect(sold.filter({ hasText: 'Plein ciel' }).getByRole('button')).toBeDisabled();
  const entry = page.locator('.offer-item').filter({ hasText: 'Les voix du soir' });
  await expect(page.getByRole('button', { name: /^Open Les voix du soir by Naya/ })).toContainText('Verification needed');
  await expect(entry).toContainText('Verify to listen with your copy');
  await expect(entry.getByRole('button', { name: /Buy/ })).toHaveCount(0);
  await entry.getByRole('button', { name: 'Verify access' }).click();
  await expect(dialog).toContainText('Polkadot Full');
  await button('Simulate verification').click();
  await expect(entry).toContainText('Purchased · yours');
  await expect(page.getByText(/0.00 CASH available/)).toBeVisible();
  await button('You').click();
  await expect(page.locator('.copy-row').filter({ hasText: 'Les voix du soir' })).toContainText('0 of 4');
  await expect(button('Download Les voix du soir')).toHaveCount(0);
  await expect(button('Download Sur le quai')).toBeEnabled();
  await button('View Naya').click();
  await button('Listen to Les voix du soir').click();
  await expect(page.locator('.persistent-audio span audio')).toHaveJSProperty('paused', false, { timeout: 16000 });
  await expect(button('Pause').first()).toBeVisible();
});
