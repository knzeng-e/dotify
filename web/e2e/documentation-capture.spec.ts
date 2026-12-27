import { changeLanguage } from './fixtures/change-language';
import { grantFixtureLocation } from './fixtures/nearby-location';
import { expect, test, type Page, type BrowserContext } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { artist, covers, tracks } from './fixtures/documentation-releases.mjs';

const output = path.resolve('..', 'docs/images/release-preview');

async function capture(page: Page, name: string) {
  await page.mouse.move(1, 1);
  await page.evaluate(async () => {
    await document.fonts.ready;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  // Room geometry follows the visual viewport on the next animation frame.
  // Wait for that layout after resizing instead of photographing a stale width.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const shell = document.querySelector<HTMLElement>('[style*="--room-viewport-width"]');
        return !shell || Number.parseFloat(shell.style.getPropertyValue('--room-viewport-width')) === innerWidth;
      })
    )
    .toBe(true);
  // The mounted views also contain offscreen, lazy images. Waiting for all
  // of them can outlast the track and put a different release in the photo.
  await expect
    .poll(() =>
      page.evaluate(() =>
        Array.from(document.images)
          .filter(image => {
            const rect = image.getBoundingClientRect();
            return (
              rect.width &&
              rect.height &&
              rect.bottom > 0 &&
              rect.top < innerHeight &&
              rect.left < innerWidth &&
              rect.right > 0 &&
              (!image.complete || !image.naturalWidth)
            );
          })
          .map(image => image.alt)
      )
    )
    .toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (name === 'room-desktop' || name === 'room-mobile') {
    await expect(page.getByRole('button', { name: 'Pause for me' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Riverlight', exact: true })).toBeVisible();
  }
  await page.screenshot({ path: path.join(output, `${name}.jpg`), type: 'jpeg', quality: 85, animations: 'disabled' });
}

async function seed(context: BrowserContext, registered = true) {
  // Local mock delivery for synthetic, content-addressed artwork; no pinning.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    // Resolve currency, royalties and contributions locally. The demo has
    // three free releases, a fixed block and no receipts of either kind.
    if (url.origin === 'https://eth-rpc-testnet.polkadot.io') {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const input = route.request().postDataJSON();
      let result: unknown;
      if (input?.method === 'eth_chainId') result = '0x' + (420420417).toString(16);
      else if (input?.method === 'eth_getLogs') result = [];
      else if (input?.method === 'eth_getBlockByNumber' && input.params?.[0] === 'finalized') {
        result = { number: '0x64', hash: '0x' + 'de'.repeat(32), timestamp: '0x6abc0000', transactions: [] };
      } else return route.abort();
      return route.fulfill({ headers, json: { jsonrpc: '2.0', id: input.id, result } });
    }
    const cover = covers.find(item => url.pathname === `/ipfs/${item.cid}` || url.hostname.startsWith(`${item.cid}.`));
    if (cover) return route.fulfill({ contentType: 'image/svg+xml', body: cover.body, headers: { 'access-control-allow-origin': '*' } });
    return url.hostname === '127.0.0.1' || url.protocol === 'data:' || url.protocol === 'blob:' ? route.continue() : route.abort();
  });
  if (registered)
    await context.addInitScript(
      ({ tracks, artist }) => {
        localStorage.setItem('dotify:e2e:artist-publish', JSON.stringify({ runtimeCreated: true, tracks }));
        localStorage.setItem(`dotify:artist-name:${artist}`, 'Mina');
      },
      { tracks, artist }
    );
}

async function openRoom(page: Page, title: string, nickname: string, name: string, visibility: 'Everyone' | 'Nearby') {
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: `Select ${title}`, exact: true }).click();
  await page.getByLabel('Your name or nickname', { exact: true }).fill(nickname);
  await page.getByRole('dialog', { name: 'Open a room' }).getByText('Add a short invitation', { exact: true }).click();
  await page.getByLabel('Room name', { exact: false }).fill(name);
  await page.getByLabel('A short invitation', { exact: false }).fill('Come share a discovery. Stay for the conversation.');
  await page.getByRole('radio', { name: visibility, exact: true }).check();
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/);
  // Each documentation track is only 20 seconds long. Keep the hosts on
  // their chosen songs while the other seven browser contexts start up.
  const repeat = page.getByRole('button', { name: 'Repeat this track', exact: true });
  await repeat.click();
  await expect(repeat).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('loop', true);
  return (await page.getByTestId('room-code').innerText()).trim();
}

async function joinRoom(page: Page, code: string, nickname: string) {
  await page.goto(`/?e2eRoom=listener#/rooms/${code}`);
  await page.getByLabel('Your name or nickname').fill(nickname);
  await page.getByRole('button', { name: 'Join and listen' }).click();
  await expect(page.getByTestId('room-code')).toHaveText(code);
}

test('capture current documentation surfaces with disclosed local demo data', async ({ browser }) => {
  await mkdir(output, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },

    geolocation: { latitude: 0.392, longitude: 9.454, accuracy: 100 },
    reducedMotion: 'reduce'
  });
  // No external API, chain, gateway, wallet or real participant is contacted.
  await seed(context);
  const host = await context.newPage();
  await grantFixtureLocation(host);
  const guestContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const contexts = [context, guestContext];
  await seed(guestContext);
  try {
    await host.goto('/?e2eArtist=happy');
    await expect(host.getByTestId('track-card')).toHaveCount(3);
    await capture(host, 'music-desktop');
    const code = await openRoom(host, 'Riverlight', 'Mina', 'Riverlight sessions', 'Everyone');
    const guest = await guestContext.newPage();
    await joinRoom(guest, code, 'Alex');
    await expect
      .poll(
        () =>
          guest.evaluate(() =>
            Array.from(document.querySelectorAll('audio')).some(
              audio =>
                !audio.paused &&
                audio.srcObject instanceof MediaStream &&
                audio.srcObject.getAudioTracks().some(track => track.readyState === 'live' && track.enabled && !track.muted)
            )
          ),
        { timeout: 15_000 }
      )
      .toBe(true);
    await guest.getByLabel('Message the room').fill('Where did you record that sound of water?');
    await guest.getByRole('button', { name: 'Send message' }).click();
    await expect(host.getByRole('log')).toContainText('Where did you record that sound of water?');
    await host.bringToFront();
    await host.setViewportSize({ width: 1440, height: 1400 });
    await host.getByLabel('Message the room').fill('At the ferry stop, just before the first boat.');
    await host.getByRole('button', { name: 'Send message' }).click();
    await expect(guest.getByRole('log')).toContainText('At the ferry stop, just before the first boat.');
    await expect(host.getByLabel('Message the room')).toHaveValue('');
    await guest.bringToFront();
    await capture(guest, 'room-desktop');
    await guest.setViewportSize({ width: 390, height: 844 });
    await capture(guest, 'room-mobile');
    await expect(guest.getByLabel('Message the room')).toBeInViewport();
    await host.bringToFront();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.getByRole('button', { name: 'Room menu', exact: true }).click();
    await host.getByRole('button', { name: 'Edit room', exact: true }).click();
    const editor = host.getByRole('dialog', { name: 'Edit room', exact: true });
    await expect(editor.getByLabel('Room name (optional)')).toHaveValue('Riverlight sessions');
    await capture(host, 'edit-room-mobile');
    await editor.getByRole('button', { name: 'Close room editor' }).click();
    await host.setViewportSize({ width: 1440, height: 1400 });
    // Open additional actual rooms before the galaxy capture, rather than
    // painting planets or injecting discovery counts into the interface.
    for (const room of [
      { title: 'Night Crossing', nickname: 'Sam', name: 'After-hours discoveries', visibility: 'Everyone' as const, guests: ['Jamie', 'Lea'] },
      { title: 'Open Skies', nickname: 'Noor', name: 'A little closer', visibility: 'Nearby' as const, guests: [] }
    ]) {
      const roomContext = await browser.newContext({
        viewport: { width: 1440, height: 1000 },

        geolocation: { latitude: 0.395, longitude: 9.454, accuracy: 100 },
        reducedMotion: 'reduce'
      });
      contexts.push(roomContext);
      await seed(roomContext);
      const roomHost = await roomContext.newPage();
      await grantFixtureLocation(roomHost);
      await roomHost.goto('/?e2eArtist=happy');
      const roomCode = await openRoom(roomHost, room.title, room.nickname, room.name, room.visibility);
      for (const nickname of room.guests) {
        const listenerContext = await browser.newContext({ reducedMotion: 'reduce' });
        contexts.push(listenerContext);
        await seed(listenerContext);
        await joinRoom(await listenerContext.newPage(), roomCode, nickname);
      }
    }
    await host.bringToFront();
    // Refresh the emulated fix after the chat and additional joins.
    await context.setGeolocation({ latitude: 0.392, longitude: 9.454, accuracy: 100 });
    await host.getByRole('button', { name: 'Rooms', exact: true }).click();
    const radar = host.getByRole('region', { name: 'Room galaxy', exact: true });
    await expect(radar.getByRole('button', { name: /^Inspect / }), await radar.innerText()).toHaveCount(3, { timeout: 20_000 });
    await expect(radar.locator('.radar-invitations').getByText(/3 listening/)).toBeVisible();
    await expect(radar.locator('.radar-room-sphere img[data-cover-loaded=true]:not([data-cover-fallback])')).toHaveCount(3);
    await capture(host, 'rooms-desktop');
    // A seventh browser can see both public invitations without entering either one.
    const visitor = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    contexts.push(visitor);
    await seed(visitor);
    const listen = await visitor.newPage();
    await listen.goto('/?e2eArtist=happy');
    await expect(listen.locator('.room-sequence > span')).toHaveCount(2);
    // Discovery order can vary. Follow the same song from Music into the room
    // and Studio using the visitor's own navigation.
    const song = listen.locator('.lagon-now strong');
    if ((await song.textContent()) !== 'Riverlight') await listen.getByRole('button', { name: 'Next room', exact: true }).click();
    await expect(song).toHaveText('Riverlight');
    await expect(listen.getByRole('button', { name: 'Preview room audio' })).toHaveCount(0);
    await expect(listen.locator('.live-mark')).toHaveText('Live');
    await expect(listen.locator('.lagon-now img[data-cover-loaded=true]:not([data-cover-fallback])')).toBeVisible();
    await capture(listen, 'live-mobile');
    // Alex chooses French while listening. The invitation, recording and
    // conversation must still be the ones that Mina and Alex wrote.
    await guest.bringToFront();
    await guest.getByRole('button', { name: 'Keep listening and browse' }).click();
    await guest.getByRole('button', { name: 'You', exact: true }).click();
    await guest.getByRole('button', { name: 'Settings', exact: true }).click();
    await guest.getByRole('radio', { name: 'Français' }).check();
    await guest.getByRole('button', { name: 'Fermer les réglages' }).click();
    await guest.getByRole('button', { name: 'Musique', exact: true }).click();
    const hero = guest.locator('.lagon-hero');
    await expect(hero.locator('.room-sequence > span')).toHaveCount(2);
    if (!(await hero.locator('.here-mark').count())) await hero.getByRole('button', { name: 'Salle suivante' }).click();
    await expect(hero.locator('.here-mark')).toHaveText('Tu écoutes ici');
    await expect(hero.locator('.live-mark')).toHaveText('En direct');
    await expect(hero.locator('h1')).toHaveText('Riverlight sessions');
    await capture(guest, 'current-mobile-fr');
    await hero.getByRole('button', { name: 'Revenir en salle' }).click();
    await guest.setViewportSize({ width: 1440, height: 1000 });
    // An arrival is deliberately announced after a short delay. Its place
    // in the conversation still precedes the first message from that guest.
    await expect(guest.getByRole('log')).toContainText(
      /Alex rejoint la salle\.[\s\S]*Where did you record[\s\S]*At the ferry stop, just before the first boat\./
    );
    await expect(guest.getByRole('button', { name: 'Mettre en pause pour moi' })).toBeVisible();
    await expect(guest.getByTestId('room-code')).toHaveText(code);
    await capture(guest, 'room-desktop-fr');
    await host.bringToFront();
    await host.setViewportSize({ width: 1440, height: 1000 });
    await host.goto('/artists?e2eArtist=happy');
    await host.getByRole('tab', { name: 'Tracks', exact: true }).click();
    await expect(host.getByText('Riverlight', { exact: true }).first()).toBeVisible();
    await expect(host.locator('.release-earnings-totals dd')).toHaveText(['0 PAS', '0 PAS', '0']);
    await capture(host, 'artist-desktop');
    await host.getByRole('button', { name: 'Manage rights', exact: true }).click();
    await expect(host.getByRole('combobox', { name: 'Who can listen', exact: true })).toHaveValue('free');
    await expect(host.getByRole('spinbutton', { name: 'Price PAS', exact: true })).toHaveCount(0);
    await expect(host.getByRole('button', { name: 'Save access', exact: true })).toBeDisabled();
    await capture(host, 'rights-desktop');
    // Check the same artist and selected track after a preference change
    // from another tab. Keep the artist's original title and note.
    await host.getByRole('tab', { name: 'Tracks', exact: true }).click();
    await changeLanguage(host, 'fr');
    await expect(host.getByRole('tab', { name: 'Titres', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(host.locator('.studio-id-sub')).toHaveText('3 titres');
    await expect(host.getByRole('heading', { name: 'Riverlight', exact: true })).toBeVisible();
    await expect(host.getByText(tracks[0].description, { exact: true })).toBeVisible();
    const start = host.getByRole('button', { name: 'Publier un titre', exact: true });
    await expect(start).toBeEnabled();
    await capture(host, 'artist-desktop-fr');
    await host.setViewportSize({ width: 390, height: 844 });
    await expect(start).toBeInViewport({ ratio: 1 });
    await capture(host, 'artist-mobile-fr');
    const setup = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    contexts.push(setup);
    await seed(setup, false);
    const artistPage = await setup.newPage();
    await artistPage.goto('/artists?e2eArtist=happy');
    await expect(artistPage.getByRole('heading', { name: 'Create your artist profile' })).toBeVisible();
    await artistPage.getByTestId('artist-name-input').fill('Mina');
    await artistPage.getByTestId('artist-name-input').blur();
    await expect(artistPage.locator('.studio-jacket')).toHaveText('Mina');
    await expect(artistPage.getByRole('checkbox', { name: /consent to shared listening/ })).not.toBeChecked();
    await expect(artistPage.getByTestId('create-artist-profile')).toBeDisabled();
    await capture(artistPage, 'studio-mobile');
    await artistPage.locator('.wallet-pill-open').click();
    await expect(artistPage.getByRole('dialog', { name: 'Your wallet' })).toBeVisible();
    await expect(artistPage.getByRole('dialog').getByText('Demo wallet', { exact: true })).toBeVisible();
    await capture(artistPage, 'wallet-mobile');
    await writeFile(
      path.join(output, 'capture.json'),
      JSON.stringify(
        {
          source: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          applicationTree: execFileSync('git', ['rev-parse', 'HEAD:web/src'], { encoding: 'utf8' }).trim(),
          profile: 'web/playwright.docs.config.ts',
          capturedAt: new Date().toISOString(),
          browser: browser.version(),
          surfaces: [
            'music-desktop',
            'rooms-desktop',
            'room-desktop',
            'room-mobile',
            'artist-desktop',
            'artist-desktop-fr',
            'artist-mobile-fr',
            'rights-desktop',
            'live-mobile',
            'current-mobile-fr',
            'room-desktop-fr',
            'edit-room-mobile',
            'studio-mobile',
            'wallet-mobile'
          ],
          galaxy: { rooms: 3, connectedSessions: [2, 3, 1], visibility: ['Worldwide', 'Worldwide', 'Nearby'] },
          data: 'Local synthetic releases, artwork, accounts and participants; not live activity.',
          validation: 'Visual documentation only, not native Product or pilot acceptance.'
        },
        null,
        2
      ) + '\n'
    );
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
  }
});
