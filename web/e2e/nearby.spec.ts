import { expect, test, type Page, type BrowserContext, type Locator } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const fix = { latitude: 0.392, longitude: 9.454, accuracy: 100 };
const title = 'E2E Protected Room Track';
async function openHost(context: BrowserContext, visibility?: 'Nearby' | 'Everyone') {
  return startHosting(await context.newPage(), visibility, 'synthetic');
}

async function startHosting(host: Page, visibility: 'Nearby' | 'Everyone' | undefined, capture: 'synthetic' | 'web-audio') {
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
  if (name) {
    await host.getByRole('button', { name: 'Edit room', exact: true }).click();
    const editor = host.getByRole('dialog', { name: 'Edit room', exact: true });
    await editor.getByLabel('Room name (optional)', { exact: true }).fill(name);
    const save = editor.getByRole('button', { name: 'Save changes', exact: true });
    if (await save.isEnabled()) await save.click();
    else await editor.getByRole('button', { name: 'Close room editor' }).click();
    await expect(editor).toHaveCount(0);
    await expect(host.locator('.room-header')).toContainText(name);
  }
  await host.getByRole('button', { name: /Who can find this room/ }).click();
  const dialog = host.getByRole('dialog', { name: 'Who can find this room?' });
  await dialog.getByRole('radio', { name: mode, exact: true }).check();
  await expect(dialog.getByLabel('Room name', { exact: false })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
}
async function rooms(page: Page) {
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  return page.getByRole('region', { name: 'Room galaxy', exact: true });
}
async function expectLiveGuestStream(guest: Page) {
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
}

async function planetVisuals(room: Locator) {
  return room.locator('.radar-room-sphere').evaluate(sphere => ({
    size: Number.parseFloat(getComputedStyle(sphere).width),
    glow: Number.parseFloat(getComputedStyle(sphere.querySelector('.radar-room-halo')!).opacity)
  }));
}

test('automatic radar finds a later nearby publication, then joins real guest audio without keys', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const hostContext = await browser.newContext({ geolocation: fix });
  const guestContext = await browser.newContext({
    geolocation: { ...fix, latitude: 0.395 },
    viewport: { width: 390, height: 844 }
  });
  const packets: string[] = [];
  try {
    // Scope the fake location grant to this origin. A permissions allowlist also
    // denies unrelated Chromium defaults and can leave local ICE on a VPN-only
    // route. Neither listener needs to capture a microphone.
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    for (const page of [host, guest]) {
      const cdp = await page.context().newCDPSession(page);
      const {
        targetInfo: { browserContextId }
      } = await cdp.send('Target.getTargetInfo');
      if (!browserContextId || !testInfo.project.use.baseURL) throw new Error('The test needs an isolated Chromium context.');
      await cdp.send('Browser.setPermission', {
        browserContextId,
        permission: { name: 'geolocation' },
        setting: 'granted',
        origin: testInfo.project.use.baseURL
      });
      await page.addInitScript(() => {
        Reflect.set(window, 'askedForMedia', false);
        navigator.mediaDevices.getUserMedia = async () => {
          Reflect.set(window, 'askedForMedia', true);
          throw new Error('Room listening must never request a capture device.');
        };
      });
    }
    // Exercise the ordinary Web Audio capture path, not the near-silent
    // negotiation-only oscillator. The protected source is still synthetic.
    await startHosting(host, undefined, 'web-audio');
    await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText('Link only');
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
    // Even a granted browser must wait for Rooms before acquiring an area.
    await expect.poll(() => packets.some(packet => packet.includes('worldwide'))).toBe(true);
    expect(packets.some(packet => packet.includes('"cell"'))).toBe(false);
    const radar = await rooms(guest);
    await expect.poll(() => packets.some(packet => packet.includes('"cell"'))).toBe(true);
    await expect(radar.getByRole('heading', { name: title })).toHaveCount(0);
    await expect(radar.getByText('Explore a city')).toHaveCount(0);
    await editVisibility(host, 'Nearby');
    await expect(host.getByRole('region', { name: 'Room visibility' })).toContainText('Visible nearby');
    // A scoped push finds the host before the next 15-second refresh.
    await expect(radar.getByRole('heading', { name: title })).toBeVisible({ timeout: 3000 });
    await expect(radar.locator('.discovery-distance')).toHaveText('≈ 0-5 km');
    await guest.getByRole('button', { name: 'Music', exact: true }).click();
    await expect(guest.locator('.lagon-hero')).toContainText('Radar host');
    await expect(guest.locator('.lagon-hero')).toContainText('Nearby');
    await expect(guest.locator('.home-room-card')).toHaveCount(0);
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
    await expectLiveGuestStream(guest);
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
    for (const page of [host, guest]) expect(await page.evaluate(() => Reflect.get(window, 'askedForMedia'))).toBe(false);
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
  // Both rooms are Worldwide. A geolocation-only permission list restricts
  // unrelated Chromium defaults and can remove usable local ICE routes.
  const hostContext = await browser.newContext();
  const otherContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await openHost(hostContext, 'Everyone');
    const hostRoomCode = (await host.getByTestId('room-code').textContent())!;
    await openHost(otherContext, 'Everyone');
    const guest = await guestContext.newPage();
    await guest.goto('/?e2eRoom=listener');
    await expect(guest.locator('.home-room-card:enabled')).toHaveCount(2);
    // Hover applies to the stable strip only when there are multiple invitations.
    const card = guest.locator('.home-room-card').first();
    await card.hover();
    await expect(card.locator('.home-room-enter')).toHaveCSS('opacity', '1');
    await expect(card.locator('.home-room-art img')).toHaveCSS('transform', /matrix\(1\.055,/);
    await guest.screenshot({ path: testInfo.outputPath('live-hover.png') });
    await guest.getByRole('button', { name: 'All rooms', exact: true }).click();
    await guest.getByRole('button', { name: 'Join by link', exact: true }).click();
    await guest.getByLabel('Room code or link').fill(hostRoomCode);
    await guest.getByRole('button', { name: 'Join', exact: true }).first().click();
    await guest.getByLabel('Your name or nickname').fill('Orbit listener');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectLiveGuestStream(guest);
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
    await host.getByRole('button', { name: /Room name and description/ }).click();
    const settings = host.getByRole('dialog', { name: 'Edit room', exact: true });
    await expect(settings.getByRole('radio')).toHaveCount(0);
    await expect(settings.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    await settings.getByLabel('Room name (optional)', { exact: true }).fill('Escale à Libreville');
    await settings.getByLabel('Description (optional)', { exact: true }).fill('Découvertes et discussion');
    await settings.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(host.getByRole('button', { name: /Room name and description/ })).toContainText('Escale à Libreville');
    await expect(host.getByRole('button', { name: /Who can find this room/ })).toContainText('Worldwide');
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
    await expect(observer.locator('.home-room-card')).toHaveCount(0);
    await expect(observer.getByRole('button', { name: 'Join the room' })).toHaveAccessibleDescription('Escale à Libreville');
    await observer.setViewportSize({ width: 1440, height: 900 });
    await observer.getByRole('button', { name: 'All rooms', exact: true }).click();
    await host.getByRole('button', { name: 'Close room', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toBeVisible();
    await host.getByRole('button', { name: 'Close room and stop', exact: true }).click();
    await expect(radar.getByRole('heading', { name: 'Escale à Libreville' })).toHaveCount(0, { timeout: 3000 });
  } finally {
    await Promise.allSettled([hostContext.close(), observerContext.close()]);
  }
});

test('Lagon shows the only Worldwide invitation once and joins without opening the radar', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await openHost(hostContext);
    const guest = await guestContext.newPage();
    await guest.goto('/?e2eRoom=listener');
    const live = guest.getByRole('region', { name: 'Live rooms' });
    const hero = guest.locator('.lagon-hero');
    const card = live.getByRole('button', { name: 'Join the room', exact: true });
    await expect(hero).toContainText('Listen together.');
    const credit = hero.getByRole('button', { name: /Toile · Le fil/ });
    await expect(credit).toBeVisible();
    const createAction = await hero.getByRole('button', { name: 'Open a room', exact: true }).elementHandle();
    await expect(card).toHaveCount(0);
    await credit.click();
    await editVisibility(host, 'Everyone', 'Soleil de minuit');
    await expect(hero.locator('h1')).toHaveText('Soleil de minuit');
    await guest.getByRole('dialog', { name: 'Le fil' }).getByRole('button', { name: 'Back' }).click();
    // The invitation replaced the artwork. Return to its title without joining the room.
    await expect(hero.getByRole('heading', { name: 'Soleil de minuit' })).toBeFocused();
    await expect(card).toBeVisible();
    await expect(card).toHaveAccessibleDescription('Soleil de minuit');
    await expect(live).toContainText('Radar host');
    await expect(live).toContainText('1 listening');
    await expect(guest.locator('.home-room-card')).toHaveCount(0);
    await expect(guest.getByRole('button', { name: 'All rooms', exact: true })).toHaveCount(1);
    await expect(credit).toHaveCount(0);
    await expect(hero.locator('.lagon-now')).toContainText(title);
    await expect(hero.getByRole('button', { name: 'Join the room' })).toBeEnabled();
    // A click begun on the create button cannot be delivered to a join button
    // reused at the same DOM position when the discovery result arrives.
    expect(await createAction.evaluate(button => button.isConnected)).toBe(false);
    expect((await new AxeBuilder({ page: guest }).include('.listen-home').analyze()).violations).toEqual([]);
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

test('keyboard focus pauses discovery and a withdrawn press cannot join another host', async ({ browser }) => {
  test.setTimeout(60000);
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  try {
    const first = await openHost(contexts[0]);
    const second = await openHost(contexts[1]);
    await editVisibility(first, 'Everyone', 'River');
    const page = await contexts[2].newPage();
    await page.goto('/?e2eRoom=listener');
    const hero = page.locator('.lagon-hero');
    const join = hero.getByRole('button', { name: 'Join the room', exact: true });
    await expect(join).toBeEnabled();
    await page.keyboard.press('Tab');
    await join.focus();
    await expect(join).toBeFocused();
    await expect(join).toHaveAccessibleDescription('River');

    // A touch can synthesize a fresh click at lift-off, even on a new DOM
    // button. Keep a second context pressed through the same two changes.
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    contexts.push(phone);
    const mobile = await phone.newPage();
    await mobile.goto('/?e2eRoom=listener');
    const mobileJoin = mobile.getByRole('button', { name: 'Join the room', exact: true });
    await expect(mobileJoin).toHaveAccessibleDescription('River');
    const touch = await phone.newCDPSession(mobile);
    const target = (await mobileJoin.boundingBox())!;
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: target.x + 40, y: target.y + 22 }] });

    await editVisibility(second, 'Everyone', 'Ocean');
    await expect(mobile.getByRole('button', { name: 'Resume slideshow' })).toBeVisible();
    await expect(hero.getByRole('button', { name: 'Resume slideshow' })).toBeVisible();
    const title = hero.getByRole('heading', { level: 1 });
    const original = await title.innerText();
    await page.waitForTimeout(9000); // Real rotation interval is 8.5 seconds.
    await expect(title).toHaveText(original);
    await expect(mobileJoin).toHaveAccessibleDescription('River');
    await expect(join).toBeFocused();
    const pressed = await join.elementHandle();
    const bounds = (await join.boundingBox())!;
    await page.mouse.move(bounds.x + 20, bounds.y + 20);
    await page.mouse.down();
    await editVisibility(original === 'River' ? first : second, 'Link only');
    await expect(title).not.toHaveText(original);
    expect(await pressed.evaluate(el => el.isConnected)).toBe(false);
    await expect(mobileJoin).toHaveAccessibleDescription('Ocean');
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.mouse.up();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByTestId('room-code')).toHaveCount(0);
    await expect(join).toBeEnabled();
    await join.click();
    await expect(page.getByLabel('Your name or nickname')).toBeVisible();
    await expect(mobile.getByRole('dialog')).toHaveCount(0);
    await expect(mobile.getByTestId('room-code')).toHaveCount(0);
    await mobileJoin.tap();
    await expect(mobile.getByLabel('Your name or nickname')).toBeVisible();
  } finally {
    await Promise.allSettled(contexts.map(c => c.close()));
  }
});

test('Lagon keeps other invitations visible while listening and requires an explicit switch', async ({ browser }, info) => {
  test.setTimeout(80000);
  const contexts = await Promise.all([0, 1, 2, 3].map(i => browser.newContext({ hasTouch: i === 0 })));
  try {
    const host = await openHost(contexts[0]);
    const second = await openHost(contexts[1]);
    const third = await openHost(contexts[2]);
    await editVisibility(host, 'Everyone', 'Original');
    await editVisibility(second, 'Everyone', 'Lagoon');
    await editVisibility(third, 'Everyone', 'Fjord');
    const originalCode = (await host.getByTestId('room-code').textContent())!;
    const listener = await contexts[3].newPage();
    await listener.goto('/?e2eRoom=listener#/rooms/' + originalCode);
    await listener.getByLabel('Your name or nickname').fill('Quiet listener');
    await listener.getByRole('button', { name: 'Join and listen' }).click();
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
    const media = listener.locator('audio.native-player-source').nth(1);
    await expect.poll(() => media.evaluate(a => (a as HTMLAudioElement).currentTime)).toBeGreaterThan(0);
    await media.evaluate(el => {
      const audio = el as HTMLAudioElement;
      const start = audio.currentTime;
      const source = audio.srcObject;
      const events: string[] = [];
      for (const event of ['pause', 'emptied', 'ended', 'abort']) audio.addEventListener(event, () => events.push(event));
      Reflect.set(window, 'stillListening', () => ({
        source: source === audio.srcObject,
        same: audio === document.querySelectorAll('audio.native-player-source')[1],
        advancing: audio.currentTime > start && !audio.paused,
        events
      }));
    });
    await host.locator('#room-tab-chat').click();
    await host.getByLabel('Message the room').fill('Wait for this chorus');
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
    await expect(hero.locator('h1')).toHaveText(title);
    const invitation = hero.locator('#invitation-title');
    const first = await invitation.innerText();
    await hero.getByRole('button', { name: 'Next room' }).click();
    await expect(invitation).not.toHaveText(first);
    await expect(hero.locator('h1')).toHaveText(title);
    const progress = hero.locator('.room-sequence i');
    await expect(hero.locator('.room-sequence > span')).toHaveCount(2);
    await expect(progress).toHaveCSS('animation-play-state', 'paused');
    await hero.getByRole('button', { name: 'Resume slideshow' }).click();
    await expect(progress).toHaveCSS('animation-play-state', 'running');
    await expect.poll(() => progress.evaluate(el => el.getAnimations()[0]?.currentTime ?? 0)).toBeGreaterThan(80);
    await expect(invitation).toHaveText(first, { timeout: 13000 });
    await host.emulateMedia({ reducedMotion: 'reduce' });
    await expect(hero.getByRole('button', { name: 'Pause slideshow' })).toHaveCount(0);
    await expect(progress).toHaveCount(0);
    await expect(hero.locator('.room-sequence [data-state=current]')).toHaveCount(1);
    // A viewport update can precede the first layout with the new media
    // queries. Check the rendered title and its actual control, including
    // when a single remaining invitation replaces the slideshow.
    const expectTrackSpace = async (control: Locator) => {
      const label = hero.locator('.lagon-now strong');
      await expect(label).toHaveText(title);
      await expect(control).toBeVisible();
      await expect.poll(() => label.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(110);
      const music = await hero.locator('.lagon-now').boundingBox();
      const buttons = await control.boundingBox();
      if (!music || !buttons) throw new Error('The invitation must show both the track and its controls.');
      expect(music.y >= buttons.y + buttons.height || music.x + music.width <= buttons.x).toBe(true);
    };
    const navigation = hero.getByRole('group', { name: 'Live room slideshow' });
    const largeType = await host.addStyleTag({ content: 'html { font-size: 125% !important; }' });
    await host.setViewportSize({ width: 961, height: 800 });
    await expect(host.locator('html')).toHaveJSProperty('scrollWidth', 961);
    await expectTrackSpace(navigation);
    await host.setViewportSize({ width: 320, height: 800 });
    await expect(host.locator('html')).toHaveJSProperty('scrollWidth', 320);
    await expectTrackSpace(navigation);
    const switchRooms = hero.getByRole('button', { name: 'Switch rooms' });
    await navigation.getByRole('button', { name: 'Next room' }).focus();
    await host.keyboard.press('Tab');
    await expect(switchRooms).toBeFocused();
    await expect
      .poll(() => switchRooms.evaluate(el => document.querySelector('.player-dock')!.getBoundingClientRect().top - el.getBoundingClientRect().bottom))
      .toBeGreaterThanOrEqual(0);
    await largeType.evaluate(el => el.remove());
    await expect(host.getByRole('button', { name: 'Dismiss Room updated' })).toHaveCount(0);
    await expectTrackSpace(navigation);
    await host.screenshot({ path: info.outputPath('switch.png') });
    await host.keyboard.press('Enter');
    await host.getByRole('button', { name: 'Stay in room' }).click();
    await expect(switchRooms).toBeFocused();
    const resume = host.getByRole('button', { name: 'Resume room view' });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect(host.getByTestId('room-code')).toHaveText(originalCode);
    await expect(host.getByLabel('Message the room')).toHaveValue('Wait for this chorus');
    await expect(host.locator('.room-header-meta')).toContainText('2 here');
    await expect(listener.getByTestId('room-code')).toHaveText(originalCode);
    expect(await listener.evaluate(() => Reflect.get(window, 'stillListening')())).toEqual({ source: true, same: true, advancing: true, events: [] });
    await expect(listener.getByRole('log')).not.toContainText('Wait for this chorus');
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    await strip.getByRole('button', { name: /Fjord/ }).click();
    await editVisibility(third, 'Link only');
    await expect(host.getByRole('button', { name: 'Close and join' })).toBeDisabled();
    await host.getByRole('button', { name: 'Stay in room' }).click();
    await expect(hero.getByRole('button', { name: 'Next room' })).toHaveCount(0);
    await expect(invitation).toHaveText('Lagoon');
    await expectTrackSpace(hero.getByRole('button', { name: 'All rooms' }));
    await expect(strip.getByRole('button', { name: /Lagoon/ })).toHaveCount(0);
    await hero.getByRole('button', { name: 'Switch rooms' }).click();
    await host.getByRole('button', { name: 'Close and join' }).click();
    await expect(host.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
    await editVisibility(third, 'Everyone', 'Fjord');
    await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
    await expect(invitation).toHaveText('Fjord');
    await hero.getByRole('button', { name: 'Switch rooms' }).click();
    await host.getByRole('button', { name: 'Leave and join' }).click();
    await expect(host.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20000 });
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

test('a host can share a bounded live preview without presence, audio keys or a room join', async ({ browser }, info) => {
  test.setTimeout(70_000);
  const left = await browser.newContext();
  const right = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  try {
    const host = await openPreviewHost(left);
    const guest = await right.newPage();
    const sent: string[] = [];
    let keyFetches = 0;
    guest.on('request', request => {
      if (/\/api\/tracks\/.*key/.test(new URL(request.url()).pathname)) keyFetches++;
    });
    guest.on('websocket', socket =>
      socket.on('framesent', frame => {
        const event = /\["([a-z:-]+)"/.exec(String(frame.payload))?.[1];
        if (event) sent.push(event);
      })
    );
    await guest.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async () => {
        Reflect.set(window, '__mic', true);
        throw new Error('Never request a microphone');
      };
      // Measure samples from the browser's received track, not a UI state.
      const create = AudioContext.prototype.createMediaStreamSource;
      AudioContext.prototype.createMediaStreamSource = function (stream) {
        const node = create.call(this, stream);
        const meter = this.createAnalyser();
        node.connect(meter);
        const data = new Float32Array(meter.fftSize);
        Reflect.set(window, '__liveSound', () => {
          if (this.state === 'closed' && stream.getAudioTracks()[0].readyState === 'ended') return -1;
          meter.getFloatTimeDomainData(data);
          return Math.sqrt(data.reduce((sum, sample) => sum + sample * sample, 0) / data.length);
        });
        return node;
      };
    });
    const level = () => guest.evaluate(() => Reflect.get(window, '__liveSound')?.() ?? 0);
    await guest.goto('/?e2eRoom=listener');
    const hero = guest.locator('.lagon-hero');
    await expect(hero.locator('.lagon-now')).toContainText(title);
    const preview = hero.getByRole('button', { name: 'Preview room audio' });
    await expect(preview).toHaveCount(0);
    const allow = host.getByRole('checkbox', { name: 'Allow 12-second previews' });
    await expect(allow).not.toBeChecked();
    await allow.check();
    await expect(host.getByText('Live preview available')).toBeVisible();
    await expect(preview).toBeVisible();
    expect(await level()).toBe(0);
    await preview.tap();
    await expect(hero.getByRole('button', { name: 'Stop preview' })).toBeVisible({ timeout: 10_000 });
    await expect.poll(level, { timeout: 8000 }).toBeGreaterThan(0.01);
    await expect(host.getByText('1 previewing now')).toBeVisible();
    await expect(host.locator('.room-header')).toContainText('1 here');
    await expect(guest.getByTestId('room-code')).toHaveCount(0);
    await guest.screenshot({ path: info.outputPath('preview-listening.png') });
    await allow.uncheck();
    await expect.poll(level).toBe(-1);
    await expect(preview).toHaveCount(0);
    // Playback continues for the host. A fresh tap is needed for the new offer.
    await expect(host.locator('audio').first()).toHaveJSProperty('paused', false);
    await allow.check();
    await preview.tap();
    await expect.poll(level, { timeout: 8000 }).toBeGreaterThan(0.01);
    await expect.poll(level, { timeout: 15_000 }).toBe(-1);
    await expect(preview).toBeVisible();
    expect(sent.filter(event => event === 'preview:start')).toHaveLength(2);
    expect(sent).not.toContain('room:join');
    expect(sent).not.toContain('room:turn-capability');
    expect(keyFetches).toBe(0);
    expect(await guest.evaluate(() => [window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0, !!Reflect.get(window, '__mic')])).toEqual([0, false]);
    await preview.tap();
    await expect.poll(level, { timeout: 8000 }).toBeGreaterThan(0.01);
    await hero.getByRole('button', { name: 'Join the room' }).tap();
    await expect.poll(level).toBe(-1);
    await guest.getByLabel('Your name or nickname').fill('Guest after preview');
    await guest.getByRole('button', { name: 'Join room', exact: true }).click();
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(guest.locator('.player-stage .cover')).not.toHaveAttribute('data-track-swipe');
    await expect(guest.getByRole('button', { name: 'Edit room', exact: true })).toHaveCount(0);
    expect(await guest.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests)).toBe(0);
    expect(keyFetches).toBe(0);
  } finally {
    await Promise.all([left.close(), right.close()]);
  }
});

async function openPreviewHost(context: BrowserContext) {
  const page = await startHosting(await context.newPage(), 'Everyone', 'web-audio');
  await expect(page.locator('audio').first()).toHaveJSProperty('paused', false);
  return page;
}

test('a preview pauses a solo track, restores the same source and never follows the listener into the library', async ({ browser }) => {
  const left = await browser.newContext();
  const right = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true });
  try {
    const host = await openPreviewHost(left);
    await host.getByRole('checkbox', { name: 'Allow 12-second previews' }).check();
    const guest = await right.newPage();
    await guest.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on');
    await guest.getByRole('button', { name: /^Play E2E Public Room Track by/ }).tap();
    const solo = guest.locator('audio').first();
    await expect(solo).toHaveJSProperty('paused', false);
    const song = await solo.evaluate(audio => ({ url: audio.currentSrc, time: audio.currentTime }));
    await guest.getByRole('button', { name: 'Back to Music', exact: true }).tap();
    const hero = guest.locator('.lagon-hero');
    const preview = hero.getByRole('button', { name: 'Preview room audio' });
    const stop = hero.getByRole('button', { name: 'Stop preview' });
    await expect(preview).toBeVisible();
    await expect(hero).toContainText('IP address');
    await preview.tap();
    await expect(stop).toBeVisible({ timeout: 10000 });
    await expect(solo).toHaveJSProperty('paused', true);
    await stop.tap();
    await expect(solo).toHaveJSProperty('paused', false);
    await expect(solo).toHaveJSProperty('currentSrc', song.url);
    await preview.tap();
    await expect(stop).toBeVisible({ timeout: 10000 });
    await guest.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(hero).not.toBeInViewport();
    await expect(stop).toHaveCount(0);
    await expect(solo).toHaveJSProperty('paused', false);
    await expect(solo).toHaveJSProperty('currentSrc', song.url);
    expect(await solo.evaluate(audio => audio.currentTime)).toBeGreaterThanOrEqual(song.time);
    await expect(host.getByText('1 previewing now')).toHaveCount(0);
  } finally {
    await Promise.all([left.close(), right.close()]);
  }
});

test('a fresh Product visitor can deny, cancel and retry live preview permissions before any connection', async ({ browser }, info) => {
  const left = await browser.newContext();
  const right = await browser.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true });
  try {
    const host = await openPreviewHost(left);
    await host.getByRole('checkbox', { name: 'Allow 12-second previews' }).check();
    const guest = await right.newPage();
    await guest.addInitScript(() => Object.assign(window, { __HOST_WEBVIEW_MARK__: true }));
    const sent: string[] = [];
    // Product stays on Fetch polling, including when an ICE route is available.
    guest.on('request', request => {
      if (!request.url().includes('/socket.io/')) return;
      for (const event of (request.postData() ?? '').matchAll(/\["((?:preview|room):[a-z-]+)"/g)) sent.push(event[1]);
    });
    await guest.goto('/e2e/fixtures/product-host.html?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eAutoplay=on');
    await guest.getByRole('button', { name: /^Play E2E Public Room Track by/ }).tap();
    const solo = guest.locator('audio').first();
    await expect(solo).toHaveJSProperty('paused', false);
    const song = await solo.evaluate(audio => audio.currentSrc);
    await guest.getByRole('button', { name: 'Back to Music', exact: true }).tap();
    const preview = guest.getByRole('button', { name: 'Preview room audio' });
    const requests = () => guest.evaluate(() => window.identityFixture.roomRequests);
    await expect(preview).toBeVisible();
    // A rejection still needs to be readable when Preview is just above the fixed player.
    const enlarged = await guest.addStyleTag({ content: 'html { font-size: 125% !important }' });
    await guest.evaluate(() => document.fonts.ready);
    expect(await guest.locator('.lagon-now strong').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(110);
    await preview.evaluate(el => {
      const dock = document.querySelector('.player-dock')!.getBoundingClientRect();
      window.scrollBy({ top: el.getBoundingClientRect().bottom - dock.top + 8, behavior: 'instant' });
    });
    expect(await requests()).toEqual([]);
    await preview.tap();
    await expect.poll(requests).toEqual(['WebRtc']);
    const feedback = guest.locator('.lagon-invite').getByRole('status');
    await expect(feedback).toContainText('Allow live audio');
    expect(await feedback.evaluate(el => el.getBoundingClientRect().bottom <= document.querySelector('.player-dock')!.getBoundingClientRect().top)).toBe(true);
    await expect(solo).toHaveJSProperty('paused', false);
    await expect(solo).toHaveJSProperty('currentSrc', song);
    await expect(guest.getByRole('button', { name: 'Join the room' })).toBeEnabled();
    await guest.screenshot({ path: info.outputPath('preview-audio-denied.png') });
    await enlarged.evaluate(el => el.remove());
    await guest.setViewportSize({ width: 390, height: 844 });

    await guest.evaluate(() => (window.identityFixture.roomPermission = 'deny-remote'));
    await preview.tap();
    await expect.poll(requests).toEqual(['WebRtc', 'WebRtc', '127.0.0.1']);
    await expect(feedback).toContainText('Allow the room connection');
    await expect(feedback).not.toContainText('Allow live audio');
    await expect(solo).toHaveJSProperty('paused', false);
    await expect(preview).toBeEnabled();

    await guest.evaluate(() => (window.identityFixture.roomPermission = 'wait'));
    await preview.tap();
    await expect.poll(requests).toHaveLength(4);
    await guest.getByRole('button', { name: 'Cancel preview' }).tap();
    await guest.evaluate(() => window.identityFixture.allowPendingAudio());
    await expect(preview).toBeEnabled();
    await expect(feedback).toBeEmpty();
    await expect(solo).toHaveJSProperty('paused', false);
    expect(sent).not.toContain('preview:start');

    await guest.evaluate(() => (window.identityFixture.roomPermission = 'grant'));
    await preview.tap();
    await expect(guest.getByRole('button', { name: 'Stop preview' })).toBeVisible({ timeout: 10000 });
    expect(await requests()).toEqual(['WebRtc', 'WebRtc', '127.0.0.1', 'WebRtc', 'WebRtc', '127.0.0.1']);
    expect(sent.filter(event => event === 'preview:start')).toHaveLength(1);
    expect(sent).not.toContain('room:join');
    await expect(feedback).toBeEmpty();
    await expect(solo).toHaveJSProperty('paused', true);
    expect(await guest.evaluate(() => [window.identityFixture.locationRequests, window.identityFixture.accountRequests])).toEqual([0, 0]);
    await expect(host.getByText('1 previewing now')).toBeVisible();
    await guest.getByRole('button', { name: 'Stop preview' }).tap();
    await expect(solo).toHaveJSProperty('paused', false);
    await expect(solo).toHaveJSProperty('currentSrc', song);
  } finally {
    await Promise.all([left.close(), right.close()]);
  }
});

test('a refused direct connection leaves an explicit way to join and no pending preview', async ({ browser }) => {
  const left = await browser.newContext();
  const right = await browser.newContext();
  try {
    const host = await openPreviewHost(left);
    await host.getByRole('checkbox', { name: 'Allow 12-second previews' }).check();
    const guest = await right.newPage();
    await guest.goto('/?e2eRoom=listener');
    const hero = guest.locator('.lagon-hero');
    const preview = hero.getByRole('button', { name: 'Preview room audio' });
    await expect(preview).toBeVisible();
    await guest.evaluate(() => {
      Reflect.set(
        window,
        'RTCPeerConnection',
        class {
          constructor() {
            throw new Error('Direct connection blocked');
          }
        }
      );
    });
    await preview.click();
    await expect(guest.getByText('Preview unavailable', { exact: true })).toBeVisible();
    await expect(preview).toBeEnabled();
    await expect(host.getByText('1 previewing now')).toHaveCount(0);
    await hero.getByRole('button', { name: 'Join the room' }).click();
    await expect(guest.getByLabel('Your name or nickname')).toBeVisible();
    await expect(guest.getByTestId('room-code')).toHaveCount(0);
  } finally {
    await Promise.all([left.close(), right.close()]);
  }
});
