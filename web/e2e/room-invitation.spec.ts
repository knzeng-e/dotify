import { expect, test as base, type Page } from '@playwright/test';
import { io } from 'socket.io-client';
import { monitorListeningRequests } from './helpers/listeningRequests';

const signalUrl = 'http://127.0.0.1:8789';
const nickname = 'Invitation guest';

// Count outgoing events across fetch polling and the WebSocket upgrade. An
// unsuccessful join can disclose the nickname even if the host sees no arrival.
function observeEntry(page: Page) {
  const entry = { listed: false, joins: 0, nameSent: false, roster: [] as number[], access: monitorListeningRequests(page) };
  const sent = (body: string) => {
    if (body.includes('"rooms:list"')) entry.listed = true;
    entry.joins += body.match(/"room:join"/g)?.length ?? 0;
    if (body.includes(nickname)) entry.nameSent = true;
  };
  page.on('websocket', socket => socket.on('framesent', frame => sent(String(frame.payload))));
  page.on('request', request => {
    if (request.url().startsWith(`${signalUrl}/socket.io/`)) sent(request.postData() ?? '');
  });
  return entry;
}

type PrivateRoom = ReturnType<typeof observeEntry> & { roomId: string };
const test = base.extend<{ privateRoom: PrivateRoom }>({
  privateRoom: async ({ page }, runTest) => {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:)/, route => route.abort());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const host = io(signalUrl, { transports: ['websocket'] });
    try {
      const { roomId } = await host.timeout(5000).emitWithAck('room:create', { displayName: 'Invitation host', track: { title: 'Private session' } });
      expect(roomId).toMatch(/^[A-Z2-9]{6}$/);
      const entry = Object.assign(observeEntry(page), { roomId });
      host.on('room:listeners', ({ listenerCount }) => entry.roster.push(listenerCount));
      await runTest(entry);
    } finally {
      host.disconnect();
    }
  }
});

async function expectNoEntry(room: PrivateRoom) {
  await expect.poll(() => room.listed).toBe(true);
  expect(room).toMatchObject({ joins: 0, nameSent: false, roster: [], access: [] });
}

async function expectSingleEntry(page: Page, room: PrivateRoom) {
  await expect(page.getByTestId('room-code')).toHaveText(room.roomId);
  await expect.poll(() => room.roster).toEqual([1]);
  expect(room).toMatchObject({ joins: 1, nameSent: true, access: [] });
}

for (const remembered of [false, true]) {
  test(`an ambiguous invitation waits for correction with a ${remembered ? 'remembered' : 'fresh'} nickname`, async ({ page, privateRoom }) => {
    await page.setViewportSize({ width: remembered ? 320 : 1440, height: 844 });
    if (remembered) {
      await page.addInitScript(name => {
        localStorage.setItem('dotify:display-name:guest', name);
        localStorage.setItem('dotify.language', 'fr');
      }, nickname);
    }
    const other = privateRoom.roomId === 'ABC234' ? 'XYZ789' : 'ABC234';
    await page.goto(`/?e2eRoom=listener#/?room=${privateRoom.roomId}&room=${other}`);
    const dialog = page.getByRole('dialog');
    const code = dialog.locator('#join-room-code');
    const name = dialog.locator('#join-room-name');
    await expect(dialog.getByRole('alert')).toHaveText(
      remembered ? 'Ce lien indique plusieurs salles. Demande une nouvelle invitation.' : 'This link points to more than one room. Ask for a new invitation.'
    );
    await expect(code).toHaveValue('');
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveValue(remembered ? nickname : '');
    await expect(dialog.locator('button[type=submit]')).toBeDisabled();
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await expectNoEntry(privateRoom);

    if (!remembered) await name.fill(nickname);
    await code.fill(`#/rooms/${privateRoom.roomId}!`);
    await code.press('Enter');
    await expect(code).toHaveAttribute('aria-invalid', 'true');
    await expectNoEntry(privateRoom);
    await code.fill(`#/rooms/${privateRoom.roomId}`);
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await code.press('Enter');
    await expectSingleEntry(page, privateRoom);
    expect(new URL(page.url()).hash).toBe('');
  });
}

test('a room hash cannot turn a Studio visit into a join or prefill the listener form', async ({ page, privateRoom }) => {
  await page.addInitScript(name => localStorage.setItem('dotify:display-name:guest', name), nickname);
  await page.goto(`/artists?e2eRoom=listener#/rooms/${privateRoom.roomId}`);
  const listenerApp = page.getByRole('link', { name: 'Listener app', exact: true });
  await expect(listenerApp).toBeVisible();
  expect(privateRoom).toMatchObject({ joins: 0, nameSent: false, roster: [] });
  await listenerApp.click();
  await expectNoEntry(privateRoom);
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await page.getByRole('region', { name: 'Join or host a room' }).getByRole('button', { name: 'Join by link' }).click();
  await expect(page.getByLabel('Room code or link')).toHaveValue('');
  await expectNoEntry(privateRoom);
});

test('dismissing a query invitation keeps the solo player available', async ({ page, privateRoom }) => {
  await page.addInitScript(name => localStorage.setItem('dotify:display-name:guest', name), nickname);
  await page.goto(`/?e2eRoom=public&e2eAutoplay=on&room=${privateRoom.roomId}`);
  await expect(page.getByRole('button', { name: 'Join and listen' })).toBeEnabled();
  await expectNoEntry(privateRoom);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  expect(new URL(page.url()).searchParams.has('room')).toBe(false);
  await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
  await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
  await expectNoEntry(privateRoom);
});

for (const product of [false, true]) {
  test(`${product ? 'Product fixture' : 'Web'} dismisses a bad link and preserves remembered-name entry on a valid link`, async ({ page, privateRoom }) => {
    await page.addInitScript(
      ({ product, nickname }) => {
        localStorage.setItem('dotify:display-name:guest', nickname);
        if (product) Object.assign(window, { __HOST_WEBVIEW_MARK__: true });
      },
      { product, nickname }
    );
    // Three cold loads. The Product fixture dynamically imports the client
    // after navigation. Wait for the shell separately from each UI assertion.
    test.setTimeout(60_000);
    const mounted = () => expect(page.locator('.skip-link')).toBeAttached({ timeout: 15_000 });
    const base = (product ? '/e2e/fixtures/product-host.html' : '/') + '?e2eRoom=listener';
    const bad = product ? `&room=${privateRoom.roomId}#/rooms/${privateRoom.roomId}` : `#/rooms/${privateRoom.roomId}!`;
    await page.goto(base + bad);
    await mounted();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    await expectNoEntry(privateRoom);
    if (product) {
      expect(await page.evaluate(() => window.identityFixture.roomRequests)).toEqual([]);
      expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('?e2eRoom=listener');
    expect(new URL(page.url()).hash).toBe('');
    await page.reload();
    await mounted();
    await expect(page.getByRole('button', { name: 'Rooms', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectNoEntry(privateRoom);

    const valid = product ? '#/rooms/' : '#/?room=';
    await page.goto(`${base}&app=dotify-test01.dot${valid}${privateRoom.roomId}`);
    await mounted();
    if (product) {
      const join = page.getByRole('button', { name: 'Join and listen' });
      await expect(join).toBeEnabled();
      await expect(page.locator('#join-room-name')).toHaveValue(nickname);
      expect(await page.evaluate(() => window.identityFixture.roomRequests)).toEqual([]);
      expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
      await expectNoEntry(privateRoom);
      await page.evaluate(() => {
        window.identityFixture.roomPermission = 'grant';
        window.identityFixture.locationGranted = false;
      });
      await join.click();
    }
    await expectSingleEntry(page, privateRoom);
    if (product) {
      expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
      await page.getByRole('button', { name: 'Keep listening and browse' }).click();
      await page.getByRole('button', { name: 'Rooms', exact: true }).click();
      await expect.poll(() => page.evaluate(() => window.identityFixture.locationRequests)).toBe(1);
      await expect(page.getByRole('region', { name: 'Room galaxy' })).toContainText('Location access was not granted');
      expect(privateRoom.roster).toEqual([1]);
    }
  });
}
