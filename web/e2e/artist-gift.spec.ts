import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';
import { io } from 'socket.io-client';
import { encodeAbiParameters, encodeEventTopics, zeroHash } from 'viem';
import type { ContributionTestState } from '../src/e2e/contributionMock';
import { musicRoyaltiesAbi } from '../src/generated/contracts/musicRoyalties';
import type { ContributionReceipt } from '../src/features/donations/contributions';
import { renderedTextContrast } from './helpers/renderedContrast';
import { mockPaseo } from './helpers/listeningRequests';
import { changeLanguage } from './fixtures/change-language';
import { firstWork, hostAddress, nextWork, roomTipTest } from './fixtures/roomTips';

function contributionDialog(page: Page) {
  return page.locator('.artist-gift-dialog');
}
function amountField(page: Page, kind: 'gift' | 'tip' = 'gift') {
  return contributionDialog(page).getByLabel(`${kind === 'gift' ? 'Gift' : 'Tip'} amount (PAS)`, { exact: true });
}
async function openGift(page: Page, query = '') {
  await page.goto(`/${query}`);
  await page.locator('.catalogue-card .artist-text-button').first().click();
  await expect(page.getByRole('heading', { name: 'Dotify Test Artist', exact: true })).toBeVisible();
  // WebKit can report the incoming profile as visible while the outgoing
  // view transition still intercepts taps.
  await expect(page.locator('html')).not.toHaveAttribute('data-player-motion');
  const gift = page.getByRole('main').getByRole('button', { name: 'Send a gift', exact: true });
  await expect(gift).toBeVisible();
  await gift.click();
  await expect(page.getByRole('dialog', { name: 'Gift to Dotify Test Artist' })).toBeVisible();
  await expect(amountField(page, 'gift')).toBeVisible();
}
async function review(page: Page, amount = '0.25', kind: 'gift' | 'tip' = 'gift') {
  await amountField(page, kind).fill(amount);
  await contributionDialog(page)
    .getByRole('button', { name: /^Review (tip|gift)$/ })
    .click();
}
async function giftState(page: Page) {
  return page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__') as ContributionTestState);
}
for (const width of [320, 390, 430, 1440]) {
  test(`gift review and dated receipt at ${width}px preserve listening access`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await openGift(page);
    await review(page);
    const dialog = contributionDialog(page);
    await expect(dialog).toContainText(/Where your (tip|gift) goes/);
    await expect(dialog).toContainText('0.25 PAS');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`gift-review-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Confirm gift · 0.25 PAS', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
    await expect(dialog.locator('time')).toBeVisible();
    expect((await giftState(page)).sends).toBe(1);
    const access = await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_CLASSIC_UNLOCK__') as { paid: boolean; accessGranted: boolean });
    expect(access.paid).toBe(false);
    expect(access.accessGranted).toBe(false);
    await page.getByRole('button', { name: /^Close (tip|gift)$/ }).click();
    await expect(page.getByRole('button', { name: 'Gift sent. View receipt', exact: true })).toBeFocused();
    await expect(page.locator('.toast-card[data-tone="success"]')).toContainText('Gift sent');
  });
}

test('a narrow gift review keeps every decimal and the confirmation button at double text size', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await mockPaseo(page);
  await openGift(page);
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
  const dialog = contributionDialog(page);
  const fits = () => dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1);
  await expect.poll(fits).toBe(true);
  const amount = '0.250000000000000001';
  await review(page, amount);
  await expect(dialog.getByRole('button', { name: `Confirm gift · ${amount} PAS`, exact: true })).toBeEnabled();
  await expect(dialog.getByRole('listitem')).toContainText(`${amount} PAS`);
  await expect.poll(fits).toBe(true);
  expect((await giftState(page)).sends).toBe(0);
});

test('switching languages during a gift review preserves the recipient, amount and listening rights', async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockPaseo(page);
  await openGift(page);
  await review(page);
  const dialog = contributionDialog(page);
  const split = dialog.getByRole('listitem');
  const recipient = split.locator('code');
  await expect(recipient).toHaveText('0x0000000000000000000000000000000000000a71');
  await expect(split).toContainText('0.25 PAS');

  // A second tab can change the language while a payment is still under review.
  const settings = await page.context().newPage();
  await mockPaseo(settings);
  await settings.goto('/');
  await settings.getByRole('button', { name: 'You', exact: true }).click();
  await settings.getByRole('button', { name: 'Settings', exact: true }).click();
  await settings.getByRole('radio', { name: 'Français' }).check();
  await expect(dialog).toContainText('Répartition du don');
  await settings.close();
  await page.evaluate(() => document.fonts.ready);
  const checkSplit = async () => {
    await expect(recipient).toHaveText('0x0000000000000000000000000000000000000a71');
    await expect(split.locator('strong')).toHaveText('0,25 PAS');
    // The address gets its own line. Neither it nor the amount should wrap here.
    expect(
      await split.locator('strong, code').evaluateAll(nodes =>
        nodes.map(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getClientRects().length;
        })
      )
    ).toEqual([1, 1]);
  };
  await checkSplit();
  expect((await giftState(page)).sends).toBe(0);
  await page.screenshot({ path: info.outputPath('don-verification-fr.png'), animations: 'disabled' });
  await dialog.getByRole('button', { name: 'Confirmer le don · 0,25 PAS', exact: true }).click();
  await expect(dialog.getByRole('heading', { name: 'Don envoyé', exact: true })).toBeVisible();
  await expect(split).toContainText('Versé au bénéficiaire');
  await checkSplit();
  expect(await giftState(page)).toMatchObject({ sends: 1, confirmed: true, receipt: { amount: 250000000000000000n } });
  expect(await page.evaluate(() => window.__DOTIFY_E2E_CLASSIC_UNLOCK__)).toMatchObject({ paid: false, accessGranted: false });
  await page.screenshot({ path: info.outputPath('don-envoye-fr.png'), animations: 'disabled' });
});

for (const width of [320, 390, 430, 1440]) {
  test(`track tips stay separate from playback and paid access at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockPaseo(page);
    await page.goto('/');
    await page.getByTestId('track-card-open').first().click();
    const transport = page.getByRole('group', { name: 'Playback controls', exact: true });
    await expect(transport.getByRole('button', { name: 'Mute', exact: true })).toBeVisible();
    await expect(transport.getByRole('button', { name: 'Tip this track', exact: true })).toHaveCount(0);
    const tip = page.getByRole('button', { name: 'Tip this track', exact: true });
    await expect(tip).toBeVisible();
    await expect(tip).not.toHaveAttribute('title');
    await expect(tip).toHaveAttribute('aria-haspopup', 'dialog');
    await page.evaluate(() => document.fonts.ready);
    // Hover may scroll a small viewport. It must not reflow the action.
    const documentBox = () =>
      tip.evaluate(element => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x + window.scrollX, y: rect.y + window.scrollY, width: rect.width, height: rect.height };
      });
    const box = (await tip.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await page.screenshot({ path: info.outputPath(`track-actions-${width}.png`), animations: 'disabled' });
    const restingBox = await documentBox();
    const restingColor = await tip.evaluate(element => getComputedStyle(element).color);
    await tip.hover();
    await expect(tip).toHaveCSS('color', restingColor);
    expect(await documentBox()).toEqual(restingBox);
    if (width === 1440) {
      const contrast = (await renderedTextContrast(page)).filter(sample => sample.text === 'Tip this track');
      expect(contrast).toHaveLength(1);
      expect(contrast[0].ratio).toBeGreaterThanOrEqual(4.5);
      await page.screenshot({ path: info.outputPath('tip-hover-desktop.png'), animations: 'disabled' });
    }
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    await tip.focus();
    await expect(tip).toBeFocused();
    await expect(tip).toHaveCSS('outline-style', 'solid');
    await expect(tip).toHaveCSS('outline-width', '2px');
    await page.screenshot({ path: info.outputPath(`tip-focus-${width}.png`), animations: 'disabled' });
    await tip.click();
    await expect(contributionDialog(page)).toContainText('Listening access stays unchanged');
    await review(page, '0.5', 'tip');
    await contributionDialog(page).getByRole('button', { name: 'Confirm tip · 0.5 PAS', exact: true }).click();
    const dialog = contributionDialog(page);
    await expect(dialog.getByRole('heading', { name: 'Tip sent', exact: true })).toBeVisible();
    await expect(dialog).toContainText('0.5 PAS for “Deterministic Classic Unlock”. Finalized and recorded.');
    const access = await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_CLASSIC_UNLOCK__') as { paid: boolean; accessGranted: boolean });
    expect(access.paid).toBe(false);
    expect(access.accessGranted).toBe(false);
    await page.getByRole('button', { name: /^Close (tip|gift)$/ }).click();
    const sentTip = page.getByRole('button', { name: 'Tip sent. View receipt', exact: true });
    await expect(sentTip).toBeFocused();
    await expect(sentTip).toHaveAttribute('data-confirmed', 'true');
    const notice = page.locator('.toast-card[data-tone="success"]');
    await expect(notice).toContainText('Tip sent');
    await expect(notice).toContainText('0.5 PAS for “Deterministic Classic Unlock”');
    await page.screenshot({ path: info.outputPath(`tip-confirmed-${width}.png`), animations: 'disabled' });
    await page.getByRole('button', { name: 'Unlock listening', exact: true }).click();
    await expect(page.getByTestId('classic-unlock-button')).toHaveAccessibleName('Pay 0.5 PAS to unlock Deterministic Classic Unlock');
  });
}
test('a confirmed gift is visible in You with a dated exportable receipt', async ({ page }, info) => {
  await mockPaseo(page);
  await openGift(page);
  await review(page, '0.5');
  await page.getByRole('button', { name: 'Confirm gift · 0.5 PAS', exact: true }).click();
  await expect(contributionDialog(page).getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Close (tip|gift)$/ }).click();
  await page.getByRole('button', { name: 'You', exact: true }).click();
  const history = page.locator('.contribution-history');
  await expect(history).toContainText('Gift to artist');
  await expect(history).toContainText('0.5 PAS');
  await history.locator('.contribution-entry summary').click();
  await expect(history.getByRole('link', { name: 'View dated receipt' })).toBeVisible();
  const download = page.waitForEvent('download');
  await history.getByRole('button', { name: 'Export contribution receipts' }).click();
  expect((await download).suggestedFilename()).toBe('dotify-contributions.json');
  await page.screenshot({ path: info.outputPath('personal-contribution-history.png'), fullPage: true, animations: 'disabled' });
});

for (const width of [320, 390, 1440]) {
  test(`room tip belongs to the live track at ${width}px`, async ({ page, browser }, info) => {
    // Leave time for one real audio retry and both participants’ tip dialogs.
    test.setTimeout(45_000);
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?e2eRoom=protected-authorized&e2eSync=on');
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByRole('button', { name: 'Select E2E Protected Room Track', exact: true }).click();
    await page.getByLabel('Your name or nickname').fill('Tip room host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
    const room = (await page.getByTestId('room-code').innerText()).trim();
    const guestContext = await browser.newContext({ viewport: { width, height: 844 } });
    try {
      const guest = await guestContext.newPage();
      await guest.goto(`/?e2eRoom=public&e2eSync=on#/rooms/${room}`);
      await guest.getByLabel('Your name or nickname').fill('Tip room guest');
      await guest.getByRole('button', { name: 'Join and listen', exact: true }).click();
      // The first peer has ten seconds to connect. As in room-join, require
      // both a live connection and a track before touching either tip button.
      await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
      for (const [role, participant] of [
        ['host', page],
        ['guest', guest]
      ] as const) {
        const tip = participant.getByRole('button', { name: 'Tip this track', exact: true });
        await expect(tip).toBeVisible();
        expect(await participant.locator('.player-transport').getByRole('button', { name: 'Tip this track' }).count()).toBe(0);
        expect(await participant.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await participant.screenshot({ path: info.outputPath(`room-tip-${role}-${width}.png`), animations: 'disabled' });
        await tip.click();
        await expect(contributionDialog(participant)).toContainText('E2E Protected Room Track');
        await expect(contributionDialog(participant)).toContainText('Listening access stays unchanged');
        const sharing = contributionDialog(participant).getByRole('checkbox', { name: /Share this tip in Room chat/ });
        await expect(sharing).not.toBeChecked();
        await sharing.check();
        await expect(sharing).toBeChecked();
        await participant.getByRole('button', { name: /^Close (tip|gift)$/ }).click();
      }
      if (width === 390) {
        await page.getByRole('tab', { name: /People/ }).click();
        const programme = page.locator('.room-programme');
        await programme.locator('summary').click();
        const add = programme.getByRole('button', { name: /Add .*E2E Protected Room Track/ });
        await add.click();
        await add.click();
        await expect(programme).toContainText('2 selections');
        await programme.getByRole('button', { name: /Remove one selection/ }).click();
        await expect(programme).toContainText('1 selection');
        const nextDownload = page.waitForEvent('download');
        await programme.getByRole('button', { name: 'Save programme' }).click();
        expect((await nextDownload).suggestedFilename()).toBe('dotify-room-programme.json');
        await expect(guest.locator('.room-programme')).toHaveCount(0);
      }
      expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
    } finally {
      await guestContext.close();
    }
  });
}

test('a browsing host never guesses a tip recipient from a recording hash', async ({ page, browser }) => {
  let hostSocket: WebSocketRoute | undefined;
  let hostWire: WebSocketRoute | undefined;
  const hostUpdates: string[] = [];
  await page.routeWebSocket('**/socket.io/**', socket => {
    hostSocket = socket;
    const wire = socket.connectToServer();
    hostWire = wire;
    socket.onMessage(message => {
      if (typeof message === 'string' && message.startsWith('42["room:track",')) hostUpdates.push(message);
      wire.send(message);
    });
  });
  await page.goto('/?e2eRoom=protected-authorized&e2eSync=on');
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Protected Room Track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Recovery host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  const roomCode = page.getByTestId('room-code');
  await expect(roomCode).toHaveText(/[A-Z0-9]{4,}/);
  const room = (await roomCode.innerText()).trim();
  const guestContext = await browser.newContext();
  try {
    const guest = await guestContext.newPage();
    await guest.goto(`/?e2eRoom=public&e2eSync=on#/rooms/${room}`);
    await guest.getByLabel('Your name or nickname').fill('Recovery guest');
    await guest.getByRole('button', { name: 'Join and listen', exact: true }).click();
    await expect(guest.getByRole('button', { name: 'Tip this track', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    await expect(page.locator('.catalogue-card').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tip this track', exact: true })).toHaveCount(0);
    await expect.poll(() => Boolean(hostSocket)).toBe(true);

    // An old snapshot reaches the minimized host and its Room. The guest has
    // one visible publication, but this recording can belong to another artist.
    const snapshot = {
      title: 'Unconfirmed live room work',
      artist: 'Dotify Room Host',
      hash: '0xb0b0000000000000000000000000000000000000000000000000000000000001',
      duration: 60,
      updatedAt: Date.now(),
      bulletinRef: ''
    };
    const legacy = '42' + JSON.stringify(['room:track', snapshot]);
    hostUpdates.length = 0;
    hostSocket!.send(legacy);
    hostWire!.send(legacy);
    await expect(guest.getByRole('heading', { name: snapshot.title, exact: true })).toBeVisible();
    await expect(guest.getByRole('button', { name: 'Tip this track unavailable', exact: true })).toBeDisabled();
    await expect(guest.locator('button.player-artist-link')).toHaveCount(0);
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    expect(hostUpdates).toEqual([]);

    // A precise release identity from the host, never an index guess, restores tips.
    hostWire!.send('42' + JSON.stringify(['room:track', { ...snapshot, runtimeAddress: '0x000000000000000000000000000000000000b0b0' }]));
    const tip = guest.getByRole('button', { name: 'Tip this track', exact: true });
    await expect(guest.getByRole('heading', { name: 'E2E Protected Room Track', exact: true })).toBeVisible();
    await expect(tip).toBeEnabled();
    await tip.click();
    await expect(contributionDialog(guest)).toContainText('E2E Protected Room Track');
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
  } finally {
    await guestContext.close();
  }
});

test('a legacy room keeps the tip location visible while attribution is unavailable', async ({ page }, info) => {
  const host = io('http://127.0.0.1:8789', { transports: ['websocket'], forceNew: true });
  try {
    await new Promise<void>((resolve, reject) => {
      host.once('connect', resolve);
      host.once('connect_error', reject);
    });
    const created = await new Promise<{ ok: boolean; roomId?: string; error?: string }>(resolve => {
      host.emit(
        'room:create',
        {
          displayName: 'Legacy host',
          playbackMode: 'full',
          track: {
            title: 'Legacy room track',
            artist: 'Dotify Test Artist',
            duration: 60,
            updatedAt: Date.now(),
            bulletinRef: '',
            hash: `0x${'a1'.repeat(32)}`,
            accessMode: 'free',
            priceDot: '0',
            personhoodLevel: 'DIM1'
          }
        },
        resolve
      );
    });
    expect(created.ok).toBe(true);
    expect(created.roomId).toBeTruthy();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/?e2eRoom=public&e2eSync=on#/rooms/${created.roomId}`);
    await page.getByLabel('Your name or nickname').fill('Legacy room guest');
    await page.getByRole('button', { name: 'Join and listen', exact: true }).click();

    const unavailable = page.getByRole('button', { name: 'Tip this track unavailable', exact: true });
    await expect(unavailable).toBeVisible();
    await expect(unavailable).toBeDisabled();
    await expect(page.locator('#tip-status')).toContainText('Tips unavailable. We couldn’t confirm the recipient.');
    expect(
      await page
        .locator('.player-transport')
        .getByRole('button', { name: /Tip this track/ })
        .count()
    ).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('legacy-room-tip-unavailable-390.png'), animations: 'disabled' });
  } finally {
    host.disconnect();
  }
});

test('a pending contribution can close and reopen without another transfer', async ({ page }) => {
  await openGift(page, '?e2eGift=pending');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  await expect(contributionDialog(page).getByRole('status')).toContainText('Confirming your contribution');
  await page.getByRole('button', { name: /^Close (tip|gift)$/ }).click();
  await page.getByRole('button', { name: 'Send a gift', exact: true }).click();
  await expect(contributionDialog(page).getByRole('status')).toContainText('Confirming your contribution');
  expect((await giftState(page)).sends).toBe(1);
  await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__').complete());
  await expect(contributionDialog(page).getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
});
test('a reload resumes the saved contribution without a new signature', async ({ page }) => {
  await openGift(page, '?e2eGift=pending');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  await expect(contributionDialog(page).getByRole('status')).toContainText('Confirming your contribution');
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find(item => item.startsWith('dotify.contribution.v1:'));
          const raw = key ? localStorage.getItem(key) : null;
          return raw ? (JSON.parse(raw) as { hash?: string }).hash : undefined;
        }),
      { timeout: 15000 }
    )
    .toMatch(/^0x[\da-f]{64}$/i);
  const saved = await page.evaluate(() => {
    const key = Object.keys(localStorage).find(item => item.startsWith('dotify.contribution.v1:'));
    return key ? { key, value: localStorage.getItem(key) } : null;
  });
  expect(saved?.value).toBeTruthy();
  await page.reload();
  await page.locator('.catalogue-card .artist-text-button').first().click();
  await page.getByRole('main').getByRole('button', { name: 'Send a gift', exact: true }).click();
  await expect(contributionDialog(page).getByRole('status')).toContainText('Confirming your contribution');
  await expect(amountField(page)).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), saved!.key)).toBe(saved!.value);
  expect(await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__')?.sends ?? 0)).toBe(0);
});
test('an interrupted contribution is recovered without a second payment', async ({ page }) => {
  await openGift(page, '?e2eGift=delayed');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  await expect(contributionDialog(page).getByRole('status')).toContainText('Confirming your contribution');
  await page.evaluate(() => {
    Reflect.get(window, '__DOTIFY_E2E_DONATION__').confirmed = true;
  });
  await expect(contributionDialog(page).getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible({ timeout: 15000 });
  expect((await giftState(page)).sends).toBe(1);
});
test('zero amounts and rejected signatures never show a successful receipt', async ({ page }) => {
  await openGift(page, '?e2eGift=reject');
  await review(page, '0');
  await expect(page.getByRole('alert')).toContainText('greater than zero');
  await review(page, '1');
  await page.getByRole('button', { name: 'Confirm gift · 1 PAS', exact: true }).click();
  await expect(contributionDialog(page)).toContainText('No contribution was sent');
  await expect(contributionDialog(page)).not.toContainText('Gift sent');
});

test('a mobile confirmation timeout keeps checking without exposing raw wallet errors', async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await openGift(page, '?e2eGift=timeout');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  const dialog = contributionDialog(page);
  await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
  await expect(dialog.getByRole('status')).toContainText('Do not send another payment');
  const state = await giftState(page);
  expect(state.sends).toBe(1);
  expect(state.finalizedReads).toBe(1);
  await expect(dialog.getByRole('button', { name: /Confirm gift|Confirming/ })).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'View transaction' })).toBeVisible();
  await expect(dialog.getByText(/viem@2.55.19/)).not.toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const pending = dialog.locator('.contribution-pending');
  expect((await pending.boundingBox())!.width).toBeLessThanOrEqual((await dialog.boundingBox())!.width);
  await page.screenshot({ path: info.outputPath('tip-pending-mobile-320.png'), animations: 'disabled' });
});

test('a mobile host timeout preserves its diagnostic across reload without another approval', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGift(page, '?e2eGift=host-timeout');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  const dialog = contributionDialog(page);
  await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
  await dialog.getByText('Technical details', { exact: true }).click();
  await expect(dialog.getByText(/Transaction timed out after 300s/)).toBeVisible();
  await expect(dialog).toContainText('Contribution reference:');
  await expect(dialog.getByRole('link', { name: 'View transaction' })).toHaveCount(0);
  await page.reload();
  await page.locator('.catalogue-card .artist-text-button').first().click();
  await page.getByRole('main').getByRole('button', { name: 'Send a gift', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
  await dialog.getByText('Technical details', { exact: true }).click();
  await expect(dialog.getByText(/Transaction timed out after 300s/)).toBeVisible();
  expect((await giftState(page)).sends).toBe(0);
  expect(await page.evaluate(() => Reflect.get(window, '__DOTIFY_E2E_DONATION__')?.confirmed)).toBe(false);
});

test('an older Product payment recovers from its native receipt block without resubmitting', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openGift(page, '?e2eGift=native-recovery');
  await review(page, '0.1');
  await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
  const dialog = contributionDialog(page);
  await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
  await expect(dialog.getByRole('link', { name: 'View transaction' })).toHaveAttribute('href', /assethub-paseo\.subscan\.io\/extrinsic\//);
  await dialog.getByText('Technical details', { exact: true }).click();
  await dialog.getByLabel('Receipt block number').fill('123');
  await dialog.getByRole('button', { name: 'Check receipt block' }).click();
  await expect(dialog.getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
  expect((await giftState(page)).sends).toBe(1);
});

for (const available of [true, false]) {
  test(`mobile native receipt API ${available ? 'confirms the saved payment' : 'shows its latest archive error'} without resubmitting`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let reads = 0;
    await page.route('https://receipt.dotify.test/api/contributions/native-receipt', async route => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      reads++;
      const input = route.request().postDataJSON() as { hash: string; block: { number: number } };
      expect(input.block.number).toBe(123);
      if (!available) return route.fulfill({ status: 503, headers, json: { error: 'Native archive unavailable', requestId: 'native-check-123' } });
      const receipt = await page.evaluate(() => {
        const r = Reflect.get(window, '__DOTIFY_E2E_DONATION__').receipt;
        return { ...r, amount: r.amount.toString(), shares: r.shares.map((s: { amount: bigint }) => ({ ...s, amount: s.amount.toString() })) };
      });
      const row = receipt as ContributionReceipt;
      const logs = [
        {
          address: row.runtime,
          transactionHash: input.hash,
          logIndex: 0,
          topics: encodeEventTopics({
            abi: musicRoyaltiesAbi,
            eventName: 'ContributionReceived',
            args: { id: row.id, contentHash: row.contentHash, sender: row.sender }
          }),
          data: encodeAbiParameters(
            [{ type: 'uint256' }, { type: 'address' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint64' }],
            [BigInt(row.amount), row.host, row.room, row.campaign, zeroHash, BigInt(Math.floor(row.timestamp / 1000))]
          )
        },
        ...row.shares.map((s, i) => ({
          address: row.runtime,
          transactionHash: input.hash,
          logIndex: i + 1,
          topics: encodeEventTopics({ abi: musicRoyaltiesAbi, eventName: 'ContributionShare', args: { id: row.id, recipient: s.recipient } }),
          data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint8' }, { type: 'bool' }], [BigInt(s.amount), s.role, s.paid])
        }))
      ];
      await route.fulfill({
        status: 200,
        headers,
        json: {
          ...input,
          block: { number: 123, hash: zeroHash },
          genesisHash: '0xd6eec26135305a8ad257a20d003357284c8aa03d0bdb2b357ab0a22371e11ef2',
          status: 'success',
          logs
        }
      });
    });
    await openGift(page, '?e2eGift=native-api-recovery');
    await review(page, '0.1');
    await page.getByRole('button', { name: 'Confirm gift · 0.1 PAS', exact: true }).click();
    const dialog = contributionDialog(page);
    await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
    await dialog.getByText('Technical details', { exact: true }).click();
    await dialog.getByLabel('Receipt block number').fill('123');
    await dialog.getByRole('button', { name: 'Check receipt block' }).click();
    if (available) await expect(dialog.getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
    else {
      await expect(dialog).toContainText('Latest check:');
      await expect(dialog).toContainText('Native archive unavailable Reference: native-check-123');
      await expect(dialog).toContainText('This Product transaction needs its receipt block.');
      await expect(dialog.getByRole('heading', { name: 'Gift sent', exact: true })).toHaveCount(0);
    }
    expect(reads).toBeGreaterThanOrEqual(1);
    expect((await giftState(page)).sends).toBe(1);
  });
}

test('wallet connection resumes the chosen contribution at review without sending automatically', async ({ page }) => {
  await openGift(page, '?e2eGift=connect');
  await review(page, '0.42');
  await expect(contributionDialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  const confirm = page.getByRole('button', { name: 'Confirm gift · 0.42 PAS', exact: true });
  await expect(confirm).toBeVisible();
  expect((await giftState(page)).sends).toBe(0);
  await confirm.click();
  await expect(contributionDialog(page).getByRole('heading', { name: 'Gift sent', exact: true })).toBeVisible();
  expect((await giftState(page)).sends).toBe(1);
});

test('a disconnected listener resumes a track tip with the same amount after connecting', async ({ page }) => {
  await mockPaseo(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?e2eGift=connect');
  await expect(page.getByTestId('track-card').first()).toContainText('0.5 PAS');
  const track = page.getByTestId('track-card-open').first();
  await track.evaluate(element => {
    element.scrollIntoView({ block: 'center', behavior: 'instant' });
    // Catch the first committed frame, before Playwright waits for the
    // button to stop moving. One click must work even from a deep scroll.
    const observer = new MutationObserver(() => {
      if (!document.querySelector('.player-view-grid')) return;
      observer.disconnect();
      // The header inset depends on the viewport. Compare positions instead
      // of assuming the player sits at the document origin.
      const positions = [scrollY];
      Reflect.set(window, '__playerScroll', positions);
      for (const type of ['pointerdown', 'pointerup']) {
        document.addEventListener(type, () => positions.push(scrollY), { once: true, capture: true });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(30);
  await track.click();
  await page.getByRole('button', { name: 'Tip this track', exact: true }).click();
  const positions = await page.evaluate(() => Reflect.get(window, '__playerScroll') as number[]);
  expect(positions).toHaveLength(3);
  expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(1);
  await review(page, '0.37', 'tip');
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  await expect(page.getByRole('button', { name: 'Confirm tip · 0.37 PAS', exact: true })).toBeVisible();
  expect((await giftState(page)).sends).toBe(0);
});

const directCheck = { runtime: firstWork.runtimeAddress, contentHash: firstWork.hash, trackOnly: true };
const artistAddress = '0x0000000000000000000000000000000000000a71';
async function reviewGuestTip(page: Page, { share = false, split = false } = {}) {
  const dialog = contributionDialog(page);
  const sharing = dialog.getByRole('checkbox', { name: /Share this tip in Room chat/ });
  await page.getByRole('button', { name: 'Tip this track', exact: true }).click();
  await expect(sharing).not.toBeChecked();
  await review(page, '0.25', 'tip');
  await page.getByRole('button', { name: /Use browser wallet/ }).click();
  await expect(dialog).toContainText('Room chat announcement off');
  if (share) {
    await dialog.getByRole('button', { name: 'Edit tip and sharing' }).click();
    await sharing.check();
    await dialog.getByRole('button', { name: 'Review tip' }).click();
    await expect(dialog).toContainText('Chat post requested for this Room visit');
  }
  const rows = dialog.getByRole('listitem');
  await expect(rows.locator('code')).toHaveText(split ? [hostAddress, artistAddress] : [artistAddress]);
  await expect(rows.locator('strong')).toHaveText(split ? ['0.025 PAS', '0.225 PAS'] : ['0.25 PAS']);
  expect((await giftState(page)).sends).toBe(0);
  return dialog;
}

function savedTips(page: Page) {
  return page.evaluate(() =>
    Object.keys(localStorage)
      .filter(key => key.startsWith('dotify.contribution.v1:'))
      .map(key => ({
        key,
        saved: JSON.parse(localStorage.getItem(key)!)
      }))
  );
}

roomTipTest.describe('Room tip on a phone', () => {
  roomTipTest.use({ viewport: { width: 390, height: 844 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } });

  roomTipTest('a new host share cancels the French review before wallet handoff', async ({ page, tipRoom }, info) => {
    const dialog = await reviewGuestTip(page, { share: true });
    await changeLanguage(page, 'fr');
    await expect(dialog).toContainText('Annonce dans le chat demandée pour cette visite');
    const confirm = dialog.getByRole('button', { name: 'Confirmer le pourboire · 0,25 PAS' });
    await expect(confirm).toBeEnabled();
    await tipRoom.bindHost();
    await confirm.tap();
    const alert = dialog.getByRole('alert');
    await expect(alert).toContainText('La répartition a changé. Aucun paiement envoyé. Vérifie les bénéficiaires et les montants avant de confirmer.');
    await expect(alert).toBeInViewport({ ratio: 1 });
    await expect(confirm).toHaveCount(0);
    await expect(dialog.getByRole('checkbox', { name: /Annoncer ce pourboire/ })).not.toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Vérifier le pourboire' })).toBeEnabled();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(tipRoom.quotes).toEqual([directCheck, expect.objectContaining({ shareInChat: true }), directCheck]);
    expect(await giftState(page)).toMatchObject({ sends: 0, confirmed: false });
    expect(await savedTips(page)).toEqual([]);
    expect(tipRoom.notifications).toEqual([]);
    expect(tipRoom.chat).toEqual([]);
    await page.screenshot({ path: info.outputPath('room-tip-review-again-fr.png'), animations: 'disabled' });
  });
});

roomTipTest.describe('Room tip with a synthetic 10% host share', () => {
  roomTipTest.use({ splitPolicy: true });

  roomTipTest('a Room tip hands only the reviewed proof and split to the test wallet', async ({ page, tipRoom }, info) => {
    await tipRoom.bindHost();
    const dialog = await reviewGuestTip(page, { split: true });
    const rows = dialog.getByRole('listitem');
    await expect(rows.locator('span')).toHaveText(['Room host', 'Artist / chosen beneficiary']);
    const { quotedDigest } = await giftState(page);
    expect(quotedDigest).toMatch(/^0x[\da-f]{64}$/i);
    expect(quotedDigest).not.toBe(zeroHash);
    const [review] = tipRoom.quotes;
    if ('trackOnly' in review) throw new Error('A host share needs an attributed quote.');
    expect(review).toEqual({
      runtime: firstWork.runtimeAddress,
      contentHash: firstWork.hash,
      sender: '0x0000000000000000000000000000000000001001',
      amount: '250000000000000000',
      shareInChat: false,
      intentId: expect.stringMatching(/^0x[\da-f]{64}$/i)
    });
    expect(tipRoom.proofs).toEqual([expect.stringMatching(/^0x[\da-f]{130}$/i)]);
    const [proof] = tipRoom.proofs;
    await page.screenshot({ path: info.outputPath('room-tip-split-review.png'), animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Confirm tip · 0.25 PAS' }).click();
    await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
    expect(tipRoom.quotes).toEqual([review, review]);
    expect(tipRoom.proofs).toHaveLength(2);
    expect(tipRoom.proofs[1]).not.toBe(proof);
    const pending = await giftState(page);
    expect(pending).toMatchObject({ sends: 1, confirmed: false });
    const room = pending.receipt!.room;
    expect(room).toMatch(/^0x[\da-f]{64}$/i);
    expect(room).not.toBe(zeroHash);
    expect(pending.submission).toEqual({
      runtime: firstWork.runtimeAddress,
      method: 'musicGiftContribute',
      value: 250000000000000000n,
      args: [{ contentHash: firstWork.hash, host: hostAddress, room, intentId: review.intentId, expiresAt: expect.any(BigInt) }, quotedDigest, proof]
    });
    await tipRoom.finalize();
    await expect(dialog.getByRole('heading', { name: 'Tip sent', exact: true })).toBeVisible();
    await expect(rows.locator('code')).toHaveText([hostAddress, artistAddress]);
    await expect(rows.locator('strong')).toHaveText(['0.025 PAS', '0.225 PAS']);
    const result = await giftState(page);
    expect(result).toMatchObject({ sends: 1, confirmed: true, receipt: { sender: review.sender, host: hostAddress, room, amount: 250000000000000000n } });
    expect(result.receipt!.shares).toEqual([
      { recipient: hostAddress, amount: 25000000000000000n, role: 2, paid: true, claimed: false },
      { recipient: artistAddress, amount: 225000000000000000n, role: 0, paid: true, claimed: false }
    ]);
    expect(tipRoom.notifications).toEqual([]);
    expect(tipRoom.chat).toEqual([]);
    expect(await savedTips(page)).toEqual([]);
  });
});

roomTipTest('a Room tip review loses its chat permission and confirmation when the listener reconnects', async ({ page, tipRoom }) => {
  const dialog = await reviewGuestTip(page, { share: true });
  const confirm = dialog.getByRole('button', { name: 'Confirm tip · 0.25 PAS' });
  await expect(confirm).toBeEnabled();
  await tipRoom.reconnectGuest();
  await expect(dialog.getByRole('alert')).toContainText('Review the tip again. No payment was sent.');
  await expect(confirm).toHaveCount(0);
  await expect(dialog.getByRole('checkbox', { name: /Share this tip/ })).not.toBeChecked();
  await expect(amountField(page, 'tip')).toHaveValue('0.25');
  expect(tipRoom.quotes).toEqual([directCheck, expect.objectContaining({ shareInChat: true })]);
  expect(await giftState(page)).toMatchObject({ sends: 0, confirmed: false });
  expect(await savedTips(page)).toEqual([]);
  expect(tipRoom.notifications).toEqual([]);
  expect(tipRoom.chat).toEqual([]);
});

for (const share of [false, true]) {
  roomTipTest(
    `a pending Room tip follows its original track through a song change, ${share ? 'dropping its chat request' : 'with chat off'}`,
    async ({ page, tipRoom }) => {
      const dialog = await reviewGuestTip(page, { share });
      await dialog.getByRole('button', { name: 'Confirm tip · 0.25 PAS' }).press('Enter');
      await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
      await expect(dialog.getByRole('status')).toContainText('If the track changes, reopen the tip on the original track to check this payment.');
      if (share)
        await expect(dialog.getByRole('status')).toContainText(
          'Closing this window keeps your chat request. Changing tracks, leaving or reconnecting cancels it.'
        );
      else await expect(dialog.getByRole('status')).not.toContainText('chat request');
      const checks = share ? [directCheck, expect.objectContaining({ shareInChat: true }), directCheck] : [directCheck, directCheck];
      expect(tipRoom.quotes).toEqual(checks);
      const original = await giftState(page);
      expect(original).toMatchObject({ sends: 1, confirmed: false, receipt: { contentHash: firstWork.hash, runtime: firstWork.runtimeAddress } });
      const journal = await savedTips(page);
      expect(journal).toEqual([
        {
          key: expect.stringContaining(`:${firstWork.runtimeAddress}:${firstWork.hash}`),
          saved: { id: original.receipt!.id, amount: '250000000000000000', hash: original.receipt!.transactionHash }
        }
      ]);

      tipRoom.changeTrack(nextWork);
      await expect(page.getByRole('heading', { name: nextWork.title, exact: true })).toBeVisible();
      await expect(dialog).toHaveCount(0);
      const tip = page.getByRole('button', { name: 'Tip this track', exact: true });
      await tip.click();
      await expect(dialog.getByRole('heading', { name: nextWork.title, exact: true })).toBeVisible();
      await tipRoom.finalize();
      await expect(amountField(page, 'tip')).toHaveValue('');
      await expect(dialog.getByRole('checkbox')).not.toBeChecked();
      await expect(page.getByText('Tip sent', { exact: true })).toHaveCount(0);
      expect(await savedTips(page)).toEqual(journal);
      await dialog.getByRole('button', { name: 'Close tip' }).click();

      tipRoom.changeTrack(firstWork);
      await expect(page.getByRole('heading', { name: firstWork.title, exact: true })).toBeVisible();
      await tip.click();
      await expect(dialog.getByRole('status')).toContainText(`0.25 PAS for “${firstWork.title}”. Finalized and recorded.`);
      await expect(dialog.locator('time')).toBeVisible();
      await expect(amountField(page, 'tip')).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: /Confirm tip/ })).toHaveCount(0);
      expect(await savedTips(page)).toEqual([]);
      expect(await giftState(page)).toMatchObject({ sends: 1, confirmed: true, receipt: original.receipt });
      expect(tipRoom.quotes).toEqual(checks);
      expect(tipRoom.notifications).toEqual([]);
      expect(tipRoom.chat).toEqual([]);
    }
  );
}

roomTipTest('a Room tip posts once after confirmation when the listener opts in and closes the sheet', async ({ page, tipRoom }, info) => {
  const dialog = await reviewGuestTip(page, { share: true });
  await dialog.getByRole('button', { name: 'Confirm tip · 0.25 PAS' }).click();
  await expect(dialog.getByRole('status')).toContainText('Confirming your contribution');
  await dialog.getByRole('button', { name: 'Close tip' }).click();
  expect(tipRoom.quotes).toEqual([directCheck, expect.objectContaining({ shareInChat: true, amount: '250000000000000000' }), directCheck]);
  expect(tipRoom.notifications).toEqual([]);
  expect(tipRoom.chat).toEqual([]);
  await tipRoom.finalize();
  const message = `Someone supported “${firstWork.title}”.`;
  const post = page.getByRole('log').locator('[data-contribution]');
  await expect(post).toHaveText([message]);
  await expect(post).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('room-tip-confirmed-en.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Tip sent. View receipt' }).click();
  await expect(dialog.getByRole('heading', { name: 'Tip sent', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close tip' }).click();
  const state = await giftState(page);
  expect(state).toMatchObject({ sends: 1, confirmed: true });
  expect(tipRoom.notifications).toEqual([
    { runtime: firstWork.runtimeAddress, hash: state.receipt!.transactionHash, announcementKey: expect.stringMatching(/^0x[\da-f]{64}$/i) }
  ]);
  expect(tipRoom.chat).toEqual([{ id: expect.any(String), senderId: 'dotify-confirmed-tip', senderName: 'Dotify', text: message, ts: expect.any(Number) }]);
});
