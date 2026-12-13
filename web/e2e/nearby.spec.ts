import { expect, test, type Page, type BrowserContext, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const fix = { latitude: 0.392, longitude: 9.454, accuracy: 100 };
const title = 'E2E Protected Room Track';
async function openHost(context: BrowserContext, visibility?: 'Nearby' | 'Everyone', capture: 'synthetic' | 'web-audio' = 'synthetic') {
  const host = await context.newPage();
  await host.goto(`/?e2eRoom=protected-authorized&e2eSync=on&e2eAutoplay=on&e2eCapture=${capture}`);
  await host.getByRole('button', { name: 'Open a room' }).click();
  await host.getByRole('button', { name: `Select ${title}` }).click();
  await host.getByLabel('Your name or nickname').fill('Radar host');
  if (visibility) await host.getByRole('radio', { name: visibility, exact: true }).check();
  await host.getByRole('button', { name: 'Open the room' }).click();
  await expect(host.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/, { timeout: 15_000 });
  await host.getByRole('tab', { name: /People/ }).click();
  return host;
}
async function editVisibility(host: Page, mode: 'Nearby' | 'Everyone' | 'Link only', name?: string) {
  await host.getByRole('button', { name: /Who can find this room/ }).click();
  const dialog = host.getByRole('dialog', { name: 'Who can find this room?' });
  await dialog.getByRole('radio', { name: mode, exact: true }).check();
  if (name) {
    await dialog.getByText('Room name and invitation', { exact: true }).click();
    await dialog.getByLabel('Room name (optional)', { exact: true }).fill(name);
  }
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
}
async function rooms(page: Page) {
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  return page.getByRole('region', { name: 'Room galaxy', exact: true });
}
async function planetVisuals(room: Locator) {
  return room.locator('.radar-room-sphere').evaluate(sphere => ({
    size: Number.parseFloat(getComputedStyle(sphere).width),
    glow: Number.parseFloat(getComputedStyle(sphere.querySelector('.radar-room-halo')!).opacity)
  }));
}

test('automatic radar finds a later nearby publication, then joins real guest audio without keys', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const hostContext = await browser.newContext({ permissions: ['geolocation'], geolocation: fix });
  const guestContext = await browser.newContext({
    permissions: ['geolocation'],
    geolocation: { ...fix, latitude: 0.395 },
    viewport: { width: 390, height: 844 }
  });
  const packets: string[] = [];
  try {
    // Exercise the ordinary Web Audio capture path, not the near-silent
    // negotiation-only oscillator. The protected source is still synthetic.
    const host = await openHost(hostContext, undefined, 'web-audio');
    await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText('Link only');
    const guest = await guestContext.newPage();
    guest.on('websocket', socket =>
      socket.on('framesent', frame => {
        if (String(frame.payload).includes('nearby:')) packets.push(String(frame.payload));
      })
    );
    guest.on('request', request => {
      const body = request.postData();
      if (body?.includes('nearby:')) packets.push(body);
    });
    await guest.goto('/?e2eRoom=listener');
    // App startup begins discovery even before Rooms is opened.
    await expect.poll(() => packets.some(packet => packet.includes('"cell"'))).toBe(true);
    const radar = await rooms(guest);
    await expect(radar.getByRole('heading', { name: title })).toHaveCount(0);
    await expect(radar.getByText('Explore a city')).toHaveCount(0);
    await editVisibility(host, 'Nearby');
    await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText('Visible nearby');
    // A scoped push finds the host before the next 15-second refresh.
    await expect(radar.getByRole('heading', { name: title })).toBeVisible({ timeout: 3000 });
    await expect(radar.locator('.discovery-distance')).toHaveText('≈ 0-5 km');
    await guest.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(guest.locator('.home-room-card')).toContainText('Radar host');
    await guest.getByRole('button', { name: 'All rooms', exact: true }).click();
    expect((await new AxeBuilder({ page: guest }).include('.room-radar').analyze()).violations).toEqual([]);
    await guest.screenshot({ path: testInfo.outputPath('radar-mobile.png'), fullPage: true });
    await guest.setViewportSize({ width: 1440, height: 1000 });
    await guest.screenshot({ path: testInfo.outputPath('radar-desktop.png'), fullPage: true });
    await guest.setViewportSize({ width: 390, height: 844 });
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await radar.getByRole('button', { name: /^Inspect / }).click();
    const preview = guest.getByRole('dialog', { name: title });
    await expect(preview).toContainText('≈ 0-5 km');
    await preview.getByRole('button', { name: 'Join', exact: true }).click();
    await guest.getByLabel('Your name or nickname').fill('Nearby guest');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect.poll(() => guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.remotePlaybackCues ?? 0), { timeout: 15_000 }).toBeGreaterThan(0);
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
    // ontrack/signaling can precede decoded frames. Bind the measurement to
    // the current live receiver, as in the Room continuity acceptance tests.
    await expect
      .poll(() =>
        guest.evaluate(() => {
          const audio = [...document.querySelectorAll('audio')].find(item => item.srcObject instanceof MediaStream);
          const tracks = (audio?.srcObject as MediaStream | null)?.getAudioTracks() ?? [];
          return tracks.length > 0 && tracks.every(track => track.readyState === 'live' && !track.muted && track.enabled);
        })
      )
      .toBe(true);
    const meter = await guest.evaluateHandle(async () => {
      const audio = [...document.querySelectorAll('audio')].find(item => item.srcObject instanceof MediaStream);
      if (!audio?.srcObject) throw new Error('The guest has no received audio stream.');
      const context = new AudioContext();
      await context.resume();
      if (context.state !== 'running') throw new Error('The guest audio meter did not start.');
      const source = context.createMediaStreamSource(audio.srcObject as MediaStream);
      const analyser = context.createAnalyser();
      source.connect(analyser);
      // Render the measurement graph without duplicating the guest's output.
      const silentOutput = context.createGain();
      silentOutput.gain.value = 0;
      analyser.connect(silentOutput).connect(context.destination);
      // Measure decoded samples from the actual captured fixture audio.
      const samples = new Float32Array(analyser.fftSize);
      return {
        energy() {
          analyser.getFloatTimeDomainData(samples);
          return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
        },
        async dispose() {
          source.disconnect();
          analyser.disconnect();
          silentOutput.disconnect();
          await context.close();
        }
      };
    });
    try {
      // Signaling cues can arrive before the first decoded WebRTC frames.
      await expect.poll(() => meter.evaluate(probe => probe.energy()), { timeout: 10_000 }).toBeGreaterThan(0.01);
    } catch (error) {
      const inspectAudio = (page: Page) =>
        page.evaluate(() => ({
          fixture: window.__DOTIFY_E2E_ROOM_JOIN__,
          audio: [...document.querySelectorAll('audio')].map(audio => ({
            paused: audio.paused,
            muted: audio.muted,
            volume: audio.volume,
            currentTime: audio.currentTime,
            readyState: audio.readyState,
            tracks: (audio.srcObject instanceof MediaStream ? audio.srcObject.getAudioTracks() : []).map(track => ({
              enabled: track.enabled,
              muted: track.muted,
              readyState: track.readyState
            }))
          }))
        }));
      await testInfo.attach('nearby-audio-state', {
        body: JSON.stringify({ host: await inspectAudio(host), guest: await inspectAudio(guest) }),
        contentType: 'application/json'
      });
      throw error;
    } finally {
      await meter.evaluate(probe => probe.dispose());
      await meter.dispose();
    }
    expect(packets.join('\n')).not.toMatch(/latitude|longitude|accuracy|0\.392|9\.454|wallet|areaCells/);
    expect(await guest.evaluate(() => JSON.stringify([Object.values(localStorage), Object.values(sessionStorage)]))).not.toMatch(/n2:|0\.395|9\.454/);
    await host.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText('Nearby');
  } finally {
    await Promise.allSettled([hostContext.close(), guestContext.close()]);
  }
});

test('visibility and range live in a dismissible sheet; a draft never publishes', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(fix);
  await page.goto('/?e2eRoom=protected-authorized&e2eSync=on&e2eAutoplay=on');
  const publications: string[] = [];
  page.on('websocket', socket =>
    socket.on('framesent', frame => {
      if (String(frame.payload).includes('nearby:publish')) publications.push(String(frame.payload));
    })
  );
  await page.getByRole('button', { name: 'Open a room' }).click();
  await expect(page.getByRole('radio', { name: 'Link only', exact: true })).toBeChecked();
  await page.getByRole('radio', { name: 'Nearby', exact: true }).check();
  await page.getByRole('slider', { name: 'Visibility range' }).fill('17');
  expect(publications).toEqual([]);
  await page.getByRole('button', { name: `Select ${title}` }).click();
  await page.getByLabel('Your name or nickname').fill('Visible host');
  await page.getByRole('button', { name: 'Open the room' }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z2-9]{6}/);
  await page.getByRole('tab', { name: /People/ }).click();
  const panel = page.getByRole('region', { name: 'Room visibility' });
  await expect(panel).toContainText('Visible nearby · about 17 km');
  await panel.getByRole('button').click();
  const sheet = page.getByRole('dialog', { name: 'Who can find this room?' });
  await sheet.getByRole('radio', { name: 'Everyone', exact: true }).check();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect(panel).toContainText('Nearby · 17 km');
  await expect(panel.getByRole('button')).toBeFocused();
  await panel.getByRole('button').click();
  await sheet.getByRole('radio', { name: 'Everyone', exact: true }).check();
  expect((await new AxeBuilder({ page }).include('.discovery-sheet').analyze()).violations).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath('visibility-sheet.png'), fullPage: true });
  await sheet.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(panel).toContainText('Visible worldwide');
  await editVisibility(page, 'Link only');
  await expect(panel).toContainText('no longer visible worldwide');
});

test('worldwide rooms can be inspected and joined while the nearby fix is still pending', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await openHost(hostContext, 'Everyone');
    const guest = await guestContext.newPage();
    await guest.addInitScript(() => {
      Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'granted' }) } });
      Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: () => 1, clearWatch: () => {} } });
    });
    await guest.goto('/?e2eRoom=listener');
    const radar = await rooms(guest);
    await expect(radar).toContainText('Finding your approximate area');
    await expect(radar.getByRole('heading', { name: title }).first()).toBeVisible();
    await expect(radar.locator('.discovery-distance')).toHaveText('Worldwide');
    await guest.screenshot({ path: testInfo.outputPath('worldwide-during-location.png'), fullPage: true });
    await radar.getByRole('button', { name: /^Inspect / }).click();
    await guest.getByRole('dialog', { name: title }).getByRole('button', { name: 'Join', exact: true }).click();
    await guest.getByLabel('Your name or nickname').fill('World guest');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('worldwide discovery resumes after a fast reconnect without another click', async ({ page }) => {
  let closeConnection: (() => Promise<void>) | undefined;
  let connections = 0;
  let searches = 0;
  let websocketActive = false;
  await page.routeWebSocket('ws://127.0.0.1:8789/**', route => {
    connections++;
    const server = route.connectToServer();
    route.onMessage(message => {
      // Engine.IO packet 5 commits the upgrade from polling to WebSocket.
      if (String(message) === '5') websocketActive = true;
      if (String(message).includes('nearby:search') && String(message).includes('worldwide')) searches++;
      server.send(message);
    });
    closeConnection = () => route.close();
  });
  page.on('request', request => {
    const body = request.postData();
    if (body?.includes('nearby:search') && body.includes('worldwide')) searches++;
  });
  page.on('websocket', socket =>
    socket.on('framesent', frame => {
      if (String(frame.payload).includes('nearby:search') && String(frame.payload).includes('worldwide')) searches++;
    })
  );
  await page.goto('/?e2eRoom=listener');
  await rooms(page);
  await expect.poll(() => searches).toBeGreaterThan(0);
  // Automatic app-entry search can finish while the upgrade is still probing.
  // Closing that candidate would leave the active polling connection intact.
  await expect.poll(() => websocketActive).toBe(true);
  const before = searches;
  await closeConnection!();
  await expect.poll(() => connections, { timeout: 5000 }).toBeGreaterThan(1);
  await expect.poll(() => searches, { timeout: 16_000 }).toBeGreaterThan(before);
});

test('Lagon radar sweep runs continuously and respects system accessibility settings', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(fix);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/?e2eRoom=listener');
  // A cold page load can outlive the 30-second freshness window for a location fix.
  await context.setGeolocation(fix);
  const radar = await rooms(page);
  const sky = radar.getByTestId('room-galaxy');
  const sweep = sky.locator('.radar-sweep');
  await expect(radar.getByRole('checkbox', { name: 'Animate sweep', includeHidden: true })).toHaveCount(0);
  await expect(sweep).toHaveCSS('animation-name', 'radar-turn');
  await expect(sweep).toHaveCSS('animation-iteration-count', 'infinite');
  await expect(sweep).toHaveCSS('animation-duration', '24s');
  await expect(sky.locator('.radar-logo')).toHaveCSS('pointer-events', 'none');
  await expect(sweep).toHaveCSS('animation-play-state', 'running');
  const transform = () => sweep.evaluate(element => getComputedStyle(element).transform);
  const start = await transform();
  await expect.poll(transform).not.toBe(start);
  await expect(sky).toHaveAttribute('data-scanning', 'false');
  await expect(sky).toHaveAttribute('data-live', 'true');
  await expect(sweep).toHaveCSS('animation-play-state', 'running');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(sweep).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(sweep).toHaveCSS('animation-name', 'radar-turn');
  await expect(sky).toHaveAttribute('data-live', 'true');
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(sweep).toBeHidden();
  await expect(sky.locator('.brand-mark')).toBeVisible();
  await page.emulateMedia({ forcedColors: 'none' });
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await rooms(page);
  await expect(sky).toHaveAttribute('data-live', 'true');
  await expect(sweep).toHaveCSS('animation-name', 'radar-turn');
  await expect(sweep).toHaveCSS('animation-play-state', 'running');
});

test('classic radar sweep follows the system motion preference', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation(fix);
  await page.goto('/?e2eRoom=listener&ui=classic');
  const radar = await rooms(page);
  await expect(radar.getByRole('checkbox', { name: 'Animate sweep' })).toHaveCount(0);
  await expect(radar.locator('.radar-sweep')).toHaveCSS('animation-name', 'radar-turn');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(radar.locator('.radar-sweep')).toHaveCSS('animation-name', 'none');
});

test('cover galaxies show exact live people and distinguish my room from an identical track next door', async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const hostContext = await browser.newContext({ permissions: ['geolocation'], geolocation: fix });
  const otherContext = await browser.newContext({ permissions: ['geolocation'], geolocation: fix });
  const guestContext = await browser.newContext({ permissions: ['geolocation'], geolocation: fix });
  try {
    const host = await openHost(hostContext, 'Everyone');
    const hostRoomCode = (await host.getByTestId('room-code').textContent())!;
    await openHost(otherContext, 'Everyone');
    const guest = await guestContext.newPage();
    await guest.goto('/?e2eRoom=listener');
    await expect(guest.locator('.home-room-card:enabled')).toHaveCount(2);
    await guest.getByRole('button', { name: 'All rooms', exact: true }).click();
    await guest.getByRole('button', { name: 'Join by link', exact: true }).click();
    await guest.getByLabel('Room code or link').fill(hostRoomCode);
    await guest.getByRole('button', { name: 'Join', exact: true }).first().click();
    await guest.getByLabel('Your name or nickname').fill('Orbit listener');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    const radar = await rooms(host);
    // Exercise pointer crossing, not CSS-driven auto-scroll. A smooth scroll
    // during locator.hover can move the open popup away from the real pointer.
    // Keep radar/presence animations enabled; only page scrolling is immediate.
    await host.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
    await host.setViewportSize({ width: 1440, height: 1000 });
    const own = radar.locator('.radar-room-dot[data-own="true"]');
    const other = radar.locator('.radar-room-dot[data-own="false"]');
    await expect(own).toContainText('Your room', { timeout: 25_000 });
    await expect(own).toContainText('2 listening');
    await expect(other).toHaveCount(1);
    await expect(other).toContainText('1 listening');
    await expect(own.locator('.radar-room-orbit i')).toHaveCount(2);
    await expect(other.locator('.radar-room-orbit i')).toHaveCount(1);
    await expect.poll(async () => (await planetVisuals(own)).size > (await planetVisuals(other)).size).toBe(true);
    await expect.poll(async () => (await planetVisuals(own)).glow > (await planetVisuals(other)).glow).toBe(true);
    await expect(own.locator('.radar-room-core img')).toBeVisible();
    await radar.getByTestId('room-galaxy').scrollIntoViewIfNeeded();
    await expect(own.locator('.radar-room-artist')).toBeVisible();
    await expect(own.getByRole('tooltip', { includeHidden: true })).toBeHidden();
    await expect(own).toHaveAccessibleDescription(/Radar host.*2 listening.*Worldwide/);
    // Leave room for the popup before moving the pointer. Otherwise hover's
    // automatic scroll can move the marker away from the pointer and dismiss
    // the popup before the second hover action reaches its metadata.
    await own.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
    await own.hover();
    const details = own.getByRole('tooltip');
    await expect(details).toContainText('2 listening');
    await expect(own.locator('.radar-room-host .lucide-globe')).toBeVisible();
    await details.hover({ timeout: 10_000 });
    await expect(details).toBeVisible();
    await host.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await radar.getByRole('heading', { name: 'Room galaxy' }).hover();
    await host.keyboard.press('Tab');
    await own.focus();
    await expect(details).toBeVisible();
    await radar.locator('.radar-stage').screenshot({ path: testInfo.outputPath('cover-galaxy-details.png') });
    await host.keyboard.press('Escape');
    await expect(details).toBeHidden();
    await expect(own).toBeFocused();
    await radar.getByRole('button', { name: 'Search settings' }).focus();
    // The center uses exactly the same mark geometry as the top-bar logo.
    const orbitShapes = (selector: string) => host.locator(selector).evaluate(element => element.innerHTML);
    expect(await orbitShapes('.radar-logo .brand-mark-orbit')).toBe(await orbitShapes('.topbar .brand-mark-orbit'));
    expect((await new AxeBuilder({ page: host }).include('.room-radar').analyze()).violations).toEqual([]);
    await host.screenshot({ path: testInfo.outputPath('cover-galaxy-desktop.png'), fullPage: true });
    await host.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await planetVisuals(own)).size > (await planetVisuals(other)).size).toBe(true);
    await host.screenshot({ path: testInfo.outputPath('cover-galaxy-mobile.png'), fullPage: true });
    expect(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await own.click();
    const preview = host.getByRole('dialog', { name: title });
    await expect(preview).toContainText('Hosted by you · Radar host');
    await expect(preview).toContainText('2 listening');
    await preview.getByRole('button', { name: 'Back to your room', exact: true }).click();
    await expect(host.getByTestId('room-code')).toHaveText(hostRoomCode);
    await guestContext.close();
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    await rooms(host);
    // A real departure dims/shrinks the same planet on the next discovery read.
    await expect(own).toContainText('1 listening', { timeout: 35_000 });
    await expect.poll(async () => (await planetVisuals(own)).size).toBe((await planetVisuals(other)).size);
    await expect.poll(async () => (await planetVisuals(own)).glow).toBe((await planetVisuals(other)).glow);
  } finally {
    try {
      // A tab close now means reconnectable disconnect. Explicitly close these
      // rooms so grace-period invitations cannot contaminate the next case.
      for (const context of [hostContext, otherContext]) {
        const page = context.pages()[0];
        if (!page) continue;
        await page.keyboard.press('Escape');
        const dock = page.getByRole('button', { name: 'Room live', exact: true });
        if (await dock.isVisible()) await dock.click();
        const close = page.getByRole('button', { name: 'Close room', exact: true });
        if (!(await close.isVisible())) continue;
        await close.click();
        const confirm = page.getByRole('button', { name: 'Close room and stop', exact: true });
        await expect.poll(async () => !(await page.getByTestId('room-code').count()) || (await confirm.isVisible())).toBe(true);
        if (await confirm.isVisible()) await confirm.click();
        await expect(page.getByTestId('room-code')).toHaveCount(0);
      }
    } finally {
      await Promise.allSettled([hostContext.close(), otherContext.close(), guestContext.close()]);
    }
  }
});

test('room identity and reversible Hide update live without another scan', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const observerContext = await browser.newContext({ permissions: ['geolocation'], geolocation: fix });
  try {
    const host = await openHost(hostContext, 'Everyone');
    const observer = await observerContext.newPage();
    await observer.goto('/?e2eRoom=listener');
    const radar = await rooms(observer);
    await expect(radar.getByRole('heading', { name: title }).first()).toBeVisible();
    await host.getByRole('button', { name: /Who can find this room/ }).click();
    const settings = host.getByRole('dialog', { name: 'Who can find this room?' });
    await settings.getByText('Room name and invitation', { exact: true }).click();
    await settings.getByLabel('Room name (optional)', { exact: true }).fill('Escale à Libreville');
    await settings.getByLabel('A short invitation (optional)', { exact: true }).fill('Découvertes et discussion');
    await settings.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toBeVisible({ timeout: 3000 });
    await expect(radar.getByRole('combobox', { name: 'Room view' }).locator('option')).toHaveText(['Radar', 'Cards', 'List']);
    const views = radar.getByRole('combobox', { name: 'Room view' });
    await views.selectOption('cards');
    const filters = radar.getByRole('group', { name: 'Filter rooms' });
    await filters.getByRole('button', { name: 'Nearby' }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toHaveCount(0);
    await filters.getByRole('button', { name: 'Worldwide' }).click();
    await expect(radar.locator('[data-view="cards"]')).toContainText('Escale à Libreville');
    await observer.screenshot({ path: info.outputPath('room-cards.png') });
    await filters.getByRole('button', { name: 'All' }).click();
    await views.selectOption('radar');
    const dot = radar.getByRole('button', { name: /Inspect Escale à Libreville/ });
    await dot.hover();
    const details = radar.getByRole('tooltip');
    await expect(details).toContainText('Découvertes et discussion');
    await expect(details).toContainText('Host: Radar host');
    await observer.screenshot({ path: info.outputPath('room-hover-desktop.png'), fullPage: true, animations: 'disabled' });
    await radar.getByRole('button', { name: 'Escale à Libreville', exact: true }).click();
    await expect(observer.getByRole('dialog')).toContainText('Hosted by Radar host');
    await expect(observer.getByRole('dialog')).toContainText('Découvertes et discussion');
    await observer.screenshot({ path: info.outputPath('room-preview-desktop.png'), animations: 'disabled' });
    await observer.setViewportSize({ width: 390, height: 844 });
    await observer.screenshot({ path: info.outputPath('room-preview-mobile.png'), animations: 'disabled' });
    await observer.keyboard.press('Escape');
    await radar
      .locator('.nearby-room')
      .filter({ has: observer.getByRole('heading', { name: 'Escale à Libreville' }) })
      .getByLabel(`Options for ${title}`)
      .click();
    await radar.getByRole('button', { name: 'Hide', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toHaveCount(0);
    await observer.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(observer.locator('.listen-home')).not.toContainText('Escale à Libreville');
    await rooms(observer);
    await radar.getByRole('button', { name: 'Hidden rooms (1)' }).click();
    await observer.getByRole('button', { name: 'Show again', exact: true }).click();
    await observer.keyboard.press('Escape');
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toBeVisible();
    await observer.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(observer.locator('.lagon-hero h1')).toHaveText('Escale à Libreville');
    await expect(observer.locator('.lagon-hero')).toContainText('Découvertes et discussion');
    const card = observer.locator('.home-room-card').filter({ hasText: 'Escale à Libreville' });
    await expect(card).toBeEnabled();
    await observer.setViewportSize({ width: 1440, height: 900 });
    await card.hover();
    await expect(card.locator('.home-room-enter')).toHaveCSS('opacity', '1');
    await expect(card.locator('.home-room-art img')).toHaveCSS('transform', /matrix\(1\.055,/);
    await observer.screenshot({ path: info.outputPath('live-hover.png') });
    await observer.getByRole('button', { name: 'All rooms', exact: true }).click();
    await host.getByRole('button', { name: 'Close room', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toBeVisible();
    await host.getByRole('button', { name: 'Close room and stop', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toHaveCount(0, { timeout: 3000 });
  } finally {
    await Promise.allSettled([hostContext.close(), observerContext.close()]);
  }
});

test('Lagon home follows Worldwide visibility and joins from a live card without opening the radar', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await openHost(hostContext);
    const guest = await guestContext.newPage();
    await guest.goto('/?e2eRoom=listener');
    const live = guest.getByRole('region', { name: 'Live rooms' });
    const hero = guest.locator('.lagon-hero');
    const card = live.getByRole('button', { name: /Join .*Soleil de minuit .*Radar host .*1 listening/ });
    await expect(hero).toContainText('Listen together.');
    const credit = hero.getByRole('button', { name: /Toile · Le fil/ });
    await expect(credit).toBeVisible();
    const createAction = await hero.getByRole('button', { name: 'Open a room', exact: true }).elementHandle();
    await expect(card).toHaveCount(0);
    await credit.click();
    await editVisibility(host, 'Everyone', 'Soleil de minuit');
    await expect(hero.locator('h1')).toHaveText('Soleil de minuit');
    await guest.getByRole('dialog', { name: 'Le fil' }).getByRole('button', { name: 'Back' }).click();
    await expect(card).toBeVisible();
    await expect(credit).toHaveCount(0);
    await expect(hero.locator('.lagon-now')).toContainText(title);
    await expect(hero.getByRole('button', { name: 'Join the room' })).toBeEnabled();
    // A click begun on the create button cannot be delivered to a join button
    // reused at the same DOM position when the discovery result arrives.
    expect(await createAction.evaluate(button => button.isConnected)).toBe(false);
    expect((await new AxeBuilder({ page: guest }).include('.lagon-hero').include('.live-section').analyze()).violations).toEqual([]);
    await guest.evaluate(() => document.fonts.ready);
    for (const width of [1440, 390, 320]) {
      await guest.setViewportSize({ width, height: 844 });
      await expect(guest.locator('html')).toHaveJSProperty('scrollWidth', width);
      expect((await live.boundingBox())!.y).toBeLessThan((await guest.locator('.catalogue-section').boundingBox())!.y);
      await guest.screenshot({ path: info.outputPath(`live-${width}.png`), animations: 'disabled' });
    }
    await guest.getByRole('button', { name: 'Search music' }).click();
    const search = guest.getByRole('searchbox', { name: 'Find a room, track or artist' });
    await expect(search).toBeFocused();
    await search.fill('Soleil');
    await expect(guest.getByRole('dialog').getByRole('button', { name: /Soleil de minuit/ })).toBeVisible();
    await guest.keyboard.press('Escape');
    await editVisibility(host, 'Link only');
    await expect(card).toHaveCount(0);
    await expect(guest.locator('.listen-home')).not.toContainText('Soleil de minuit');
    await expect(credit).toBeVisible();
    await editVisibility(host, 'Everyone');
    await card.click();
    await guest.getByLabel('Your name or nickname').fill('Home guest');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(0);
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});

test('Lagon keeps other invitations visible while listening and requires an explicit switch', async ({ browser }, info) => {
  test.setTimeout(80000);
  const contexts = await Promise.all([0, 1, 2].map(i => browser.newContext({ hasTouch: i === 0 })));
  try {
    const host = await openHost(contexts[0]);
    const second = await openHost(contexts[1]);
    const third = await openHost(contexts[2]);
    await editVisibility(host, 'Everyone', 'Original');
    await editVisibility(second, 'Everyone', 'Lagoon');
    await editVisibility(third, 'Everyone', 'Fjord');
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    const strip = host.locator('.home-room-strip');
    await expect(strip.getByRole('button')).toHaveCount(2, { timeout: 15000 });
    await expect(strip).not.toContainText('Original');
    await host.getByRole('button', { name: 'Search music' }).click();
    await host.getByRole('searchbox', { name: 'Find a room, track or artist' }).fill('E2E Public');
    await host
      .getByRole('dialog')
      .getByRole('button', { name: /E2E Public Room Track/ })
      .click();
    await expect(host.getByRole('dialog').getByRole('button', { name: 'Play in your room' })).toBeVisible();
    await host.keyboard.press('Escape');
    await expect(host.locator('.player-dock-title')).toHaveText(title);
    await rooms(host);
    await host.getByRole('button', { name: 'Join by link' }).click();
    await host.getByLabel('Room code or link').fill('bad');
    await host.getByRole('dialog').getByRole('button', { name: 'Join', exact: true }).click();
    await expect(host.getByRole('alert')).toContainText('six-character');
    await host.keyboard.press('Escape');
    await host.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(strip.getByRole('button')).toHaveCount(2);
    const hero = host.locator('.lagon-hero');
    const first = await hero.locator('h1').innerText();
    await hero.getByRole('button', { name: 'Next room' }).click();
    await expect(hero.locator('h1')).not.toHaveText(first);
    await hero.getByRole('button', { name: 'Resume slideshow' }).tap();
    await expect(hero.locator('h1')).toHaveText(first, { timeout: 13000 });
    await host.emulateMedia({ reducedMotion: 'reduce' });
    await expect(hero.getByRole('button', { name: 'Pause slideshow' })).toHaveCount(0);
    await host.setViewportSize({ width: 320, height: 800 });
    await expect(host.locator('html')).toHaveJSProperty('scrollWidth', 320);
    await host.screenshot({ path: info.outputPath('switch.png') });
    await hero.getByRole('button', { name: 'Switch rooms' }).click();
    await host.getByRole('button', { name: 'Stay in room' }).click();
    await expect(host.getByRole('button', { name: 'Resume room view' })).toBeVisible();
    await strip.getByRole('button', { name: /Fjord/ }).click();
    await editVisibility(third, 'Link only');
    await expect(host.getByRole('button', { name: 'Close and join' })).toBeDisabled();
    await host.getByRole('button', { name: 'Stay in room' }).click();
    await expect(hero.getByRole('button', { name: 'Next room' })).toHaveCount(0);
    await strip.getByRole('button', { name: /Lagoon/ }).click();
    await host.getByRole('button', { name: 'Close and join' }).click();
    await expect(host.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
    await editVisibility(third, 'Everyone', 'Fjord');
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    await strip.getByRole('button', { name: /Fjord/ }).click();
    await host.getByRole('button', { name: 'Leave and join' }).click();
    await expect(host.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
