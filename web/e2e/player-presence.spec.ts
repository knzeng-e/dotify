import { expect, test, type Page } from '@playwright/test';

async function expectControlsFit(page: Page) {
  const controls = page.getByRole('group', { name: 'Playback controls', exact: true });
  await expect(controls.getByRole('slider')).toBeVisible();
  const expectedButtons = ['Shuffle', 'Previous track', 'Next track', 'Repeat this track', 'Mute'];
  for (const name of expectedButtons) {
    const button = controls.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    const box = await button.boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  const boxes = await controls.locator('button').evaluateAll(buttons =>
    buttons
      .map(button => {
        const box = button.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      })
      .sort((a, b) => a.left - b.left)
  );
  for (let index = 0; index < boxes.length; index++) {
    if (page.viewportSize()!.height <= 540) {
      expect(boxes[index].top).toBeGreaterThanOrEqual(0);
      expect(boxes[index].bottom).toBeLessThanOrEqual(page.viewportSize()!.height);
    }
    for (const other of boxes.slice(index + 1)) {
      const box = boxes[index];
      expect(box.right <= other.left + 1 || other.right <= box.left + 1 || box.bottom <= other.top + 1 || other.bottom <= box.top + 1).toBe(true);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [568, 320],
  [667, 375],
  [844, 390],
  [820, 1180],
  [1435, 833],
  [1440, 1000]
]) {
  test(`player essentials remain available solo and in a room at ${width}×${height}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?e2eRoom=public&e2eSync=on');
    await page.getByRole('button', { name: /^Open E2E Public Room Track by Dotify Room Host,/ }).click();
    const stage = page.locator('.player-stage');
    await expect(stage).toBeVisible();
    await expectControlsFit(page);
    const cover = await stage.locator('.cover').boundingBox();
    const playbackStatus = stage.getByRole('status', { name: 'Playback status' });
    const status = await playbackStatus.boundingBox();
    // Lagon uses an inset badge on the sleeve. Quiet states are announced to
    // assistive technology while the visible artwork stays clear.
    expect(status!.x).toBeGreaterThanOrEqual(cover!.x);
    expect(status!.x + status!.width).toBeLessThanOrEqual(cover!.x + cover!.width + 1);
    expect(status!.y).toBeGreaterThanOrEqual(cover!.y);
    expect(status!.y + status!.height).toBeLessThanOrEqual(cover!.y + cover!.height + 1);
    if (height < width && height <= 540) {
      const metadata = await stage.locator('.track-copy').boundingBox();
      expect(metadata!.x).toBeGreaterThanOrEqual(cover!.x + cover!.width);
    } else if (width <= 768) {
      const metadata = await stage.locator('.track-copy').boundingBox();
      expect(metadata!.y - (cover!.y + cover!.height)).toBeLessThanOrEqual(24);
    }
    await expect(playbackStatus).not.toContainText('Hosting');
    const repeat = stage.getByRole('button', { name: 'Repeat this track', exact: true });
    await expect(repeat).toBeEnabled();
    await repeat.click();
    await expect(repeat).toHaveAttribute('aria-pressed', 'true');
    expect(
      await page
        .locator('audio')
        .first()
        .evaluate((audio: HTMLAudioElement) => audio.loop)
    ).toBe(true);
    await repeat.click();
    await expect(repeat).toHaveAttribute('aria-pressed', 'false');
    await stage.getByRole('button', { name: 'Shuffle', exact: true }).click();
    await expect(stage.getByRole('button', { name: 'Shuffle', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.screenshot({ path: testInfo.outputPath('solo-player.png') });
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByLabel('Your name or nickname').fill('Player host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
    await expectControlsFit(page);
    await stage.getByRole('button', { name: 'Mute', exact: true }).click();
    await expect(stage.getByRole('button', { name: 'Unmute', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await stage.getByRole('button', { name: 'Unmute', exact: true }).click();
    await expect(stage.getByRole('button', { name: 'Mute', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Share room', exact: true }).click();
    await expect(page.getByTestId('shared-room-code')).toHaveText((await page.getByTestId('room-code').textContent()) || '');
    await expect(page.getByRole('dialog', { name: 'Listen together' }).getByRole('button', { name: 'Copy link', exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('room-sharing.png') });
    await page.getByRole('button', { name: 'Close room sharing' }).click();
    await expect(stage.getByRole('slider', { name: 'Seek', exact: true })).toBeEnabled();
    if (width >= 769 && height >= 640) {
      const artworkColumn = await stage.locator('.player-cover-column').boundingBox();
      const progress = await stage.locator('.transport-progress').boundingBox();
      expect(progress!.y).toBeGreaterThanOrEqual(artworkColumn!.y + artworkColumn!.height - 1);
      expect(Math.abs(progress!.x + progress!.width / 2 - artworkColumn!.x - artworkColumn!.width / 2)).toBeLessThan(1);
    }
    await page.screenshot({ path: testInfo.outputPath('room-player.png') });
  });
}
