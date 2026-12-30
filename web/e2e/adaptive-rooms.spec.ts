import { grantFixtureLocation } from './fixtures/nearby-location';
import { changeLanguage } from './fixtures/change-language';
import { expect, test, type Browser, type Page } from '@playwright/test';

// These journeys load two full clients, discover a public room, interact
// and explicitly end the host session. Keep each action bounded. The shared
// 30 s default could expire before the guest even navigated on a cold runner.
test.describe.configure({ timeout: 75_000 });
test.use({ navigationTimeout: 20_000, actionTimeout: 10_000 });

const PUBLIC_TITLE = 'E2E Public Room Track';
const fix = { latitude: 0.392, longitude: 9.454, accuracy: 100 };
async function hostRoom(browser: Browser, scope: 'Nearby' | 'Everyone' = 'Nearby') {
  const context = await browser.newContext({ geolocation: fix });
  const host = await context.newPage();
  await grantFixtureLocation(host);
  await host.goto('/?e2eRoom=public');
  await host.getByRole('button', { name: 'Open a room' }).click();
  await host.getByRole('button', { name: `Select ${PUBLIC_TITLE}` }).click();
  await host.getByLabel('Your name or nickname').fill('Discovery host');
  await host.getByRole('radio', { name: scope, exact: true }).check();
  await host.getByRole('button', { name: 'Open the room' }).click();
  await expect(host.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/, { timeout: 15_000 });
  await host.getByRole('tab', { name: /People/ }).click();
  await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText(scope === 'Nearby' ? 'Visible nearby' : 'Visible worldwide');
  return {
    roomId: (await host.getByTestId('room-code').textContent())!.trim(),
    close: async () => {
      try {
        // Closing a tab is now a reconnectable disconnect. Explicitly end the
        // fixture room so its grace-period invitation cannot enter the next test.
        await host.getByRole('button', { name: 'Close room', exact: true }).click();
        const confirm = host.getByRole('button', { name: 'Close room and stop', exact: true });
        await expect.poll(async () => (await host.getByTestId('room-code').count()) === 0 || (await confirm.isVisible())).toBe(true);
        if (await confirm.isVisible()) await confirm.click();
        await expect(host.getByTestId('room-code')).toHaveCount(0);
      } finally {
        await context.close();
      }
    }
  };
}
async function openNearby(page: Page) {
  await grantFixtureLocation(page);
  await page.context().setGeolocation(fix);
  await page.goto('/?e2eRoom=listener');
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  const radar = page.getByRole('region', { name: 'Room galaxy' });
  await expect(radar.getByRole('heading', { name: PUBLIC_TITLE })).toBeVisible({ timeout: 20_000 });
  // Another worker can have a worldwide host live on the same signal server.
  await radar.getByRole('button', { name: 'Nearby', exact: true }).click();
  return radar;
}

test('desktop galaxy opens automatically; range and pause settings keep keyboard focus', async ({ browser, page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const room = await hostRoom(browser);
  try {
    const radar = await openNearby(page);
    await expect(radar.getByTestId('room-galaxy')).toBeVisible();
    await radar.getByRole('button', { name: 'Search settings' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('slider', { name: 'Search range' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(sheet.getByRole('slider')).toHaveAttribute('aria-valuetext', 'About 6 kilometres');
    await page.keyboard.press('Escape');
    await expect(radar.getByRole('button', { name: 'Search settings' })).toBeFocused();
    await radar.screenshot({ path: testInfo.outputPath('automatic-galaxy-desktop.png') });
    await radar.getByRole('button', { name: 'Search settings' }).click();
    await sheet.getByRole('button', { name: 'Pause nearby search' }).click();
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(radar.getByRole('heading', { name: PUBLIC_TITLE })).toHaveCount(0);
    await expect(radar).toContainText('Nearby paused');
  } finally {
    await room.close();
  }
});

test('galaxy and direct joining work without WebGL', async ({ browser, page }) => {
  await page.addInitScript(() => {
    const native = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
      if (type.includes('webgl')) return null;
      return native.call(this, type, ...args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
  const room = await hostRoom(browser);
  try {
    const radar = await openNearby(page);
    await expect(radar.getByTestId('room-galaxy')).toBeVisible();
    await radar.getByRole('button', { name: 'Join', exact: true }).click();
    await page.getByLabel('Your name or nickname').fill('No WebGL guest');
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(room.roomId);
    await expect(page.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
  } finally {
    await room.close();
  }
});

test('reduced motion keeps room actions usable and clears hidden results', async ({ browser, page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const room = await hostRoom(browser);
  try {
    const radar = await openNearby(page);
    expect(await radar.locator('.radar-sweep').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
    await radar.getByLabel(`Options for ${PUBLIC_TITLE}`, { exact: true }).focus();
    await page.keyboard.press('Enter');
    await radar.getByRole('button', { name: 'Hide', exact: true }).click();
    await expect(radar.getByRole('heading', { name: PUBLIC_TITLE })).toHaveCount(0);
    await expect(radar.getByRole('button', { name: /^Inspect / })).toHaveCount(0);
  } finally {
    await room.close();
  }
});

test('room options stay on screen and Escape cancels a report without hiding the room', async ({ browser, page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const room = await hostRoom(browser, 'Everyone');
  try {
    await page.goto('/?e2eRoom=listener');
    await page.getByRole('button', { name: 'Rooms', exact: true }).click();
    await expect(page.getByRole('heading', { name: PUBLIC_TITLE })).toBeVisible({ timeout: 20_000 });
    await changeLanguage(page, 'fr');
    const listing = page.locator('.nearby-room').filter({ hasText: 'Discovery host' });
    const options = listing.getByRole('button', { name: 'Options de ' + PUBLIC_TITLE });
    for (const zoom of ['100%', '200%']) {
      await page.evaluate(size => (document.documentElement.style.fontSize = size), zoom);
      await options.click();
      await expect(options).toHaveAttribute('aria-expanded', 'true');
      const report = listing.getByRole('button', { name: 'Signaler', exact: true });
      for (const action of [listing.getByRole('button', { name: 'Masquer', exact: true }), report]) {
        await action.scrollIntoViewIfNeeded();
        await expect(action).toBeInViewport({ ratio: 0.99 });
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await report.click();
      await expect(report).toHaveAttribute('aria-expanded', 'true');
      await report.press('Escape');
      await expect(options).toBeFocused();
      await expect(options).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.nearby-report')).toHaveCount(0);
    }
  } finally {
    await room.close();
  }
});

test('mobile galaxy and inspection sheet stay touch-safe with no horizontal overflow', async ({ browser, page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const room = await hostRoom(browser);
  try {
    const radar = await openNearby(page);
    const join = radar.getByRole('button', { name: 'Join', exact: true });
    await join.scrollIntoViewIfNeeded();
    const layout = await join.boundingBox();
    expect(layout!.height).toBeGreaterThanOrEqual(44);
    expect(layout!.width).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await radar.getByRole('button', { name: /^Inspect / }).click();
    await page.screenshot({ path: testInfo.outputPath('room-preview-mobile.png'), fullPage: true });
    await page.getByRole('dialog', { name: PUBLIC_TITLE }).getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Join room', exact: true })).toBeDisabled();
    await page.getByLabel('Your name or nickname').fill('Mobile guest');
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(room.roomId);
  } finally {
    await room.close();
  }
});
