import { expect, test, type Locator, type Page } from '@playwright/test';

const studio = '/artists?e2eArtist=happy';
const real = 'Demo allowance · real upload';
const example = 'My artist account · local simulation';
const confirm = 'Simulate storage for this track only';
const exampleFr = 'Mon compte artiste · simulation locale';
const confirmFr = 'Simuler le stockage de ce titre uniquement';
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

// A tall panel screenshot can place a sticky header over the middle of the
// panel. Check what is actually reachable in the normal viewport after scrolling.
async function checkTarget(target: Locator) {
  await expect(target).toBeVisible();
  const obstruction = await target.evaluate(async node => {
    node.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const { left, top, width, height } = node.getBoundingClientRect();
    for (const fraction of [0.1, 0.5, 0.9]) {
      const hit = document.elementFromPoint(left + width / 2, top + height * fraction);
      if (!node.contains(hit)) return hit ? hit.tagName + '.' + hit.className : 'outside viewport';
    }
    return null;
  });
  expect(obstruction, `Obstruction over ${target}`).toBeNull();
}

async function checkActions(page: Page) {
  const controls = panel(page).locator('.funding-panel :is(button, input[type=radio], summary)');
  for (const control of await controls.all()) await checkTarget(control);
}

async function capture(page: Page, name: string) {
  const box = panel(page).locator('.funding-panel');
  await expect(box).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const snapshot = (suffix = '') => page.screenshot({ path: test.info().outputPath(name + suffix + '.png'), animations: 'disabled' });
  const estimate = box.locator('.funding-estimate');
  if (await estimate.isVisible()) {
    await checkTarget(estimate.locator('h3'));
    await snapshot('-start');
    await checkTarget(estimate.locator(':scope > p').nth(1));
    await checkTarget(estimate.locator('.funding-budget dd').first());
    await checkTarget(estimate.locator('.funding-budget dd').last());
    await snapshot();
    await checkActions(page);
    await snapshot('-actions');
  } else {
    await checkActions(page);
    await snapshot();
  }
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
  await expect(panel(page)).toContainText('Dotify would coordinate storage. The network would debit Iria Noro’s own allowance for each renewal.');
  await expect(panel(page)).toContainText('No signature, payment, upload or publication. This simulation uses no real allowance.');
  await expect(panel(page)).toContainText('66 operations to start');
  await expect(page.getByText('33 for storage, 33 for the first renewal.')).toBeVisible();
  await expect(page.getByText('Starting allowance · 266 operations, including 200 in reserve.')).toBeVisible();
  await expect(page.getByText('Review on February 28, 2027')).toBeVisible();
  await expect(page.getByText('+83,952', { exact: true })).toBeVisible();
  await expect(page.getByText('84,218', { exact: true })).toBeVisible();
  await expect(panel(page).locator('.funding-budget')).toContainText('Renewal operations');
  await expect(page.getByText('Estimated total by review, including reserve')).toBeVisible();
  await expect(page.getByText('In this accelerated example, each part renews about every 1 h 42 min.')).toBeVisible();
  await expect(page.getByText('The allowance may expire before the review. The review doesn’t stop renewals.')).toBeVisible();
  await capture(page, 'review-en');
  await page.getByText('Storage details', { exact: true }).press('Enter');
  await expect(page.getByText('Each cycle lasts 1,024 blocks at a nominal 6 seconds per block.')).toBeVisible();
  await expect(page.getByText('200 operations · 50,331,648 bytes')).toBeVisible();
  await expect(page.getByText('33 operations · 1,454,699 bytes')).toHaveCount(2);
  await expect(page.getByText('83,952 operations · 3,700,754,256 bytes')).toBeVisible();
  await expect(page.getByText('3,752,540,603 bytes')).toBeVisible();
  await page.getByRole('radio', { name: '6 months' }).press('ArrowRight');
  await expect(page.getByRole('radio', { name: '12 months' })).toBeFocused();
  await expect(page.getByText('Review on August 31, 2027')).toBeVisible();
  await expect(page.getByText('+169,323', { exact: true })).toBeVisible();
  await expect(page.getByText('169,589', { exact: true })).toBeVisible();
  await expect(page.getByText('169,323 operations · 7,464,060,569 bytes')).toBeVisible();
  await expect(page.getByText('7,515,846,916 bytes')).toBeVisible();
  await expect(panel(page)).not.toContainText('83,952');
  await page.getByRole('radio', { name: 'Insufficient allowance' }).check();
  await expect(button(page, confirm)).toBeDisabled();
  await expect(page.getByText('another 169,323 operations and about 7.46 GB')).toBeVisible();
  await page.getByRole('radio', { name: '6 months' }).check();
  await expect(page.getByText('another 83,952 operations and about 3.70 GB')).toBeVisible();
  await expect(page.getByText('Renewal allowance shortfall')).toBeVisible();
  await expect(page.getByText('83,952 operations · 3,700,754,256 bytes')).toBeVisible();
  await checkActions(page);
  await page.getByRole('radio', { name: 'No interruption' }).check();
  await page.getByRole('radio', { name: '12 months' }).check();
  await checkWidth(page);
  await button(page, 'Decline').press('Enter');
  await expect(panel(page).locator('input')).toHaveCount(0);
  await button(page, example).click();
  await button(page, confirm).click();
  await expect(panel(page)).toContainText(finished);
  await checkActions(page);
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
  await checkActions(page);
  await button(page, 'Check again').click();
  await button(page, 'Check again').click();
  await expect(panel(page)).toContainText('Still no matching receipt. Nothing was resent.');
  await expect(panel(page)).toContainText('1 confirmed · 1 to check');
  await checkActions(page);
  await checkWidth(page);
  await button(page, 'Stop for now').click();
  await button(page, example).click();
  await button(page, 'Simulate a matching receipt after 24 hours').click();
  await expect(page.getByText('2 of 66 initial operations confirmed')).toBeVisible();
  await expect(page.getByText('64 operations remaining')).toBeVisible();
  await expect(panel(page)).toContainText('We verified the prepayment receipt and checked that renewal is still active.');
  await expect(page.getByText(/14 cycles, one prepaid and 13 already debited/)).toBeVisible();
  await expect(page.getByText('32 for storage, 32 for the first renewal.')).toBeVisible();
  await expect(page.getByText('To resume · 264 operations, including 200 in reserve.')).toBeVisible();
  await expect(page.getByText('Review on September 1, 2027')).toBeVisible();
  await expect(page.getByText('+169,324', { exact: true })).toBeVisible();
  await expect(page.getByText('169,588', { exact: true })).toBeVisible();
  await expect(panel(page)).not.toContainText('169,323');
  await expect(button(page, 'Decline the remaining work')).toHaveAccessibleDescription(
    'Both confirmations stay in this tab. If you decline, renewal stays active for the first stored part.'
  );
  await checkWidth(page);
  await capture(page, 'resume-en');
  await page.getByText('Storage details', { exact: true }).click();
  await expect(page.getByText('32 operations · 1,453,919 bytes')).toHaveCount(2);
  await expect(page.getByText('13 operations · 10,140 bytes')).toBeVisible();
  await expect(page.getByText('169,324 operations · 7,464,061,349 bytes')).toBeVisible();
  await expect(page.getByText('7,515,846,916 bytes')).toBeVisible();
  await checkWidth(page);
  await button(page, 'Decline the remaining work').click();
  await button(page, example).click();
  await expect(page.getByText('2 of 66 initial operations confirmed')).toBeVisible();
  await expect(page.getByText('169,588', { exact: true })).toBeVisible();
  await button(page, 'Simulate the remaining 64 operations').click();
  await expect(panel(page)).toContainText(finished);
  await expect(panel(page)).toContainText('66 of 66 initial operations confirmed');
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
  await button(page, exampleFr).click();
  await expect(panel(page)).toContainText('Bilan le 28 février 2027');
  await expect(panel(page)).toContainText('Le réseau débiterait le quota de l’artiste Iria Noro à chaque renouvellement.');
  await expect(panel(page)).toContainText('Aucune signature, aucun paiement, aucun envoi ni publication.');
  await expect(panel(page)).toContainText('Le quota peut expirer avant le bilan. Le bilan n’arrête pas les renouvellements.');
  await expect(page.getByText('66 opérations au départ')).toBeVisible();
  await expect(page.getByText('Quota de départ · 266 opérations, dont 200 en réserve.')).toBeVisible();
  await expect(page.getByText(/^\+83\s952$/)).toBeVisible();
  await expect(page.getByText(/^84\s218$/)).toBeVisible();
  await expect(page.getByText('Cumul estimé d’ici au bilan, réserve comprise')).toBeVisible();
  await expect(page.getByText('Dans cet exemple accéléré, chaque fragment se renouvelle environ toutes les 1 h 42.')).toBeVisible();
  await checkWidth(page);
  await expect(page.getByRole('radio', { name: 'Sans incident' })).toBeChecked();
  await capture(page, 'review-fr');
  await page.getByText('Détail du quota', { exact: true }).click();
  await expect(page.getByText(/Chaque cycle dure 1\s024 blocs, à raison de 6 secondes par bloc en théorie/)).toBeVisible();
  await expect(page.getByText(/200 opérations · 50.331.648 octets/)).toBeVisible();
  await checkWidth(page);
  await button(page, confirmFr).click();
  await expect(panel(page)).toContainText('Simulation du stockage terminée. Ce test n’a pas publié le titre ni ouvert l’écoute.');
  await checkWidth(page);
});

test('declining after 24 hours preserves the revised six-month estimate and both confirmations in French', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await open(page, 'fr');
  await button(page, exampleFr).click();
  await page.getByRole('radio', { name: '2ᵉ réponse perdue' }).check();
  await button(page, confirmFr).click();
  await button(page, 'Vérifier à nouveau').click();
  await button(page, 'Simuler le reçu correspondant après 24 h').click();
  await expect(page.getByText('2 opérations de départ confirmées sur 66')).toBeVisible();
  await expect(page.getByText('64 opérations restantes', { exact: true })).toBeVisible();
  await expect(panel(page)).toContainText('Le reçu du prépaiement est vérifié et le renouvellement est toujours actif.');
  await expect(page.getByText(/14 cycles, un prépayé et 13 déjà débités/)).toBeVisible();
  await expect(page.getByText('Quota de reprise · 264 opérations, dont 200 en réserve.')).toBeVisible();
  await expect(page.getByText('Bilan le 1 mars 2027')).toBeVisible();
  await expect(page.getByText(/^\+83\s953$/)).toBeVisible();
  await expect(page.getByText(/^84\s217$/)).toBeVisible();
  await expect(button(page, 'Refuser la suite')).toHaveAccessibleDescription(
    'Les deux confirmations restent dans cet onglet. Si tu refuses la suite, le renouvellement du premier fragment reste actif.'
  );
  await checkWidth(page);
  await capture(page, 'resume-fr');
  await button(page, 'Refuser la suite').click();
  await page.reload();
  await openChoice(page, 'fr');
  await button(page, exampleFr).click();
  await expect(page.getByText('2 opérations de départ confirmées sur 66')).toBeVisible();
  await expect(page.getByText(/^84\s217$/)).toBeVisible();
  await page.getByText('Détail du quota', { exact: true }).click();
  await expect(page.getByText(/83\s953 opérations · 3\s700\s755\s036 octets/)).toBeVisible();
  await expect(page.getByText(/13 opérations · 10\s140 octets/)).toBeVisible();
  await checkWidth(page);
  await button(page, 'Simuler les 64 opérations restantes').click();
  await expect(page.getByText('66 opérations de départ confirmées sur 66')).toBeVisible();
});

test('a short allowance requires a top-up for the selected period, then separate confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 750 });
  await open(page, 'fr');
  await button(page, exampleFr).click();
  await page.getByRole('radio', { name: 'Quota insuffisant' }).check();
  await expect(button(page, confirmFr)).toBeDisabled();
  await expect(page.getByText(/il manque 83\s952 opérations et environ 3,70 Go pour les renouvellements/)).toBeVisible();
  await checkWidth(page);
  await capture(page, 'shortfall-fr');
  await page.getByText('Détail du quota', { exact: true }).click();
  await expect(page.getByText('Quota de renouvellement manquant')).toBeVisible();
  await checkTarget(page.getByText(/83\s952 opérations · 3\s700\s754\s256 octets/));
  await page.getByText('Détail du quota', { exact: true }).click();
  await button(page, 'Simuler un complément').press('Enter');
  await expect(page.getByText('Complément simulé pour 6 mois. Tu peux encore refuser.')).toBeVisible();
  await expect(button(page, 'Simuler un complément')).toBeDisabled();
  await expect(button(page, 'Simuler un complément')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, confirmFr)).toBeFocused();
  await expect(button(page, confirmFr)).toBeEnabled();
  await page.getByRole('radio', { name: '12 mois' }).check();
  await expect(button(page, confirmFr)).toBeDisabled();
  await expect(page.getByText(/il manque 169\s323 opérations et environ 7,46 Go pour les renouvellements/)).toBeVisible();
  await button(page, 'Refuser').click();
  await button(page, exampleFr).click();
  await expect(button(page, confirmFr)).toBeDisabled();
  await button(page, 'Simuler un complément').click();
  await expect(page.getByText('Complément simulé pour 12 mois. Tu peux encore refuser.')).toBeVisible();
  await checkActions(page);
  await checkWidth(page);
  await button(page, confirmFr).click();
  await expect(page.getByText('66 opérations de départ confirmées sur 66')).toBeVisible();
});
