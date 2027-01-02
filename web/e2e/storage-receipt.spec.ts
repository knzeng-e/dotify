import { expect, test } from '@playwright/test';

for (const [language, width] of [
  ['fr', 320],
  ['en', 1080]
] as const) {
  test('a recovered storage receipt requires a separate decision · ' + language, async ({ page }) => {
    const fr = language === 'fr';
    await page.setViewportSize({ width, height: 790 });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/storage-trial/host.ts*', route => {
      return route.fulfill({
        contentType: 'application/javascript',
        body: 'window.testTrialPort = null; export const trialHost = async () => window.testTrialPort; export const retrieveGraph = () => { throw Error("No live Host") };'
      });
    });
    for (const mode of ['unavailable', 'store', 'closing']) {
      await page.goto('/e2e/fixtures/storage-receipt.html?mode=' + mode + '&lang=' + language);
      const panel = page.locator('.trial-panel');
      expect(errors).toEqual([]);
      await expect(panel).toBeVisible();
      await panel.locator('summary').first().click();
      const inspect = panel.getByRole('button', { name: fr ? 'Vérifier sans signer' : 'Inspect without signing', exact: true });
      await inspect.click();
      const status = panel.getByRole('status');
      await expect(status).toContainText(fr ? 'En attente de confirmation' : 'No confirmation yet');
      await expect(panel.getByRole('button')).toHaveCount(1);
      const verify = panel.getByRole('button', { name: fr ? 'Vérifier le reçu sans signer' : 'Check receipt without signing' });
      expect(await verify.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await verify.click();
      if (mode === 'unavailable') {
        await expect(status).toContainText(fr ? 'Rien n’a été renvoyé' : 'Nothing was resent');
      } else {
        await expect(status).toContainText(fr ? 'Les droits d’écoute restent inchangés' : 'Listening access is unchanged');
      }
      if (mode === 'closing') await expect(panel).toContainText(fr ? 'D’autres renouvellements sont encore actifs' : 'Other renewals are still active');
      await expect(inspect).toBeVisible();
      await expect(panel.getByRole('button')).toHaveCount(1);
      expect(await panel.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await inspect.click();
      await expect(
        panel.getByRole('button', {
          name:
            mode === 'unavailable' ? /Vérifier le reçu|Check receipt/ : mode === 'closing' ? /Arrêter ce renouvellement|Stop this renewal/ : /Écrire |Write /
        })
      ).toBeVisible();
      expect(await page.evaluate(() => document.body.dataset.calls)).toBe('1 receipt, 0 sends');
      expect(errors).toEqual([]);
    }
  });
}
