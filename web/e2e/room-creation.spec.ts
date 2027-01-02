import { expect, test, type Page } from '@playwright/test';
import { io } from 'socket.io-client';
import { installMediaSessionProbe, readMediaSessionProbe } from './fixtures/mediaSessionProbe';

async function holdFirstAdmission(page: Page) {
  let upgraded = false;
  let firstAckPrefix = '';
  let oldRoomId = '';
  let releaseOldAck: (() => void) | undefined;
  const wire: string[] = [];
  const publications: string[] = [];
  const announced: string[] = [];

  await page.routeWebSocket(/\/socket\.io\//, socket => {
    const server = socket.connectToServer();
    socket.onMessage(message => {
      const frame = String(message);
      if (frame === '5') upgraded = true;
      if (frame.includes('"room:create"')) {
        wire.push('create');
        const id = /^42(\d+)\[/.exec(frame)?.[1];
        if (!firstAckPrefix && id) firstAckPrefix = `43${id}[`;
      }
      if (frame.startsWith('42["room:track",')) announced.push(JSON.parse(frame.slice(2))[1]?.title);
      if (frame.includes('"room:leave"')) wire.push('leave');
      if (frame.includes('"nearby:publish"')) publications.push(frame);
      server.send(message);
    });
    server.onMessage(message => {
      const frame = String(message);
      if (firstAckPrefix && frame.startsWith(firstAckPrefix) && !releaseOldAck) {
        const [response] = JSON.parse(frame.slice(frame.indexOf('['))) as [{ roomId: string }];
        oldRoomId = response.roomId;
        releaseOldAck = () => socket.send(message);
        return;
      }
      socket.send(message);
    });
  });

  return { wire, publications, announced, upgraded: () => upgraded, roomId: () => oldRoomId, admit: () => releaseOldAck!() };
}

for (const first of ['admission', 'key']) {
  test(`a system skip survives Room creation when ${first} arrives first`, async ({ page }) => {
    await installMediaSessionProbe(page);
    await page.route('https://**', route => route.abort());
    const opening = await holdFirstAdmission(page);
    await page.goto('/?e2eRoom=protected-authorized&e2eSync=on&e2eAutoplay=on');
    await expect.poll(opening.upgraded).toBe(true);
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
    await page.getByLabel('Your name or nickname').fill('Opening host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect.poll(opening.roomId).toMatch(/[A-Z2-9]{6}/);
    await expect.poll(async () => (await readMediaSessionProbe(page)).actions).toContain('previoustrack');
    await page.evaluate(() => {
      // Hold only the synthetic key response. Start at zero so Previous
      // selects the protected track instead of restarting this one.
      window.__DOTIFY_E2E_ROOM_KEY__ = purpose =>
        new Promise<void>(resolve => {
          Reflect.set(window, '__selectedPurpose', purpose);
          Reflect.set(window, '__completeKey', resolve);
        });
      document.querySelector<HTMLAudioElement>('audio.native-player-source')!.currentTime = 0;
      Reflect.get(window, '__TEST_MUSIC_SESSION__').handlers.previoustrack({ action: 'previoustrack' });
    });
    const roomCode = page.getByTestId('room-code');
    const title = 'E2E Protected Room Track';
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__selectedPurpose'))).toBe('room_host');
    await expect(roomCode).toHaveCount(0);
    const admit = async () => {
      opening.admit();
      await expect(roomCode).toHaveText(opening.roomId());
    };
    const resolve = async () => {
      await page.evaluate(() => Reflect.get(window, '__completeKey')());
      await expect(page.locator('.track-copy h2')).toHaveText(title);
      await expect
        .poll(() =>
          page
            .locator('audio.native-player-source')
            .first()
            .evaluate(audio => {
              const source = audio as HTMLAudioElement;
              return !source.paused && source.currentTime > 0;
            })
        )
        .toBe(true);
    };
    if (first === 'admission') {
      await admit();
      expect(opening.announced).not.toContain(title);
      await resolve();
    } else {
      await resolve();
      expect(opening.announced).toEqual([]);
      await admit();
    }
    await expect.poll(() => opening.announced.includes(title)).toBe(true);
  });
}

test('opening during a solo key wait uses a fresh Room grant and ignores the late individual key', async ({ page }) => {
  await page.route('https://**', route => route.abort());
  await page.goto('/?e2eRoom=protected-authorized&e2eSync=on&e2eAutoplay=on');
  await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
  const audio = page.locator('audio.native-player-source').first();
  await expect(audio).toHaveJSProperty('paused', false);
  await page.evaluate(() => {
    const purposes: string[] = [];
    Reflect.set(window, '__testPurposes', purposes);
    window.__DOTIFY_E2E_ROOM_KEY__ = async purpose => {
      purposes.push(purpose);
      if (purpose === 'individual') await new Promise<void>(resolve => Reflect.set(window, '__releaseSolo', resolve));
    };
  });
  const requests = () => page.evaluate(() => Reflect.get(window, '__testPurposes'));
  await page.getByRole('slider', { name: 'Seek', exact: true }).fill('0');
  await page.getByRole('button', { name: 'Previous track' }).click();
  await expect.poll(requests).toEqual(['individual']);
  await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Protected Room Track' }).click();
  await page.getByLabel('Your name or nickname').fill('Opening host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect.poll(requests).toEqual(['individual', 'room_host']);
  const room = page.getByTestId('room-code');
  await expect(room).toHaveText(/[A-Z2-9]{6}/);
  const code = await room.textContent();
  await expect(audio).toHaveJSProperty('paused', false);
  const at = await audio.evaluate(node => (node as HTMLAudioElement).currentTime);
  await page.evaluate(() => Reflect.get(window, '__releaseSolo')());
  await expect.poll(() => audio.evaluate(node => (node as HTMLAudioElement).currentTime)).toBeGreaterThan(at);
  await expect(page.locator('.track-copy h2')).toHaveText('E2E Protected Room Track');
  await expect(room).toHaveText(code!);
  expect(await requests()).toEqual(['individual', 'room_host']);
});

for (const allowed of [true, false]) {
  test(`opening an already paused protected recording rechecks sharing rights (allowed ${allowed})`, async ({ page }) => {
    await page.route('https://**', route => route.abort());
    await page.goto('/?e2eRoom=protected-authorized&e2eSync=on&e2eAutoplay=on');
    await page.evaluate(() => {
      const purposes: string[] = [];
      Reflect.set(window, '__testPurposes', purposes);
      window.__DOTIFY_E2E_ROOM_KEY__ = async purpose => {
        purposes.push(purpose);
      };
    });
    const requests = () => page.evaluate(() => Reflect.get(window, '__testPurposes'));
    await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
    const audio = page.locator('audio.native-player-source').first();
    await expect(audio).toHaveJSProperty('paused', false);
    await page.getByRole('slider', { name: 'Seek', exact: true }).fill('0');
    await page.getByRole('button', { name: 'Previous track' }).click();
    await expect.poll(requests).toEqual(['individual']);
    await expect(audio).toHaveJSProperty('paused', false);
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByRole('slider', { name: 'Seek', exact: true }).fill('5');
    const position = () => audio.evaluate(node => (node as HTMLAudioElement).currentTime);
    await expect.poll(position).toBeGreaterThan(0);
    const pausedAt = await position();
    expect(await requests()).toEqual(['individual']);
    await page.locator('.topbar').getByRole('button', { name: 'Music', exact: true }).click();
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByRole('button', { name: 'Select E2E Protected Room Track' }).click();
    await page.getByLabel('Your name or nickname').fill('Opening host');
    if (!allowed)
      await page.evaluate(() => {
        const url = new URL(location.href);
        url.searchParams.set('e2eRoom', 'protected-unauthorized');
        history.replaceState(history.state, '', url);
      });
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/);
    if (allowed) {
      expect(await requests()).toEqual(['individual', 'room_host']);
      await expect.poll(position).toBeCloseTo(pausedAt, 1);
      await expect(audio).toHaveJSProperty('paused', true);
      await page.getByRole('button', { name: 'Play', exact: true }).click();
      await expect.poll(position).toBeGreaterThan(pausedAt);
    } else {
      await expect(page.getByTestId('access-warning')).toBeVisible();
      expect(await requests()).toEqual(['individual']);
      await expect(audio).not.toHaveAttribute('src', /.+/);
    }
  });
}

test('a superseded creation ACK cannot replace the new room or publish its old visibility choice', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 0.392, longitude: 9.454, accuracy: 100 });
  const opening = await holdFirstAdmission(page);
  const { wire, publications } = opening;
  await page.goto('/?e2eRoom=public&e2eSync=on');
  await expect.poll(opening.upgraded).toBe(true);
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  let dialog = page.getByRole('dialog', { name: 'Open a room' });
  await dialog.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
  await dialog.getByLabel('Your name or nickname').fill('First host');
  await dialog.getByRole('radio', { name: 'Nearby', exact: true }).check();
  await dialog.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect.poll(opening.roomId).toMatch(/[A-Z2-9]{6}/);
  const oldRoomId = opening.roomId();

  // The server has created the room, but its ACK is still in flight. Reopening
  // Create supersedes that intent, including its request to publish location.
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Open a room' });
  await expect(dialog.getByRole('radio', { name: 'Nearby', exact: true })).not.toBeChecked();
  await dialog.getByLabel('Your name or nickname').fill('Replacement host');
  await dialog.getByRole('button', { name: 'Open the room', exact: true }).click();
  const roomCode = page.getByTestId('room-code');
  await expect(roomCode).toHaveText(/[A-Z2-9]{6}/);
  const newRoomId = (await roomCode.innerText()).trim();
  expect(newRoomId).not.toBe(oldRoomId);
  expect(wire).toEqual(['create', 'leave', 'create']);

  opening.admit();
  // Exercise another render after delivery: the obsolete ACK must not install
  // room state or hand its visibility intent to the new Nearby session.
  await page.getByRole('tab', { name: /People/ }).click();
  await expect(page.getByRole('region', { name: 'Room visibility', exact: true })).toContainText('Link only');
  await expect(roomCode).toHaveText(newRoomId);
  expect(publications).toEqual([]);

  // Cancellation also retires the server-side room instead of merely hiding
  // the stale response and leaving an unreachable host room behind.
  const probe = io('http://127.0.0.1:8789', { transports: ['websocket'] });
  try {
    const response = await new Promise<{ ok: boolean }>((resolve, reject) => {
      probe.timeout(5000).emit('room:join', { roomId: oldRoomId, displayName: 'Probe' }, (error: Error | null, result: { ok: boolean }) => {
        if (error) reject(error);
        else resolve(result);
      });
    });
    expect(response.ok).toBe(false);
  } finally {
    probe.disconnect();
  }
});

for (const french of [false, true]) {
  const size = french ? 'French mobile' : 'English desktop';
  test('a host can deliberately try again when the room opened but its reply was lost on ' + size, async ({ page }) => {
    if (french) {
      await page.setViewportSize({ width: 320, height: 680 });
      await page.addInitScript(() => localStorage.setItem('dotify.language', 'fr'));
    }
    const open = french ? 'Ouvrir une salle' : 'Open a room';
    const confirm = french ? 'Ouvrir la salle' : 'Open the room';
    const name = french ? 'Ton nom ou pseudo' : 'Your name or nickname';
    const retry = french ? 'Réessayer d’ouvrir une salle' : 'Try opening a room again';
    let connections = 0;
    let creates = 0;
    let firstReply = '';
    let interrupted = false;
    await page.routeWebSocket(/\/socket\.io\//, socket => {
      const server = socket.connectToServer();
      socket.onMessage(message => {
        const frame = String(message);
        if (frame === '5') connections++;
        if (frame.includes('"room:create"')) {
          creates++;
          const id = /^42(\d+)\[/.exec(frame)?.[1];
          if (creates === 1 && id) firstReply = '43' + id + '[';
        }
        server.send(message);
      });
      server.onMessage(async message => {
        const frame = String(message);
        if (!interrupted && firstReply && frame.startsWith(firstReply)) {
          const [result] = JSON.parse(frame.slice(frame.indexOf('['))) as [{ ok: boolean }];
          expect(result.ok).toBe(true);
          interrupted = true;
          await socket.close();
          return;
        }
        socket.send(message);
      });
    });
    await page.goto('/?e2eRoom=public&e2eSync=on');
    await expect.poll(() => connections).toBe(1);
    await page.getByRole('button', { name: open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: open });
    await dialog.getByLabel(name).fill('Morning host');
    await dialog.getByRole('button', { name: french ? 'Choisir E2E Public Room Track' : 'Select E2E Public Room Track' }).click();
    await dialog.getByRole('button', { name: confirm, exact: true }).click();

    await expect.poll(() => connections).toBeGreaterThan(1);
    expect(interrupted).toBe(true);
    await expect(page.getByTestId('session-error')).toHaveText(
      french ? 'Impossible de confirmer l’ouverture de ta salle.' : 'We couldn’t confirm that your room opened.'
    );
    await expect(page.getByTestId('room-code')).toHaveCount(0);
    const retryButton = page.getByRole('button', { name: retry, exact: true });
    await expect(page.getByTestId('session-error')).toBeInViewport({ ratio: 0.99 });
    await expect(retryButton).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator('.solo-room-invite')).toHaveCount(0);
    await retryButton.click();
    await expect(dialog).toBeVisible();
    expect(creates).toBe(1);
    await dialog.getByLabel(name).fill('Morning host');
    await dialog.getByRole('button', { name: confirm, exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/);
    expect(creates).toBe(2);
    await expect(page.getByTestId('session-error')).toHaveCount(0);
  });
}
