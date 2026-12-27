import { PNG } from 'pngjs';
import { renderedTextContrast } from './helpers/renderedContrast';
import { mockPaseo } from './helpers/listeningRequests';
import { io } from 'socket.io-client';
import { expect, test, type Page } from '@playwright/test';

async function hostRoom(page: Page, fixture = '') {
  await page.goto('/?e2eRoom=public' + fixture);
  // Room setup starts at the same control even if the discovery banner updates.
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await page.getByRole('region', { name: 'Join or host a room' }).getByRole('button', { name: 'Open a room', exact: true }).click();
  const setup = page.getByRole('dialog', { name: 'Open a room', exact: true });
  await expect(setup).toBeVisible();
  // The dialog can move while the mobile track picker scrolls. Wait for
  // its entry only. Descendant animations may keep running throughout setup.
  await expect.poll(() => setup.evaluate(element => element.getAnimations().some(animation => animation.playState === 'running'))).toBe(false);
  const publicTrack = setup.getByRole('button', { name: 'Select E2E Public Room Track', exact: true });
  await publicTrack.click();
  await expect(publicTrack).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Your name or nickname').fill('Room host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  // Geometry assertions need the Room entry translation to finish.
  await expect
    .poll(() =>
      page
        .locator('.player-room-mode')
        .evaluate(element =>
          element
            .getAnimations({ subtree: true })
            .some(animation => animation instanceof CSSAnimation && animation.animationName === 'room-presence-arrives' && animation.playState === 'running')
        )
    )
    .toBe(false);
  return (await page.getByTestId('room-code').innerText()).trim();
}

async function expectConversationFits(page: Page) {
  const options = page.getByRole('button', { name: 'Room menu', exact: true });
  const compact = await options.isVisible();
  for (const name of [compact ? 'Room menu' : 'Connect account', 'Track info', 'Share room', 'Keep listening and browse']) {
    const control = page.getByRole('button', { name, exact: true });
    await expect(control).toBeVisible();
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  const heading = await page.locator('.player-track-heading').evaluate(element => {
    const title = element.querySelector('h2')!.getBoundingClientRect();
    const info = element.querySelector('button')!.getBoundingClientRect();
    return { titleRight: title.right, infoLeft: info.left, infoTop: info.top, titleBottom: title.bottom };
  });
  expect(heading.infoLeft).toBeGreaterThanOrEqual(heading.titleRight);
  expect(heading.infoTop).toBeLessThan(heading.titleBottom);
  await expect(page.locator('.cover .room-release-details-trigger')).toHaveCount(0);
  expect(
    await page.locator('.track-copy').evaluate(element => {
      const info = element.querySelector('.room-release-details-trigger')!.getBoundingClientRect();
      const tip = element.querySelector('.contribution-action')?.getBoundingClientRect();
      return !tip || info.right <= tip.left || tip.right <= info.left || info.bottom <= tip.top || tip.bottom <= info.top;
    })
  ).toBe(true);
  const bounds = await page.evaluate(() => {
    const player = document.querySelector('.player-stage')!.getBoundingClientRect();
    const composer = document.querySelector('#room-panel-chat .room-chat-form')!.getBoundingClientRect();
    const nav = document.querySelector('.bottom-nav')!.getBoundingClientRect();
    const conversation = document.querySelector('#room-panel-chat .room-chat-list')!.getBoundingClientRect();
    return {
      conversationHeight: conversation.height,
      playerTop: player.top,
      playerBottom: player.bottom,
      playerRight: player.right,
      composerLeft: composer.left,
      composerTop: composer.top,
      composerBottom: composer.bottom,
      bottom: nav.height ? nav.top : innerHeight,
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth
    };
  });
  expect(bounds.conversationHeight).toBeGreaterThanOrEqual(80);
  expect(bounds.playerTop).toBeGreaterThanOrEqual(0);
  expect(bounds.composerTop >= bounds.playerBottom - 1 || bounds.composerLeft >= bounds.playerRight - 1).toBe(true);
  expect(bounds.playerBottom).toBeLessThanOrEqual(bounds.bottom + 1);
  expect(bounds.composerBottom).toBeLessThanOrEqual(bounds.bottom + 1);
  expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.width);
}

test('a host can browse past the first six tracks and refine the queue search', async ({ page }) => {
  await hostRoom(page, '&e2eCatalog=wide');
  await page.getByRole('button', { name: /Queue/ }).click();
  const browse = page.getByRole('button', { name: 'Browse catalog' });
  await browse.click();
  const results = page.locator('.room-track-results');
  const firstTrack = await results.getByRole('button').first().getAttribute('aria-label');
  await expect(results.getByRole('button')).toHaveCount(6);
  await page.getByRole('button', { name: 'Next results' }).click();
  await expect(results.getByRole('button', { name: firstTrack!, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Previous results' }).click();
  await expect(results.getByRole('button').first()).toHaveAttribute('aria-label', firstTrack!);
  await page.getByRole('textbox', { name: 'Find a track to add next' }).fill('7 sélection');
  await expect(results.getByRole('button')).toHaveCount(1);
  await expect(results).toContainText('Session selection 7');
  await browse.click();
  await expect(browse).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('textbox', { name: 'Find a track to add next' })).toHaveValue('7 sélection');
  await browse.click();
  await expect(results.getByRole('button')).toHaveCount(1);
});

for (const [width, height] of [
  [320, 568],
  [390, 844],
  [768, 1024],
  [844, 390],
  [1024, 768]
]) {
  test(`room conversation fits ${width}×${height} without losing playback or drafts`, async ({ page }, testInfo) => {
    const duplicateKeys: string[] = [];
    page.on('console', message => {
      if (message.text().includes('Encountered two children with the same key')) duplicateKeys.push(message.text());
    });
    await page.setViewportSize({ width, height });
    await hostRoom(page);
    await expectConversationFits(page);
    const draft = page.getByRole('textbox', { name: 'Message the room' });
    await draft.fill('Keep this thought');
    await page.getByRole('button', { name: /Queue/ }).click();
    await expect(page.locator('.room-track-results')).toHaveCount(0);
    await page.getByRole('button', { name: 'Browse catalog', exact: true }).click();
    await expect(page.locator('.room-track-results')).toBeVisible();
    await page.getByRole('button', { name: 'Browse catalog', exact: true }).click();
    await expect(page.locator('.room-track-results')).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: 'Request a track' })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Find a track to add next' }).fill('Something soulful');
    if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await page.getByRole('tab', { name: /People/ }).click();
    const options = page.getByRole('button', { name: 'Room menu', exact: true });
    if (width <= 960) {
      await options.click();
      const sheet = page.getByRole('dialog', { name: 'Room menu' });
      await expect(sheet).toBeVisible();
      for (const name of ['Edit room', 'Wallet Connect account', 'Close room']) {
        const action = sheet.getByRole('button', { name, exact: true });
        await expect(action).toBeInViewport();
        expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
    } else await expect(options).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Close room', exact: true })).toBeVisible();
    if (width <= 960) {
      await page.getByRole('button', { name: 'Close menu', exact: true }).click();
      await expect(options).toBeFocused();
    }
    await expect(page.locator('.host-contributions')).toBeVisible();
    if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await page.getByRole('tab', { name: 'Chat', exact: true }).click();
    await expect(draft).toHaveValue('Keep this thought');
    await expectConversationFits(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('log')).toContainText('Keep this thought');
    await expect(draft).toHaveValue('');
    await page.screenshot({ path: testInfo.outputPath('room-conversation.png') });
    await page.getByRole('button', { name: /Queue/ }).click();
    await expect(page.getByRole('textbox', { name: 'Find a track to add next' })).toHaveValue('Something soulful');
    await expect(page.getByRole('button', { name: 'Send request' })).toHaveCount(0);
    await page.getByRole('textbox', { name: 'Find a track to add next' }).fill('E2E Protected');
    await page.getByRole('button', { name: /^Add to queue E2E Protected Room Track by/ }).click();
    await expect(page.locator('.host-lineup ol')).toContainText('E2E Protected Room Track');
    await expect(page.getByRole('textbox', { name: 'Find a track to add next' })).toHaveValue('');
    if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await page.getByRole('tab', { name: 'Chat', exact: true }).click();
    if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await page.getByRole('tab', { name: 'Chat', exact: true }).press('ArrowRight');
    await expect(page.getByRole('tab', { name: /People/ })).toBeFocused();
    expect(duplicateKeys, 'Room panels must keep distinct component identities').toEqual([]);
  });
}

test('chat tab counts unread arrivals while viewing suggestions and preserves the live audio', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const host = await hostContext.newPage();
    const roomId = await hostRoom(host);
    const guest = await guestContext.newPage();
    await guest.goto(`/#/rooms/${roomId}`);
    await guest.getByRole('textbox', { name: 'Your name or nickname' }).fill('Mina');
    await guest.getByRole('button', { name: 'Join and listen' }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
    await guest.evaluate(() => {
      (window as unknown as { roomAudio: Element }).roomAudio = document.querySelectorAll('audio.native-player-source')[1];
    });
    await guest.getByRole('textbox', { name: 'Message the room' }).fill('Here with you');
    await guest.getByRole('button', { name: 'Send message' }).click();
    await expect(host.getByRole('log')).toContainText('Here with you');
    await host.getByRole('button', { name: /Queue/ }).click();
    for (const text of ['Another thought', 'One more']) {
      await guest.getByRole('textbox', { name: 'Message the room' }).fill(text);
      await guest.getByRole('button', { name: 'Send message' }).click();
      await expect(guest.getByRole('log')).toContainText(text);
    }
    await expect(host.locator('#room-tab-chat').getByLabel('2 unread messages')).toHaveText('2');
    await host.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await host.locator('#room-tab-chat').click();
    await expect(host.getByRole('log')).toContainText('One more');
    await expect(host.locator('#room-tab-chat .room-request-count')).toHaveCount(0);
    const ownMessage = guest.locator(".room-chat-row[data-self='true']").filter({ hasText: 'Here with you' });
    await expect(ownMessage).toBeVisible();
    await expect(ownMessage.locator('.room-chat-you')).toHaveText('You');
    await expect(ownMessage.locator('.room-chat-role')).toHaveCount(0);
    expect(await ownMessage.evaluate(element => getComputedStyle(element).flexDirection)).toBe('row');
    if (await guest.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await guest.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await guest.getByRole('tab', { name: /People/ }).click();
    await expect(guest.locator('.listener-list')).toContainText('Mina');
    if (await guest.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await guest.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await guest.getByRole('tab', { name: 'Chat', exact: true }).click();
    expect(
      await guest.evaluate(() => (window as unknown as { roomAudio: Element }).roomAudio === document.querySelectorAll('audio.native-player-source')[1])
    ).toBe(true);
    await expectConversationFits(guest);
    await guest.getByRole('textbox', { name: 'Message the room' }).fill('A thought during reconnect');
    await guestContext.setOffline(true);
    await expect(guest.getByRole('button', { name: 'Send message' })).toBeDisabled({ timeout: 15000 });
    await expect(guest.locator('.room-header-meta')).not.toContainText(/\d+ here/);
    await expect(guest.getByRole('tab', { name: 'People', exact: true })).toBeVisible();
    await expect(guest.getByRole('textbox', { name: 'Message the room' })).toHaveValue('A thought during reconnect');
    await expect(ownMessage).toBeVisible();
    await guestContext.setOffline(false);
    await expect(guest.getByRole('button', { name: 'Send message' })).toBeEnabled({ timeout: 15000 });
    await expect(ownMessage).toBeVisible();
  } finally {
    await guestContext.close();
    await hostContext.close();
  }
});

for (const [width, height] of [
  [390, 844],
  [1440, 1000]
]) {
  test(`protected room status stays clear of reactions at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height });
    await hostRoom(page);
    await page.getByRole('button', { name: 'Queue', exact: true }).click();
    await page.getByRole('textbox', { name: 'Find a track to add next' }).fill('E2E Protected');
    await page.getByRole('button', { name: 'Add to queue E2E Protected Room Track by Dotify Room Host' }).click();
    await expect(page.locator('.host-lineup')).toContainText('Next');
    await page.getByRole('button', { name: 'Play next' }).click();
    await expect(page.getByTestId('access-warning')).toBeVisible();
    await page.getByRole('button', { name: 'Not now' }).click();
    const status = page.getByTestId('locked-player-state');
    const reactions = page.locator('.room-reaction-dock');
    await expect(status).toBeVisible();
    await expect(reactions.getByRole('button', { name: 'React heart' })).toBeVisible();
    const offer = page.locator('.player-stage .listening-choice');
    await expect(offer).toContainText('Access needed to play');
    await expect(offer.getByRole('button', { name: 'Unlock listening' })).toBeEnabled();
    const offerBounds = (await offer.boundingBox())!;
    const reactionBounds = (await reactions.boundingBox())!;
    expect(offerBounds.y + offerBounds.height).toBeLessThanOrEqual(reactionBounds.y + 1);
    expect(offerBounds.y).toBeGreaterThanOrEqual(0);
    expect(offerBounds.y + offerBounds.height).toBeLessThanOrEqual(height);
    expect(offerBounds.x).toBeGreaterThanOrEqual(0);
    expect(offerBounds.x + offerBounds.width).toBeLessThanOrEqual(width);
    await expect(page.locator('.host-lineup summary')).toContainText('Nothing queued');
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
    await page.screenshot({ path: testInfo.outputPath(`protected-room-${width}.png`) });
    if (width === 390) {
      await page.setViewportSize({ width: 568, height: 320 });
      await expect(offer.getByRole('button', { name: 'Unlock listening' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Next track', exact: true })).toBeInViewport({ ratio: 1 });
    }
  });
}

test('a catalog suggestion can be curated into Up next without starting or paying for it', async ({ browser }) => {
  // Two independent clients boot and establish a real room before curation.
  // Keep each assertion's normal deadline; allow setup on a loaded CI runner.
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const host = await hostContext.newPage();
    const roomId = await hostRoom(host);
    const guest = await guestContext.newPage();
    await guest.goto(`/#/rooms/${roomId}`);
    await guest.getByLabel('Your name or nickname').fill('Mina');
    await guest.getByRole('button', { name: 'Join and listen' }).click();
    // Join submits asynchronously: the previous player's Queue can still be
    // actionable before the Room acknowledgement replaces that view.
    const guestRoom = guest.getByRole('region', { name: 'Shared listening room', exact: true });
    await expect(guestRoom.getByTestId('room-code')).toHaveText(roomId);
    await guestRoom.getByRole('button', { name: 'Queue', exact: true }).click();
    const queue = guest.getByRole('dialog', { name: 'Room queue', exact: true });
    await expect(queue).toBeVisible();
    const search = queue.getByRole('textbox', { name: 'Request a track' });
    await search.fill('A track outside the catalog');
    await expect(guest.getByText('No matching track in the available catalog. Try another title or artist.')).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Send request' })).toBeDisabled();
    await search.fill('Protected');
    await guest.getByRole('button', { name: 'Suggest E2E Protected Room Track by Dotify Room Host' }).click();
    await guest.getByRole('button', { name: 'Send request' }).click();
    await host.getByRole('button', { name: /Queue/ }).click();
    const suggestions = host.getByLabel('Track requests', { exact: true });
    await expect(suggestions).toContainText('Mina');
    await suggestions.getByRole('button', { name: 'Add E2E Protected Room Track to Up next' }).click();
    await expect(host.locator('.host-lineup ol')).toContainText('E2E Protected Room Track');
    await expect(suggestions).toContainText('Added to Up next');
    await expect(host.locator('.track-copy h2')).toHaveText('E2E Public Room Track');
    await expect(host.getByTestId('access-warning')).toHaveCount(0);
  } finally {
    await guestContext.close();
    await hostContext.close();
  }
});

test('a host sees one room code and an invite-first state while alone', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => Reflect.set(window, '__sharedRoomInvite', data)
    });
  });
  const roomId = await hostRoom(page);

  await expect(page.getByTestId('room-code')).toHaveCount(1);
  if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
    await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
  await page.getByRole('tab', { name: /People/ }).click();
  await expect(page.getByRole('button', { name: 'Copy invite' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Share room' }).click();
  const invite = page.getByRole('dialog', { name: 'Listen together' });
  await expect(invite.getByRole('button', { name: 'Copy link' })).toBeVisible();
  await expect(invite.getByRole('button', { name: 'Enlarge QR' })).toBeVisible();
  await invite.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (Reflect.get(window, '__sharedRoomInvite') as ShareData | undefined)?.url)).toContain(`#/rooms/${roomId}`);
});

test('a room requires a chosen host name instead of presenting a role as identity', async ({ page }) => {
  await page.goto('/?e2eRoom=public');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  const name = page.getByLabel('Your name or nickname');
  const open = page.getByRole('button', { name: 'Open the room', exact: true });

  await expect(name).toHaveValue('');
  await expect(open).toBeDisabled();
  await name.fill('Host');
  await expect(open).toBeDisabled();
  await name.fill('Gaby');
  await expect(open).toBeEnabled();
});

test('compact keyboard viewport leaves space to compose and restores after resize', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await hostRoom(page);
  await page.getByRole('textbox', { name: 'Message the room' }).fill('Still listening');
  // Simulate the visual viewport resize event, not a real iOS keyboard.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 430 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-keyboard-open', 'true');
  const composerBottom = await page.getByRole('textbox', { name: 'Message the room' }).evaluate(element => element.getBoundingClientRect().bottom);
  expect(composerBottom).toBeLessThanOrEqual(430);
  await expect(page.locator('.player-stage')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message the room' })).toHaveValue('Still listening');
  await page.evaluate(() => {
    Reflect.deleteProperty(window.visualViewport!, 'height');
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-keyboard-open', 'false');
  await expectConversationFits(page);
});

test('desktop keeps playback visible across People and Chat and returns from artist support', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await hostRoom(page);
  await page.getByRole('textbox', { name: 'Message the room' }).fill('A place to listen together');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('log')).toContainText('A place to listen together');
  await expectConversationFits(page);
  const stage = (await page.locator('.player-stage').boundingBox())!;
  const reactions = (await page.locator('.room-reaction-dock').boundingBox())!;
  expect(reactions.width).toBeGreaterThanOrEqual(stage.width - 40);
  await page.screenshot({ path: testInfo.outputPath('room-conversation.png') });
  const draft = page.getByLabel('Message the room');
  await draft.fill('Still here');
  const audio = page.locator('audio').first();
  const original = await audio.elementHandle();
  await page.getByRole('tab', { name: /People/ }).click();
  await expect(page.getByLabel('People and room controls')).toBeVisible();
  await expect(page.locator('.host-contributions')).toBeVisible();
  await expect(draft).toBeHidden();
  expect(await page.locator('.player-stage').boundingBox()).toEqual(stage);
  await page.getByRole('tab', { name: 'Chat' }).click();
  await expect(draft).toHaveValue('Still here');
  expect(await audio.evaluate((element, source) => element === source, original)).toBe(true);
  await page.locator('.player-artist-link').click();
  await expect(page.locator('.player-dock')).toBeVisible();
  await page.getByRole('button', { name: 'Room live', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Message the room' })).toBeVisible();
});

test('room controls fit a small desktop and the QR remains discoverable', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await hostRoom(page);
  await expect(page.getByRole('textbox', { name: 'Message the room' })).toBeVisible();
  if (await page.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
    await page.getByRole('button', { name: 'Close room queue', exact: true }).click();
  await page.getByRole('tab', { name: /People/ }).click();
  await page.getByRole('button', { name: 'Share room' }).click();
  await page.getByRole('button', { name: 'Enlarge QR' }).click();
  await expect(page.getByRole('dialog')).toContainText('Scan to join');
  await page.getByRole('button', { name: 'Close projected QR' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('pinching a Room does not collapse the conversation into the keyboard layout', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await hostRoom(page);
  const composer = page.getByRole('textbox', { name: 'Message the room' });
  await composer.fill('A little closer');
  const log = page.getByRole('log');
  const height = (await log.boundingBox())!.height;
  expect(height).toBeGreaterThan(80);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await expect.poll(() => page.evaluate(() => window.visualViewport!.scale)).toBe(2);
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'false');
  expect((await log.boundingBox())!.height).toBeCloseTo(height, 0);
  await devtools.send('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  await expect(composer).toHaveValue('A little closer');
  await expectConversationFits(page);
});

for (const [art, gray] of [
  ['white', 255],
  ['black', 0]
] as const) {
  test('rendered text contrast across a ' + art + ' cover and accessible Room controls at large text sizes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockPaseo(page);
    const cover = new PNG({ width: 64, height: 64 });
    cover.data.fill(gray);
    for (let i = 3; i < cover.data.length; i += 4) cover.data[i] = 255;
    await page.route('**/*bafy-e2e-cover*/**', route =>
      route.fulfill({
        contentType: 'image/png',
        headers: { 'access-control-allow-origin': '*' },
        body: PNG.sync.write(cover)
      })
    );
    await hostRoom(page, '&e2eResponsiveCover=on&e2eSync=on');
    // srcset density-corrects naturalWidth. Inspect the actual decoded
    // bitmap so a network fallback cannot make the contrast test pass.
    const width = await page.locator('.player-stage .cover img').evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      const bitmap = await createImageBitmap(image);
      const width = bitmap.width;
      bitmap.close();
      return width;
    });
    expect(width).toBe(64);
    await page.evaluate(() => document.fonts.ready);
    const samples = await renderedTextContrast(page);
    expect(samples.map(sample => sample.text)).toEqual(expect.arrayContaining(['Save', 'Dotify Room Host']));
    expect(samples.filter(sample => sample.ratio < sample.minimum)).toEqual([]);

    await page.setViewportSize({ width: 720, height: 450 });
    await expect.poll(async () => (await page.getByRole('tab', { name: /People/ }).boundingBox())!.width).toBeGreaterThanOrEqual(44);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addStyleTag({ content: 'html {font-size:200% !important}' });
    await expect.poll(() => page.locator('main').evaluate(main => main.scrollWidth <= main.clientWidth)).toBe(true);
    await expectConversationFits(page);
    for (const [width, height] of [
      [568, 320],
      [720, 450],
      [320, 568],
      [390, 844]
    ]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.locator('main').evaluate(main => main.scrollWidth <= main.clientWidth)).toBe(true);
      await expect.poll(async () => (await page.getByRole('log').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await page.locator('.player-artist-link').click();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await expect(page.locator('.artist-profile-view')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const save = page.locator('.artist-release-actions .favorite-action').first();
      await save.scrollIntoViewIfNeeded();
      await expect(save).toHaveAccessibleName(/Save .+ on this device/);
      const dock = page.locator('.player-dock');
      await expect(dock.locator('.favorite-action')).toBeVisible();
      expect((await dock.locator('.player-dock-title').boundingBox())!.width).toBeGreaterThanOrEqual(44);
    }
  });
}

for (const scenario of ['zoomed-chat', 'zoomed-chat-tab']) {
  test(`composer remains above the keyboard with ${scenario}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await hostRoom(page);
    if (scenario === 'resized-requests') await page.getByRole('button', { name: /Queue/ }).click();
    const input = page.getByRole('textbox', {
      name: scenario.startsWith('zoomed-chat') ? 'Message the room' : 'Find a track to add next',
      includeHidden: true
    });
    await input.fill('My words remain visible');
    await expect(page.locator('.bottom-nav')).toBeVisible();
    await page.evaluate(kind => {
      Reflect.set(window, '__originalRoomAudio', document.querySelector('audio'));
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
      Object.defineProperty(window.visualViewport, 'offsetTop', { configurable: true, value: 24 });
      Object.defineProperty(window.visualViewport, 'scale', { configurable: true, value: kind.startsWith('zoomed-chat') ? 1.15 : 1 });
      Object.defineProperty(window.visualViewport, 'width', { configurable: true, value: kind.startsWith('zoomed-chat') ? 320 : 390 });
      Object.defineProperty(window.visualViewport, 'offsetLeft', { configurable: true, value: kind.startsWith('zoomed-chat') ? 35 : 0 });
      if (kind === 'resized-requests') Object.defineProperty(window, 'innerHeight', { configurable: true, value: 310 });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    }, scenario);
    await expect(page.locator('.app-shell')).toHaveAttribute('data-keyboard-open', 'true');
    await expect.poll(() => input.evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThanOrEqual(334);
    expect(await input.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
    await expect(input).toHaveValue('My words remain visible');
    await expect(page.locator('.player-stage')).toBeVisible();
    await expect(page.locator('.player-stage').getByRole('slider')).toBeVisible();
    await expect(page.locator('.room-composer-play')).toBeVisible();
    expect((await page.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(80);
    await page.screenshot({ path: testInfo.outputPath(`${scenario}.png`) });
    if (scenario === 'zoomed-chat-tab') await page.getByRole('button', { name: /Queue/ }).click();
    else await page.getByRole('button', { name: 'Finish typing' }).click();
    // WebKit may keep the keyboard geometry after focus has already left.
    await expect(input).not.toBeFocused();
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    await expect(page.locator('.app-shell')).toHaveAttribute('data-keyboard-open', 'true');
    const closingBounds = await page.locator('.app-shell').boundingBox();
    expect(closingBounds!.x).toBe(scenario.startsWith('zoomed-chat') ? 35 : 0);
    expect(closingBounds!.width).toBe(scenario.startsWith('zoomed-chat') ? 320 : 390);
    await expect(page.locator('.bottom-nav')).toBeHidden();
    await page.evaluate(() => {
      for (const name of ['height', 'offsetTop', 'scale', 'width', 'offsetLeft']) Reflect.deleteProperty(window.visualViewport!, name);
      // innerHeight is an own Window accessor: deleting it removes the real
      // measurement too. Restore a valid resting height after the simulation.
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('.bottom-nav')).toBeVisible();
    const restoredBounds = await page.locator('.app-shell').boundingBox();
    expect(restoredBounds!.x).toBe(0);
    expect(restoredBounds!.width).toBe(390);
    await expect(input).toHaveValue('My words remain visible');
    expect(await page.evaluate(() => document.querySelector('audio') === Reflect.get(window, '__originalRoomAudio'))).toBe(true);
  });
}

test('switching panels while typing keeps the tapped tab in place until release', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await hostRoom(page);
  await page.getByRole('textbox', { name: 'Message the room' }).fill('Keep my place');
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 430 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
  await expect(page.locator('.bottom-nav')).toBeHidden();
  const requests = page.getByRole('button', { name: /Queue/ });
  const bounds = await requests.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  await page.mouse.down();
  // Let the blur-triggered layout update occur before the finger is released.
  await page.waitForTimeout(250);
  const duringPress = await requests.boundingBox();
  await page.mouse.up();
  expect(duringPress!.y).toBeCloseTo(bounds!.y, 0);
  await expect(page.getByRole('textbox', { name: 'Find a track to add next' })).toBeVisible();
});

test('focus waits for keyboard geometry without moving the player or tabs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await hostRoom(page);
  const stage = page.locator('.player-stage');
  const before = await stage.boundingBox();
  await page.getByRole('textbox', { name: 'Message the room' }).focus();
  await page.waitForTimeout(550); // includes every bounded delayed viewport read
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'false');
  await expect(page.locator('.bottom-nav')).toBeVisible();
  const afterFocus = await stage.boundingBox();
  expect(afterFocus!.y).toBeCloseTo(before!.y, 0);
  expect(afterFocus!.height).toBeCloseTo(before!.height, 0);
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 430 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
  // Near-threshold frames during dismissal must not flip between two layouts.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 740 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
  await page.evaluate(() => {
    Reflect.deleteProperty(window.visualViewport!, 'height');
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'false');
  const restored = await stage.boundingBox();
  expect(restored!.height).toBeCloseTo(before!.height, 0);
});

test('keyboard restores the original browser inset after dismissal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 644 });
  });
  await hostRoom(page);
  const shell = page.locator('.app-shell');
  await page.getByRole('textbox', { name: 'Message the room' }).fill('Keep my draft');
  await expect(shell).toHaveAttribute('data-composing', 'false');
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'true');
  await page.getByRole('button', { name: 'Finish typing' }).click();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 644 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'false');
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message the room' })).toHaveValue('Keep my draft');
});

test('keyboard rotation preserves browser chrome and relearns the resting viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 644 });
  });
  await hostRoom(page);
  const shell = page.locator('.app-shell');
  const input = page.getByRole('textbox', { name: 'Message the room' });
  await input.fill('Rotate without losing this');
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'true');
  // Publish the rotated layout and keyboard geometry atomically, as a single
  // viewport observation. Native orientation/keyboard animation needs device QA.
  await page.evaluate(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 844 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 390 });
    Object.defineProperty(window.visualViewport, 'width', { configurable: true, value: 844 });
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 90 });
    window.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'true');
  await input.evaluate(element => element.blur());
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'false');
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await expect(input).toHaveValue('Rotate without losing this');
  // New orientation has an 80px resting inset, rather than the old 200px.
  await input.focus();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 150 });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });
  await expect(shell).toHaveAttribute('data-composing', 'true');
});

test('keyboard transition retains an opaque canvas, player geometry and drafts across transient empty frames', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await hostRoom(page);
  const shell = page.locator('.app-shell');
  const stage = page.locator('.player-stage');
  const before = await stage.boundingBox();
  await page.evaluate(() => Reflect.set(window, '__transitionAudio', document.querySelector('audio')));
  for (const tab of ['Chat']) {
    await page.getByRole(tab === 'Queue' ? 'button' : 'tab', { name: new RegExp(`^${tab}`) }).click();
    const input = page.getByRole('textbox', { name: tab === 'Chat' ? 'Message the room' : 'Find a track to add next' });
    await input.fill(`Draft in ${tab}`);
    for (const height of [0, 500, 0, 310, Number.NaN, 310]) {
      const previous = await shell.boundingBox();
      await page.evaluate(height => {
        Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height });
        window.visualViewport!.dispatchEvent(new Event('resize'));
        return new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      }, height);
      if (!height || !Number.isFinite(height)) {
        expect((await shell.boundingBox())!.height).toBe(previous!.height);
      } else {
        await expect(shell).toHaveAttribute('data-composing', 'true');
        // The keyboard gets a compact transport, retaining pause and progress
        // while leaving actual space for the live conversation.
        await expect(page.locator('.room-reaction-dock')).toBeHidden();
        const keyboardStage = (await stage.boundingBox())!;
        expect(keyboardStage.height).toBeLessThan(before!.height);
        await expect(page.locator('.room-composer-play')).toBeVisible();
        await expect(page.locator('.transport-progress')).toBeVisible();
        expect((await page.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(80);
        const inputBounds = (await input.boundingBox())!;
        expect(inputBounds.y + inputBounds.height).toBeLessThanOrEqual(height);
      }
      const canvas = await page.evaluate(() =>
        [document.documentElement, document.body, document.querySelector('.app-shell')!].map(element => getComputedStyle(element).backgroundColor)
      );
      const expectedCanvas = 'rgb(9, 14, 22)';
      expect(canvas).toEqual([expectedCanvas, expectedCanvas, expectedCanvas]);
      await expect(input).toHaveValue(`Draft in ${tab}`);
    }
    await page.screenshot({ path: testInfo.outputPath(`keyboard-${tab.toLowerCase()}.png`) });
    await page.getByRole('button', { name: 'Finish typing' }).click();
    await page.evaluate(() => {
      Reflect.deleteProperty(window.visualViewport!, 'height');
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(shell).toHaveAttribute('data-composing', 'false');
    await expect(page.locator('.bottom-nav')).toBeVisible();
  }
  expect(await page.evaluate(() => Reflect.get(window, '__transitionAudio') === document.querySelector('audio'))).toBe(true);
  await page.locator('.bottom-nav').getByRole('button', { name: 'Music', exact: true }).click();
  await expect(shell).toHaveAttribute('data-room-focus', 'false');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).overflowY)).not.toBe('hidden');
});

for (const initialHeight of [0, Number.NaN]) {
  test(`keyboard transition recovers from invalid initial height ${initialHeight} after focus`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(height => {
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: height });
    }, initialHeight);
    await hostRoom(page);
    const input = page.getByRole('textbox', { name: 'Message the room' });
    await input.fill('The first valid frame can arrive after focus');
    await page.evaluate(() => {
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
    const box = (await input.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(310);
    await page.getByRole('button', { name: 'Finish typing' }).click();
    await page.evaluate(() => {
      Reflect.deleteProperty(window.visualViewport!, 'height');
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(page.locator('.app-shell')).toHaveAttribute('data-composing', 'false');
    await expect(page.locator('.bottom-nav')).toBeVisible();
    await expect(input).toHaveValue('The first valid frame can arrive after focus');
  });
}

test('live reactions reach both participants after dismissing Queue and do not replay on return', async ({ browser }, testInfo) => {
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const host = await hostContext.newPage();
    const code = await hostRoom(host);
    const guest = await guestContext.newPage();
    guest.setDefaultTimeout(5000);
    await guest.goto(`/#/rooms/${code}`);
    await guest.getByLabel('Your name or nickname').fill('Mina');
    await guest.getByRole('button', { name: 'Join and listen' }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
    await host.getByRole('textbox', { name: 'Message the room' }).fill('That bassline. Stay for the next track.');
    await host.getByRole('button', { name: 'Send message' }).click();
    await expect(guest.locator('.room-chat-role')).toHaveText('Host');
    await guest.getByRole('textbox', { name: 'Message the room' }).fill('Right here with you.');
    await guest.getByRole('button', { name: 'Send message' }).click();
    await expect(host.getByRole('log')).toContainText('Right here with you.');
    for (const view of [host, guest]) {
      const incoming = view.locator('.room-chat-row:not([data-self]) .room-chat-body');
      const outgoing = view.locator('.room-chat-row[data-self] .room-chat-body');
      await expect(incoming.locator('time')).toBeVisible();
      await expect(outgoing.locator('time')).toBeVisible();
      const left = (await incoming.boundingBox())!;
      const right = (await outgoing.boundingBox())!;
      expect(left.x + left.width / 2).toBeLessThan(right.x + right.width / 2);
    }
    await guest.getByRole('button', { name: 'Queue', exact: true }).click();
    await guest.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await guest.getByRole('button', { name: 'React heart', exact: true }).click();
    await expect(host.locator('.room-reaction-activity')).toContainText('Mina');
    await expect(guest.locator('.room-reaction-activity')).toContainText('You');
    await expect(host.locator('.room-reaction-trail > span')).toHaveCount(1);
    await host.screenshot({ path: testInfo.outputPath('desktop-live-chat.png') });
    if (await guest.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await guest.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await guest.getByRole('tab', { name: 'Chat', exact: true }).click();
    await guest.screenshot({ path: testInfo.outputPath('mobile-live-chat.png') });
    await expect(guest.locator('.room-reaction-trail > span')).toHaveCount(0);
    await guest.getByRole('button', { name: 'More reactions' }).click();
    const palette = guest.getByRole('group', { name: 'All reactions', exact: true });
    await expect(palette.getByRole('button', { name: 'React heart', exact: true })).toBeFocused();
    await expect(palette.getByRole('checkbox')).toHaveCount(0);
    await palette.getByRole('button', { name: 'React sparkle' }).click();
    await expect(guest.getByRole('button', { name: 'More reactions' })).toBeFocused();
    await expect(guest.locator('.room-reaction-activity')).toContainText('reacted sparkle');
    await expect(guest.locator('.room-reaction-trail > span')).toHaveText(['✨']);
    await expect(host.locator('.room-reaction-activity')).toContainText('Mina reacted sparkle');
    await guest.getByRole('button', { name: 'More reactions' }).click();
    await palette.press('Escape');
    await expect(guest.getByRole('button', { name: 'More reactions' })).toBeFocused();
    await guest.locator('.bottom-nav').getByRole('button', { name: 'Music', exact: true }).click();
    await guest.getByRole('button', { name: /^Return to room/ }).click();
    await expect(guest.locator('.room-reaction-trail > span')).toHaveCount(0);
    await guestContext.setOffline(true);
    await expect(guest.getByRole('button', { name: 'React heart', exact: true })).toBeDisabled({ timeout: 15000 });
  } finally {
    await guestContext.close().catch(() => {});
    await hostContext.close().catch(() => {});
  }
});

test('a touch guest can send a reaction from the expanded palette while a polling write is in flight', async ({ page: host, browser }, info) => {
  // Allow two browsers to join with the WebSocket upgrade deliberately disabled.
  test.setTimeout(60_000);
  const code = await hostRoom(host);
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const guest = await guestContext.newPage();
  let releaseWrite!: () => void;
  const pendingWrite = new Promise<void>(resolve => {
    releaseWrite = resolve;
  });
  try {
    // Product uses fetch polling. Hold the first reaction so the next tap must
    // survive a busy transport and still only appear once on each device.
    await guest.routeWebSocket('**/socket.io/**', socket => socket.close());
    let writes = 0;
    await guest.route('**/socket.io/**', async route => {
      if (route.request().postData()?.includes('room:reaction') && ++writes === 1) await pendingWrite;
      await route.continue();
    });
    await guest.goto(`/#/rooms/${code}`);
    await guest.getByLabel('Your name or nickname').fill('Noé');
    await guest.getByRole('button', { name: 'Join and listen' }).tap();
    await expect(host.getByRole('log')).toContainText('Noé joined.');
    await guest.getByRole('button', { name: 'React heart', exact: true }).tap();
    await expect.poll(() => writes).toBe(1);
    await guest.getByRole('button', { name: 'More reactions' }).tap();
    const palette = guest.getByRole('group', { name: 'All reactions', exact: true });
    const leaf = palette.getByRole('button', { name: 'React leaf' });
    // A touch can blur the previously focused button without a relatedTarget
    // before the new button receives its click (WebKit).
    await leaf.evaluate(button => button.addEventListener('pointerdown', () => (document.activeElement as HTMLElement | null)?.blur(), { once: true }));
    await leaf.tap();
    await expect(palette).toBeHidden();
    releaseWrite();
    for (const [view, name] of [
      [host, 'Noé'],
      [guest, 'You']
    ] as const) {
      await expect(view.locator('.room-reaction-activity')).toContainText(name + ' reacted leaf');
      await expect(view.locator('.room-reaction-trail > span')).toHaveText(['❤️', '🌿']);
    }
    expect(writes).toBe(2);
    await guest.screenshot({ path: info.outputPath('touch-reaction.png') });
  } finally {
    releaseWrite();
    await guestContext.close();
  }
});

test('live chat lets readers pause history and catch up after visiting another tab', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext({ viewport: { width: 320, height: 568 } });
  try {
    const host = await hostContext.newPage();
    const code = await hostRoom(host);
    const guest = await guestContext.newPage();
    await guest.goto(`/#/rooms/${code}`);
    await guest.getByLabel('Your name or nickname').fill('Mina');
    await guest.getByRole('button', { name: 'Join and listen' }).click();
    await expect(guest.getByRole('log')).toBeVisible();
    for (let index = 0; index < 7; index++) {
      await host
        .getByRole('textbox', { name: 'Message the room' })
        .fill(`Track ${index}: there is so much to hear in this arrangement. Listen to the percussion.`);
      await host.getByRole('button', { name: 'Send message' }).click();
      await expect(guest.getByRole('log')).toContainText(`Track ${index}:`);
      await host.waitForTimeout(1050); // Respect the real server's 5 messages / 5s limit.
    }
    const log = guest.getByRole('log');
    await log.evaluate(element => {
      element.scrollTop = 0;
      element.dispatchEvent(new Event('scroll'));
    });
    await host.getByRole('textbox', { name: 'Message the room' }).fill('A new thought while you read');
    await host.getByRole('button', { name: 'Send message' }).click();
    await expect(guest.getByRole('button', { name: /\d+ new messages?/ })).toBeVisible();
    expect(await log.evaluate(element => element.scrollTop)).toBeLessThan(2);
    await guest.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(guest.locator('#room-tab-chat')).toContainText('Chat');
    await expect(guest.locator('#room-tab-chat .room-request-count')).toBeVisible();
    await guest.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await guest.locator('#room-tab-chat').click();
    await guest.getByRole('button', { name: /\d+ new messages?/ }).click();
    await expect(guest.locator('#room-tab-chat .room-request-count')).toHaveCount(0);
    expect(await log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(2);

    // A full screen arrived while Chat was hidden. Return to its beginning.
    await guest.getByRole('tab', { name: /People/ }).click();
    await host.getByRole('textbox', { name: 'Message the room' }).fill('A voice in the distance. '.repeat(9));
    await host.getByRole('button', { name: 'Send message' }).click();
    await expect(guest.locator('#room-tab-chat .room-request-count')).toHaveText('1');
    await guest.locator('#room-tab-chat').click();
    await expect(guest.locator('.room-chat-unread-divider')).toBeInViewport();
    await guest.getByRole('button', { name: '1 new message' }).click();
    await expect(guest.locator('#room-tab-chat .room-request-count')).toHaveCount(0);
    expect(await log.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(2);
  } finally {
    await guestContext.close();
    await hostContext.close();
  }
});

test('chat preserves IME composition and rejected drafts without automatic resend', async ({ page }) => {
  await hostRoom(page);
  const input = page.getByRole('textbox', { name: 'Message the room' });
  await input.fill('Composing a thought');
  await input.dispatchEvent('keydown', { key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true });
  await expect(page.getByRole('log')).not.toContainText('Composing a thought');
  await expect(input).toHaveValue('Composing a thought');
  for (let index = 0; index < 5; index++) {
    await input.fill(`Accepted ${index}`);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(input).toHaveValue('');
  }
  await input.fill('Keep this draft');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.room-chat-connection')).toBeVisible();
  await expect(input).toHaveValue('Keep this draft');
  await page.waitForTimeout(5200);
  await expect(page.getByRole('log')).not.toContainText('Keep this draft');
  await expect(input).toHaveValue('Keep this draft');
});

test('reaction feedback remains readable without motion and picker fits a 320px screen', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await hostRoom(page);
  await page.getByRole('button', { name: 'React fire', exact: true }).click();
  await expect(page.locator('.room-reaction-activity')).toContainText('You');
  await expect(page.locator('.room-reaction-trail')).toBeHidden();
  await page.getByRole('button', { name: 'More reactions' }).click();
  const picker = page.getByRole('group', { name: 'All reactions', exact: true });
  const bounds = (await picker.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
  for (const button of await picker.getByRole('button').all()) {
    const rect = (await button.boundingBox())!;
    expect(rect.width).toBeGreaterThanOrEqual(44);
    expect(rect.height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ path: testInfo.outputPath('mobile-reaction-picker.png') });
});

test('short phone composer keeps incoming messages readable and sends paragraphs without dropping focus', async ({ browser }, info) => {
  const hostContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const host = await hostContext.newPage();
    const code = await hostRoom(host);
    const guest = await guestContext.newPage();
    await guest.goto(`/#/rooms/${code}`);
    await guest.getByLabel('Your name or nickname').fill('Nia');
    await guest.getByRole('button', { name: 'Join and listen' }).click();
    const draft = host.getByRole('textbox', { name: 'Message the room' });
    await draft.fill('A first thought');
    await draft.press('Enter');
    await draft.pressSequentially('A second thought');
    await expect(draft).toHaveValue('A first thought\nA second thought');
    await expect(host.getByRole('log')).not.toContainText('A first thought');
    await host.evaluate(() => {
      Reflect.set(window, '__chatAudio', document.querySelector('audio'));
      Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 310 });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    });
    await expect(host.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
    await guest.getByRole('textbox', { name: 'Message the room' }).fill('I can hear it too');
    await guest.getByRole('button', { name: 'Send message' }).click();
    await expect(host.getByRole('log')).toContainText('I can hear it too');
    expect((await host.getByRole('log').boundingBox())!.height).toBeGreaterThanOrEqual(80);
    const composer = (await draft.boundingBox())!;
    expect(composer.y + composer.height).toBeLessThanOrEqual(310);
    await expect(draft).toBeFocused();
    await host.getByRole('button', { name: 'Send message' }).click();
    await expect(draft).toHaveValue('');
    const form = (await host.locator('.room-chat-form').boundingBox())!;
    expect(form.y + form.height).toBeLessThanOrEqual(308);
    await expect(draft).toBeFocused();
    await expect(host.locator('.app-shell')).toHaveAttribute('data-composing', 'true');
    await expect(guest.locator('.room-chat-text').filter({ hasText: 'A first thought' })).toHaveText('A first thought\nA second thought');
    expect(await host.evaluate(() => Reflect.get(window, '__chatAudio') === document.querySelector('audio'))).toBe(true);
    await host.screenshot({ path: info.outputPath('conversation-with-keyboard.png') });
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('the room cover reflects the live roster and keeps controls within the stage', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const roomId = await hostRoom(page);
  const orbit = page.locator('.room-orbit');
  await expect(orbit.locator('.ava')).toHaveCount(1);
  const guests = ['Mina', 'Zed', 'Lou'].map(displayName => ({ displayName, socket: io('http://127.0.0.1:8789', { transports: ['websocket'] }) }));
  try {
    for (const { displayName, socket } of guests) {
      const result = await socket.timeout(5000).emitWithAck('room:join', { roomId, displayName });
      expect(result.ok).toBe(true);
    }
    await expect(orbit.locator('.ava')).toHaveCount(4);
    await expect(orbit.locator('[title="Mina"]')).toBeVisible();
    for (const [width, height] of [
      [1440, 1000],
      [1024, 768],
      [800, 640]
    ]) {
      await page.setViewportSize({ width, height });
      // useRoomViewport commits the new visual viewport on the next animation frame.
      await expect(page.locator('.app-shell')).toHaveCSS('--room-viewport-width', width + 'px');
      await expect(page.locator('.app-shell')).toHaveCSS('--room-viewport-height', height + 'px');
      await expect(page.locator('.cover')).toHaveCSS('border-radius', '50%');
      await expect(page.locator('.room-light')).toBeVisible();
      await expect(page.locator('.cover img')).toHaveCSS('opacity', '1');
      await expectConversationFits(page);
      await page.screenshot({ path: testInfo.outputPath('orbit-' + width + '.png') });
      const stage = page.locator('.player-stage');
      expect(await stage.evaluate(node => node.scrollHeight - node.clientHeight)).toBeLessThanOrEqual(1);
      expect(await stage.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
    guests[0].socket.disconnect();
    await expect(orbit.locator('[title="Mina"]')).toHaveCount(0);
    await expect(orbit.locator('.ava')).toHaveCount(3);
  } finally {
    for (const { socket } of guests) socket.disconnect();
  }
});
