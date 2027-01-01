import { expect, test } from '@playwright/test';

test('a solo player shares neither room credits nor transport before hosting or after leaving', async ({ page }) => {
  // Complete three changes of listening context without relaxing individual checks.
  test.setTimeout(60_000);
  const events: string[] = [];
  // Keep only event names. Polling may still be in use while a socket upgrades.
  function observe(payload: string) {
    for (const frame of payload.split('\x1e')) {
      const match = /^42\d*\["(room:track|room:playback-mode|room:create|room:leave|player:state|presence:solo)"/.exec(frame);
      if (match) events.push(match[1]);
    }
  }
  page.on('websocket', socket => {
    if (socket.url().includes('/socket.io/')) socket.on('framesent', frame => observe(frame.payload.toString()));
  });
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/socket.io/')) observe(request.postData() ?? '');
  });
  const roomEvents = () => events.filter(name => ['player:state', 'room:track', 'room:playback-mode'].includes(name));
  const audio = page.locator('audio.native-player-source').first();
  const first = page.getByRole('button', { name: /^Play E2E Public Room Track by/ });
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on&e2eCapture=web-audio');
  await first.click();
  await expect(audio).toHaveJSProperty('paused', false);
  await expect.poll(() => events).toContain('presence:solo');
  await expect.poll(() => audio.evaluate(node => (node as HTMLAudioElement).currentTime)).toBeGreaterThan(1);
  await audio.evaluate(node => {
    (node as HTMLAudioElement).currentTime = 3;
  });
  await expect.poll(() => audio.evaluate(node => (node as HTMLAudioElement).currentTime)).toBeGreaterThan(3);
  expect(roomEvents()).toEqual([]);
  events.length = 0;
  await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  const select = page.getByRole('button', { name: 'Select E2E Public Room Track', exact: true });
  if (await select.isVisible()) await select.click();
  const name = page.getByLabel('Your name or nickname');
  await name.fill('River');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/);
  await expect.poll(() => events).toContain('room:create');
  await expect.poll(roomEvents).toContain('player:state');
  await page.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
  await page.getByRole('button', { name: /^Play Second room track by/ }).click();
  await expect.poll(roomEvents).toContain('room:track');
  await expect(audio).toHaveJSProperty('paused', false);
  await page.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
  await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
  await page.getByRole('button', { name: 'Close room and keep listening', exact: true }).click();
  await expect.poll(() => events).toContain('room:leave');
  events.length = 0;
  await first.click();
  await expect(audio).toHaveJSProperty('paused', false);
  await expect.poll(() => audio.evaluate(node => (node as HTMLAudioElement).currentTime)).toBeGreaterThan(1);
  expect(roomEvents()).toEqual([]);
});
