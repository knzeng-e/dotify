import { monitorListeningRequests } from './helpers/listeningRequests';
import { expect, test, type Page } from '@playwright/test';

const fixture = '/?e2eRoom=public&e2eCatalog=artist&e2eSync=on&e2eAutoplay=on';
const playing = 'Le quai des départs';
const locked = 'Échos du large ☥';

async function monitor(page: Page, initialCurrency = true) {
  let currency = initialCurrency;
  const sensitive = monitorListeningRequests(page);
  await page.route('https://eth-rpc-testnet.polkadot.io/**', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const rpc = route.request().postDataJSON();
    if (rpc.method !== 'eth_chainId') {
      sensitive.push(rpc.method);
      return route.abort();
    }
    const reply = currency ? { result: '0x190f1b41' } : { error: { code: -32601, message: 'Chain unavailable' } };
    return route.fulfill({ json: { jsonrpc: '2.0', id: rpc.id, ...reply }, headers });
  });
  await page.addInitScript(() => {
    const prompts: string[] = [];
    Reflect.set(window, 'prompts', prompts);
    Reflect.set(window, 'ethereum', {
      request: async ({ method }: { method: string }) => {
        if (!['eth_accounts', 'eth_chainId'].includes(method)) prompts.push(method);
        return method === 'eth_chainId' ? '0x190f1b41' : [];
      }
    });
  });
  return {
    restore: () => (currency = true),
    verify: async () => {
      expect(sensitive).toEqual([]);
      expect(await page.evaluate(() => Reflect.get(window, 'prompts'))).toEqual([]);
      expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(0);
    }
  };
}

async function listen(page: Page, url = fixture) {
  await page.goto(url);
  await page.getByRole('button', { name: /^Play Le quai des départs by/ }).click();
  const player = page.locator('audio.native-player-source').first();
  await expect(player).toHaveJSProperty('paused', false);
  await player.evaluate((node: HTMLAudioElement) => {
    const time = node.currentTime;
    const source = node.currentSrc;
    const events: string[] = [];
    for (const name of ['emptied', 'pause', 'abort', 'seeking', 'ended', 'loadstart']) node.addEventListener(name, () => events.push(name));
    Reflect.set(window, 'listenProbe', () => ({
      same: node === document.querySelector('audio.native-player-source') && source === node.currentSrc && Boolean(source),
      advanced: node.currentTime > time + 0.3,
      playing: !node.paused,
      events
    }));
  });
  await page.locator('.player-artist-link').click();
  await expect(page.locator('.artist-profile-view h1')).toHaveText('Dotify Room Host');
  return () => page.evaluate(() => Reflect.get(window, 'listenProbe')());
}

for (const width of [390, 1440]) {
  test('artist terms are inspection, until explicit selection at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    const checks = await monitor(page);
    const probe = await listen(page);
    const featured = page.getByRole('button', { name: 'View listening options', exact: true });
    const card = page.locator('.artist-release-card').filter({ hasText: locked });
    const cover = card.getByTestId('track-artwork-action');
    await expect(featured).toHaveAccessibleDescription(/Échos du large ☥.*3\.72 PAS/);
    await expect(cover).toHaveAccessibleName(/^View listening options for Échos du large ☥ by Dotify Room Host, .*3\.72 PAS/);
    await expect(card).toContainText('3.72 PAS');
    await expect(page.getByRole('button', { name: 'Play latest track', exact: true })).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: locked, exact: true });
    for (const action of [featured, cover, card.locator('.artist-release-title')]) {
      await action.focus();
      await action.press('Enter');
      await expect(dialog).toContainText('Solo listening · 3.72 PAS');
      await expect(dialog.getByRole('complementary', { name: 'Current listening' })).toContainText(playing);
      await expect(dialog.getByRole('button', { name: 'Pause current track' })).toBeInViewport();
      await expect(page.getByTestId('access-warning')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(action).toBeFocused();
      await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, events: [] });
    }
    await page.locator('.artist-profile-back').click();
    await expect(page.locator('.track-copy h2')).toHaveText(playing);
    await page.getByRole('button', { name: width === 390 ? 'Back to Music' : 'Music', exact: true }).click();
    await page.getByRole('button', { name: 'Search music' }).click();
    await page.getByRole('searchbox', { name: 'Find a room, track or artist' }).fill('echos');
    await page.getByRole('button', { name: /^Options for Échos du large ☥ by .*3\.72 PAS/ }).click();
    await expect(dialog).toContainText('Opening this track stops the music playing now');
    await checks.verify();
    await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, events: [] });
    await dialog.getByRole('button', { name: 'Open in player' }).click();
    await expect(page.locator('.track-copy h2')).toHaveText(locked);
    await expect(page.getByTestId('player-access-price')).toHaveText('3.72 PAS');
    await expect(page.getByRole('button', { name: 'Unlock listening', exact: true })).toBeVisible();
    await expect(page.getByTestId('access-warning')).toHaveCount(0);
    await checks.verify();
  });
}

test('an unknown payment unit can be rechecked in place without a wallet or a source change', async ({ page }) => {
  const checks = await monitor(page, false);
  const probe = await listen(page);
  const action = page.getByRole('button', { name: 'View listening options', exact: true });
  await expect(action).toHaveAccessibleDescription(/Check terms/);
  await action.click();
  const sheet = page.getByRole('dialog', { name: locked });
  await expect(sheet).toContainText('Listening terms not confirmed');
  await expect(sheet).not.toContainText(/3\.72|UNIT/);
  const retry = sheet.getByRole('button', { name: 'Check current terms' });
  // Measure the retry action after the sheet has finished opening.
  await sheet.evaluate(el => Promise.all(el.getAnimations().map(motion => motion.finished)).then(() => undefined));
  await retry.hover();
  const before = (await retry.boundingBox())!;
  await retry.click();
  await expect(sheet.getByRole('status')).toContainText('Terms are still unavailable');
  expect(Math.abs((await retry.boundingBox())!.y - before.y)).toBeLessThan(1);
  checks.restore();
  await page.mouse.click(before.x + before.width / 2, before.y + before.height - 4);
  await expect(sheet).toContainText('3.72 PAS');
  await page.keyboard.press('Escape');
  await expect(action).toHaveAccessibleDescription(/3\.72 PAS/);
  await expect.poll(probe).toEqual({ same: true, advanced: true, playing: true, events: [] });
  await checks.verify();
});

test('a locked Room rechecks the unit for the entire receipt without initiating a payment', async ({ page }) => {
  const checks = await monitor(page, false);
  await page.goto(fixture.replace('e2eRoom=public', 'e2eRoom=protected-unauthorized'));
  await page.getByRole('button', { name: 'Open a room', exact: true }).first().click();
  await page.getByRole('button', { name: 'Select ' + locked }).click();
  await page.getByLabel('Your name or nickname').fill('Maya');
  await page.getByRole('button', { name: 'Open the room' }).click();
  const gate = page.getByTestId('access-warning');
  await expect(gate).toContainText('Check listening terms');
  await expect(gate).not.toContainText(/3\.72|UNIT/);
  await expect(gate.getByTestId('classic-unlock-button')).toHaveCount(0);
  checks.restore();
  await gate.getByRole('button', { name: 'Check current terms' }).click();
  await expect(gate.locator('.access-gate-price')).toContainText('3.72 PAS');
  await expect(gate.locator('.access-gate-message')).toContainText('3.72 PAS');
  await expect(gate).not.toContainText(/UNIT/);
  await gate.getByRole('button', { name: 'Not now' }).click();
  await checks.verify();
});

test('a playable latest release has a real play action on its profile and cover', async ({ page }) => {
  await monitor(page);
  await listen(page, fixture.replace('e2eRoom=public', 'e2eRoom=protected-authorized'));
  const play = page.getByRole('button', { name: 'Play latest track', exact: true });
  await expect(play).toHaveAccessibleDescription(/Échos du large ☥.*Unlocked/);
  await expect(page.locator('.artist-release-card').first().getByTestId('track-artwork-action')).toHaveAccessibleName(/^Play Échos du large ☥ by/);
  await play.click();
  await expect(page.locator('.track-copy h2')).toHaveText(locked);
  await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
