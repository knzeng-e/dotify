import { expect, test } from '@playwright/test';

test('room arrival from Music focuses the code and returns to Join by link on Escape', async ({ page }) => {
  await page.goto('/?e2eRoom=public');
  const join = page.getByRole('button', { name: 'Join by link', exact: true });
  await join.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Join a room' });
  await expect(dialog.getByLabel('Room code or link')).toBeFocused();
  await page.keyboard.type('ABC');
  await expect(dialog.getByLabel('Room code or link')).toHaveValue('ABC');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(join).toBeFocused();
});

for (const width of [390, 1440]) {
  test(`room arrival puts joining and hosting within reach at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?e2eRoom=public');
    await page.getByRole('button', { name: 'Rooms', exact: true }).click();
    const form = page.getByRole('region', { name: 'Join or host a room' });
    await expect(form).toBeVisible();
    const nearby = page.getByRole('region', { name: 'Room galaxy', exact: true });
    await expect(nearby).toBeVisible();
    const arrivalBox = await form.boundingBox();
    const nearbyBox = await nearby.boundingBox();
    expect(arrivalBox!.y + arrivalBox!.height).toBeLessThanOrEqual(nearbyBox!.y);
    await form.getByRole('button', { name: 'Join by link', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'An invitation for you.' });
    const code = page.getByLabel('Room code or link', { exact: true });
    const inputBox = await code.boundingBox();
    expect(inputBox!.width).toBeGreaterThanOrEqual(180);
    const joinBox = await sheet.getByRole('button', { name: 'Join', exact: true }).boundingBox();
    await expect(page.locator('.player-dock')).toHaveCount(0);
    const bottomNav = width <= 768 ? await page.locator('.bottom-nav').boundingBox() : null;
    const visibleBoundary = page.viewportSize()!.height;
    expect(bottomNav === null || bottomNav.y > 0).toBe(true);
    for (const box of [inputBox, joinBox]) expect(box!.y + box!.height).toBeLessThan(visibleBoundary);
    // Other workers may host real rooms. Arrival controls must remain usable
    // regardless of whether discovery is empty or active.
    await expect(page.getByText('Room signal online', { exact: true })).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`room-arrival-${width}.png`), fullPage: true });
    await code.fill('https://muzinga.netlify.app/#/rooms/ABC123extra');
    await sheet.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(sheet.getByRole('alert')).toBeVisible();
    await code.fill(width === 390 ? 'https://muzinga.netlify.app/#/rooms/ABC234' : 'ABC123');
    await expect(code).toHaveAttribute('aria-invalid', 'false');
    await sheet.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByLabel('Your name or nickname')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
