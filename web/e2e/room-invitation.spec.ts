import { expect, test as base, type Page } from '@playwright/test';
import { syntheticWav } from './fixtures/syntheticWav';
import { io } from 'socket.io-client';
import { monitorListeningRequests } from './helpers/listeningRequests';

const signalUrl = 'http://127.0.0.1:8789';
const nickname = 'Invitation guest';
const replacement = 'A different guest';

// Count outgoing events across fetch polling and the WebSocket upgrade. An
// unsuccessful join can disclose the nickname even if the host sees no arrival.
function observeEntry(page: Page) {
  const entry = { listed: false, joins: 0, nameSent: false, latestAlias: 'none', roster: [] as number[], access: monitorListeningRequests(page) };
  const sent = (body: string) => {
    if (body.includes('"rooms:list"')) entry.listed = true;
    entry.joins += body.match(/"room:join"/g)?.length ?? 0;
    if (body.includes(nickname)) entry.nameSent = true;
    if (body.includes('"room:join"')) entry.latestAlias = body.includes(replacement) && !body.includes(nickname) ? 'replacement' : 'other';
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

for (const failure of ['missing', 'deny', 'deny-remote'] as const) {
  for (const recovery of ['another invitation', 'solo listening'] as const) {
    test(`recover from ${failure} with ${recovery} on the same page`, async ({ page, privateRoom }) => {
      const product = failure !== 'missing';
      const french = product && recovery === 'solo listening';
      const code = privateRoom.roomId === 'ABC234' ? 'XYZ789' : 'ABC234';
      await page.setViewportSize(french && failure === 'deny' ? { width: 320, height: 680 } : { width: product ? 390 : 1440, height: 844 });
      await page.addInitScript(
        ({ product, nickname, french }) => {
          if (french) localStorage.setItem('dotify.language', 'fr');
          localStorage.setItem('dotify:display-name:guest', nickname);
          if (product) Object.assign(window, { __HOST_WEBVIEW_MARK__: true });
        },
        { product, nickname, french }
      );
      const path = product ? '/e2e/fixtures/product-host.html' : '/';
      const search = '?e2eRoom=public&e2eAutoplay=on&app=dotify-test01.dot';
      let navigations = 0;
      page.on('request', req => {
        if (req.isNavigationRequest() && req.frame() === page.mainFrame()) navigations++;
      });
      await page.goto(path + search + '#/rooms/' + code);
      await expect(page.locator('.skip-link')).toBeAttached({ timeout: 15_000 });
      if (failure !== 'missing') {
        await page.evaluate(failure => {
          window.identityFixture.roomPermission = failure;
        }, failure);
        await page.getByRole('button', { name: french ? 'Rejoindre et écouter' : 'Join and listen' }).click();
      }
      const error = page.getByTestId('session-error');
      await expect(error).toContainText(
        french
          ? failure === 'deny'
            ? 'Pour écouter cette salle, autorise WebRTC dans Polkadot. Tu peux toujours écouter en solo.'
            : 'Pour rejoindre cette salle, autorise l’accès à distance dans Polkadot. Tu peux toujours écouter en solo.'
          : failure === 'missing'
            ? /room not found|room is unavailable|room no longer exists/i
            : failure === 'deny'
              ? /Allow WebRTC/i
              : /Allow remote access/i
      );
      const feedback = page.getByTestId('room-join-feedback');
      await expect(feedback.getByRole('alert')).toBeInViewport({ ratio: 0.99 });
      for (const name of french ? ['Essayer une autre salle', 'Retour à la musique'] : ['Try another room', 'Back to Music']) {
        await expect(feedback.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 0.99 });
      }
      await expect(page.locator('.player-stage, .solo-story-preview, .player-lower-grid')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /^(Tip this track|Pourboire|Get access|Obtenir l’accès)/ })).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      if (french) await page.screenshot({ path: test.info().outputPath('product-permission-fr.png') });
      const before = product ? 0 : 1;
      expect(privateRoom).toMatchObject({ joins: before, roster: [], access: [], nameSent: !product });
      expect(new URL(page.url()).hash).toBe('');
      expect(new URL(page.url()).search).toBe(search);
      await page.getByRole('button', { name: french ? 'Essayer une autre salle' : 'Try another room' }).click();
      const dialog = page.getByRole('dialog');
      const field = dialog.locator('#join-room-code');
      await expect(field).toBeEditable();
      await expect(field).toHaveValue('');
      await expect(dialog.locator('#join-room-name')).toHaveValue(nickname);
      if (product) {
        const prompts = await page.evaluate(() => window.identityFixture.roomRequests);
        expect(prompts[0]).toBe('WebRtc');
        expect(prompts).toHaveLength(failure === 'deny' ? 1 : 2);
        expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
      }
      if (recovery === 'another invitation') {
        if (product)
          await page.evaluate(() => {
            window.identityFixture.roomPermission = 'grant';
          });
        await dialog.locator('#join-room-name').fill(replacement);
        await field.fill('#/rooms/' + privateRoom.roomId);
        await expect(field).toBeEditable();
        expect(privateRoom.joins).toBe(before);
        await dialog.locator('button[type=submit]').click();
        await expect(page.getByTestId('room-code')).toHaveText(privateRoom.roomId);
        await expect.poll(() => privateRoom.roster).toEqual([1]);
        expect(privateRoom).toMatchObject({ joins: before + 1, latestAlias: 'replacement', nameSent: !product, access: [] });
      } else {
        await dialog.locator('#join-room-name').fill(replacement);
        await dialog.getByRole('button', { name: french ? 'Annuler' : 'Cancel', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        if (product) await page.getByRole('button', { name: french ? 'Retour à la musique' : 'Back to Music', exact: true }).click();
        else await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
        await page.getByRole('button', { name: french ? /^Écouter E2E Public Room Track de/ : /^Play E2E Public Room Track by/ }).click();
        const audio = page.locator('audio.native-player-source').first();
        await expect(audio).toHaveJSProperty('paused', false);
        await expect(audio).toHaveJSProperty('srcObject', null);
        const start = await audio.evaluate(el => (el as HTMLAudioElement).currentTime);
        await expect.poll(() => audio.evaluate(el => (el as HTMLAudioElement).currentTime)).toBeGreaterThan(start + 0.15);
        expect(privateRoom).toMatchObject({ joins: before, roster: [], access: [] });
        expect(await page.evaluate(() => localStorage.getItem('dotify:display-name:guest'))).toBe(nickname);
        if (!product) {
          const browse = page.getByRole('button', { name: 'Keep listening and browse', exact: true });
          if (await browse.isVisible()) await browse.click();
          await page.locator('.topbar').getByRole('button', { name: 'Rooms', exact: true }).click();
          await page.getByRole('button', { name: 'Join by link', exact: true }).click();
          await page.getByLabel('Room code or link').fill(privateRoom.roomId);
          await page.getByRole('button', { name: 'Join', exact: true }).first().click();
          await expect(page.getByTestId('room-code')).toHaveText(privateRoom.roomId);
          expect(privateRoom).toMatchObject({ joins: before + 1, latestAlias: 'other', access: [] });
          expect(await page.evaluate(() => localStorage.getItem('dotify:display-name:guest'))).toBe(nickname);
        }
      }
      await expect(error).toHaveCount(0);
      expect(navigations).toBe(1);
      if (product) expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
    });
  }
}

for (const denial of ['deny', 'deny-remote'] as const) {
  test(`recheck Product consent after admission fails and the user changes permissions to ${denial}`, async ({ page, privateRoom }) => {
    const absent = privateRoom.roomId === 'ABC234' ? 'XYZ789' : 'ABC234';
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(name => {
      localStorage.setItem('dotify:display-name:guest', name);
      Object.assign(window, { __HOST_WEBVIEW_MARK__: true });
    }, nickname);
    await page.goto('/e2e/fixtures/product-host.html?e2eRoom=public&app=dotify-test01.dot#/rooms/' + absent);
    await expect(page.locator('.skip-link')).toBeAttached({ timeout: 15000 });
    await page.evaluate(() => {
      window.identityFixture.roomPermission = 'grant';
    });
    await page.getByRole('button', { name: 'Join and listen' }).click();
    const status = page.getByTestId('session-error');
    await expect(status).toContainText(/room not found|room is unavailable|room no longer exists/i);
    await expect.poll(() => privateRoom.joins).toBe(1);
    expect(await page.evaluate(() => window.identityFixture.roomRequests)).toHaveLength(2);
    await page.evaluate(next => {
      window.identityFixture.roomPermission = next;
    }, denial);
    await page.getByRole('button', { name: 'Try another room' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#join-room-code').fill('#/rooms/' + privateRoom.roomId);
    await dialog.locator('#join-room-name').fill('New alias');
    await dialog.locator('button[type=submit]').click();
    await expect(status).toContainText(denial === 'deny' ? /Allow WebRTC/i : /Allow remote access/i);
    expect(await page.evaluate(() => window.identityFixture.roomRequests)).toHaveLength(denial === 'deny' ? 3 : 4);
    expect(privateRoom).toMatchObject({ joins: 1, roster: [], access: [] });
    expect(await page.evaluate(() => window.identityFixture.locationRequests)).toBe(0);
  });
}

test('admission cancels an outstanding solo start before its delayed metadata arrives', async ({ page, privateRoom }) => {
  let finish!: () => void;
  const barrier = new Promise<void>(resolve => {
    finish = resolve;
  });
  let requested = false;
  await page.route('**/__dotify_e2e__/room-sequence.wav', async route => {
    requested = true;
    await barrier;
    await route.fulfill({ contentType: 'audio/wav', body: syntheticWav() }).catch(() => undefined);
  });
  try {
    await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on&e2eCapture=web-audio&e2eTrackDelay=on');
    await page.getByRole('button', { name: /^Play Second room track by/ }).click();
    await expect.poll(() => requested).toBe(true);
    const solo = page.locator('audio.native-player-source').first();
    await expect(solo).toHaveJSProperty('paused', true);
    // Admission may replace the solo element. Keep observing the very
    // element that received the delayed source, even after it detaches.
    const original = await solo.elementHandle();
    await original.evaluate(el => {
      el.setAttribute('data-played', 'no');
      el.addEventListener('play', () => el.setAttribute('data-played', 'yes'));
    });
    const browse = page.getByRole('button', { name: 'Keep listening and browse', exact: true });
    if (await browse.isVisible()) await browse.click();
    await page.locator('.topbar').getByRole('button', { name: 'Rooms', exact: true }).click();
    await page.getByRole('button', { name: 'Join by link', exact: true }).click();
    await page.getByLabel('Room code or link').fill(privateRoom.roomId);
    await page.getByRole('button', { name: 'Join', exact: true }).first().click();
    await page.getByLabel('Your name or nickname').fill(nickname);
    await page.getByRole('button', { name: 'Join room', exact: true }).click();
    await expectSingleEntry(page, privateRoom);
    finish();
    await expect.poll(() => solo.evaluate((el: HTMLAudioElement) => !el.getAttribute('src') || el.readyState >= 2)).toBe(true);
    await expect(solo).toHaveJSProperty('paused', true);
    await expect.poll(() => original.evaluate((el: HTMLAudioElement) => !el.getAttribute('src') || el.readyState >= 2)).toBe(true);
    expect(await original.evaluate((el: HTMLAudioElement) => ({ paused: el.paused, played: el.getAttribute('data-played') }))).toEqual({
      paused: true,
      played: 'no'
    });
    await original.dispose();
    await expect(page.getByTestId('room-code')).toHaveText(privateRoom.roomId);
  } finally {
    finish();
  }
});

test('a refused room keeps the playing solo track and its pause control', async ({ page, privateRoom }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on&e2eCapture=web-audio');
  await page.getByRole('button', { name: /^Play Second room track by/ }).click();
  const solo = page.locator('audio.native-player-source').first();
  await expect(solo).toHaveJSProperty('paused', false);
  const source = await solo.evaluate((el: HTMLAudioElement) => ({ url: el.currentSrc, position: el.currentTime }));
  expect(source.url).toBeTruthy();
  const browse = page.getByRole('button', { name: 'Keep listening and browse', exact: true });
  if (await browse.isVisible()) await browse.click();
  await page.locator('.topbar').getByRole('button', { name: 'Rooms', exact: true }).click();
  await page.getByRole('button', { name: 'Join by link', exact: true }).click();
  await page.getByLabel('Room code or link').fill(privateRoom.roomId === 'ABC234' ? 'XYZ789' : 'ABC234');
  await page.getByRole('button', { name: 'Join', exact: true }).first().click();
  await page.getByLabel('Your name or nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join room', exact: true }).click();
  const feedback = page.getByTestId('room-join-feedback');
  await expect(feedback.getByRole('alert')).toBeVisible();
  await expect(feedback.getByRole('button', { name: 'Try another room' })).toBeInViewport();
  await expect(solo).toHaveJSProperty('currentSrc', source.url);
  await expect.poll(() => solo.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(source.position);
  await expect(solo).toHaveJSProperty('paused', false);
  await page.locator('.player-stage').getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(solo).toHaveJSProperty('paused', true);
  expect(privateRoom).toMatchObject({ joins: 1, roster: [], access: [] });
});
