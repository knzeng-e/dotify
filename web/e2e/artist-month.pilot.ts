import { test, expect } from '@playwright/test';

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
