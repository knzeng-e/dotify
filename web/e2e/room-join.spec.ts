import type {} from '../src/features/rooms/roomQualityTelemetry';
import type { RoomJoinE2eState } from '../src/e2e/roomJoinMock';
import { installRoomCreditFixture } from './fixtures/roomCredits';
import { writeFile } from 'node:fs/promises';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { installMediaSessionProbe, readMediaSessionProbe } from './fixtures/mediaSessionProbe';
import { test as localIce } from './fixtures/loopback-ice';
import { dragTrack } from './fixtures/dragTrack';
import { withLocalRelay } from './fixtures/isolatedRelay';

// Room-join and host-access playback e2e (Sprint 1, Ticket 07).
//
// Real Socket.IO signaling + real WebRTC negotiation between two browser
// contexts (host + listener), with a synthetic near-silent audio stream and
// loopback-only ICE so the flow is deterministic in CI (see roomJoinMock.ts).
//
// Doctrine under test: only the host satisfies the track access policy; guests
// join via a link with no wallet, no signature, and never receive a content key.

const PROTECTED_TITLE = 'E2E Protected Room Track';
const PUBLIC_TITLE = 'E2E Public Room Track';

test('room release discovery follows the live track without leaving or requesting a guest key', async ({ browser }, testInfo) => {
  test.setTimeout(45_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const host = await hostContext.newPage();
    await installMediaSessionProbe(host);
    await installMediaSessionProbe(guestContext);
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { catalogSequence: true, captureMode: 'web-audio', autoplay: true, sync: true });
    const guest = await joinAsListener(guestContext, roomId, { storedDisplayName: 'Discoverer' });
    // ontrack can attach a playing element before there's a route. Give the
    // normal single reconnect a chance before timing the system controls.
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await expect.poll(async () => (await readMediaSessionProbe(guest)).album).toBe('Dotify');
    await expect.poll(async () => (await readMediaSessionProbe(guest)).artwork[0]?.src).toMatch(/^data:image\/png;base64,/);
    expect((await readMediaSessionProbe(guest)).artist).toBe('Dotify Room Host');
    const roomArtwork = (await readMediaSessionProbe(guest)).artwork[0];
    const artworkBytes = Buffer.from(roomArtwork.src.split(',')[1], 'base64');
    await writeFile(testInfo.outputPath('room-system-artwork.png'), artworkBytes);
    await testInfo.attach('room-system-artwork', { body: artworkBytes, contentType: 'image/png' });
    await expect.poll(async () => (await readMediaSessionProbe(host)).album).toBe('Dotify');

    const favorite = guest.locator('.player-track-heading .favorite-action');
    await expect(favorite).toHaveAccessibleName(`Save ${PUBLIC_TITLE} on this device`);
    await favorite.click();
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await expect(host.locator('.player-track-heading .favorite-action')).toHaveAttribute('aria-pressed', 'false');
    await expectRemoteAudioPlaying(guest);
    await guest.screenshot({ path: testInfo.outputPath('room-discovery-entry-mobile.png'), fullPage: true, animations: 'disabled' });
    await host.getByRole('button', { name: 'Track info', exact: true }).click();
    await expect(host.getByRole('dialog')).toContainText(PUBLIC_TITLE);
    await host.getByRole('button', { name: 'Close track details' }).click();
    await guest.getByRole('button', { name: 'Track info', exact: true }).click();
    await expect(guest.getByRole('dialog')).toContainText(PUBLIC_TITLE);
    await expect(guest.getByRole('dialog')).toContainText('You’re still in the room');
    await expect.poll(async () => (await readMediaSessionProbe(guest)).actions).not.toContain('nexttrack');
    expect((await readMediaSessionProbe(guest)).actions).not.toContain('previoustrack');
    expect((await readMediaSessionProbe(guest)).actions).not.toContain('seekto');
    await guest.screenshot({ path: testInfo.outputPath('room-current-release-mobile.png'), fullPage: true, animations: 'disabled' });
    await expect.poll(async () => (await readMediaSessionProbe(host)).actions).toContain('nexttrack');
    expect((await readMediaSessionProbe(host)).actions).not.toContain('seekforward');
    expect((await readMediaSessionProbe(host)).actions).not.toContain('seekbackward');
    await host.evaluate(() => Reflect.get(window, '__TEST_MUSIC_SESSION__').handlers.nexttrack({ action: 'nexttrack' }));
    await expect(guest.locator('.track-copy h2')).not.toHaveText(PUBLIC_TITLE);
    // The sequence-only next release is absent from the guest's catalogue.
    await expect(favorite).toHaveCount(0);
    await expect(guest.getByRole('dialog').locator('h2')).toHaveText(await guest.locator('.track-copy h2').innerText());
    await expect(guest.getByTestId('room-code')).toHaveText(roomId);
    await expectRemoteAudioPlaying(guest);
    expect((await readRoomJoinState(guest))?.keyRequests).toBe(0);
    await expect(guest.getByRole('dialog').getByRole('button', { name: /pay|unlock|leave|Explore this artist/i })).toHaveCount(0);
    // Resolve the original local selection again before visiting its artist.
    await host.evaluate(() => Reflect.get(window, '__TEST_MUSIC_SESSION__').handlers.previoustrack({ action: 'previoustrack' }));
    await expect(guest.getByRole('dialog').locator('h2')).toHaveText(PUBLIC_TITLE);
    await expect(favorite).toHaveAttribute('aria-pressed', 'true');
    await guest.getByRole('button', { name: 'Close track details' }).click();
    await expect(guest.getByTestId('room-code')).toHaveText(roomId);
    await guest.getByRole('button', { name: 'Track info', exact: true }).click();
    await guest.getByRole('button', { name: 'Explore this artist' }).click();
    await expect(guest.getByRole('heading', { name: 'Dotify Room Host', exact: true })).toBeVisible();
    await expectRemoteAudioPlaying(guest);
    await guest.getByRole('button', { name: 'Return to your room', exact: true }).click();
    await expect(guest.getByTestId('room-code')).toHaveText(roomId);
    expect((await readRoomJoinState(guest))?.keyRequests).toBe(0);
    await guest.getByRole('button', { name: 'Room menu', exact: true }).click();
    const options = guest.getByRole('dialog', { name: 'Room menu', exact: true });
    await expect(options.getByRole('button', { name: 'Edit room' })).toHaveCount(0);
    await expect(options.getByRole('button', { name: 'Close room', exact: true })).toHaveCount(0);
    await expectRemoteAudioPlaying(guest);
    await options.getByRole('button', { name: 'Leave this room', exact: true }).click();
    await guest.getByRole('button', { name: 'Leave room', exact: true }).click();
    await expect.poll(async () => (await readMediaSessionProbe(guest)).album ?? '').toBe('');
    await expect.poll(async () => (await readMediaSessionProbe(host)).album).toBe('Dotify');
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

// A stage name and a hash can both be shared. An explicit publisher id
// identifies the work. Neither artist is claiming to be present in the Room.
for (const language of ['fr', 'en'] as const) {
  test('the guest sees only the resolved artist’s credits without restarting the Room · ' + language, async ({ browser }, info) => {
    test.setTimeout(60_000);
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const { manifests, identifyPublication, checkMediaHistory } = await installRoomCreditFixture(hostContext, guestContext);
      const host = await hostContext.newPage();
      const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { captureMode: 'web-audio', autoplay: true, sync: true });
      const guest = await guestContext.newPage();
      await guest.addInitScript(locale => {
        localStorage.setItem('dotify:display-name:guest', 'Ari');
        localStorage.setItem('dotify.language', locale);
      }, language);
      await guest.goto('/?e2eCatalog=room-credits#/rooms/' + roomId);
      const french = language === 'fr';
      await expect(guest.getByTestId('room-listener-sync')).toHaveText(french ? 'En phase' : 'In sync', { timeout: 20_000 });
      await expectRemoteAudioPlaying(guest, { requireOutput: true });
      const clock = await guest.evaluate(() => {
        const audio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
        return { time: audio.currentTime, stream: (audio.srcObject as MediaStream).id };
      });
      await expect(guest.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE);
      await expect(guest.locator('button.player-artist-link')).toHaveCount(0);
      await expect(guest.locator('[data-kind=tip]')).toBeDisabled();
      await expect.poll(async () => (await readMediaSessionProbe(guest)).title).toBe(PUBLIC_TITLE);
      await guest.getByRole('button', { name: french ? 'Fiche du titre' : 'Track info', exact: true }).click();
      const sheet = guest.getByRole('dialog');
      const artist = sheet.getByRole('button', { name: french ? 'Découvrir l’artiste' : 'Explore this artist' });
      await expect(sheet.locator('h2')).toHaveText(PUBLIC_TITLE);
      await expect(sheet).toContainText(french ? 'Les crédits de l’artiste restent à confirmer' : 'couldn’t confirm the artist’s credits');
      await expect(artist).toHaveCount(0);
      await expect(sheet.locator('.release-credits-list')).toHaveCount(0);
      expect(manifests).toEqual([]);
      await guest.screenshot({ path: info.outputPath('pending-' + language + '.png'), animations: 'disabled' });
      // Only a new snapshot on the connected host socket carries B's
      // publisher. A single visible publication must never fill this in.
      await identifyPublication(PUBLIC_TITLE);
      await expect(sheet.locator('h2')).toHaveText('Le port des brumes');
      await expect(sheet.locator('.release-credits-list')).toContainText('Nora Rivage');
      await expect(sheet).toContainText(french ? 'Fournis par l’artiste' : 'Provided by the artist');
      await expect(sheet).not.toContainText(/Le premier port|Wrong credit/);
      await expect(sheet).toContainText(french ? 'Les conditions d’écoute en solo restent à confirmer.' : 'Solo listening terms are unconfirmed.');
      await expect(guest.locator('.track-copy h2')).toHaveText('Le port des brumes');
      await expect.poll(async () => (await readMediaSessionProbe(guest)).title).toBe('Le port des brumes');
      await checkMediaHistory(guest);
      await guest.screenshot({ path: info.outputPath('resolved-' + language + '.png'), animations: 'disabled' });
      await artist.click();
      await expect(guest.locator('#artist-featured-release strong')).toHaveText('Le port des brumes');
      await expect(guest.locator('main')).not.toContainText('Le premier port');
      await guest.getByRole('button', { name: french ? 'Retour à la salle' : 'Return to your room', exact: true }).click();
      await expect(guest.getByTestId('room-code')).toHaveText(roomId);
      await expect(guest.locator('[data-kind=tip]')).toBeEnabled();
      await guest.getByRole('button', { name: french ? 'Parcourir sans interrompre l’écoute' : 'Keep listening and browse', exact: true }).click();
      await expect(guest.locator('.lagon-hero .lagon-now')).toContainText('Le port des brumes');
      await expect(guest.locator('.player-dock-title')).toHaveText('Le port des brumes');
      await expectRemoteAudioPlaying(guest, { requireOutput: true });
      const end = await guest.evaluate(() => {
        const audio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
        return { time: audio.currentTime, stream: (audio.srcObject as MediaStream).id };
      });
      expect(end.stream).toEqual(clock.stream);
      expect(end.time).toBeGreaterThan(clock.time);
      expect((await readRoomJoinState(guest))?.keyRequests).toBe(0);
      expect(manifests).toContain('/__dotify_e2e__/credit-b.json');
      expect(manifests).not.toContain('/__dotify_e2e__/credit-a.json');
    } finally {
      await guestContext.close();
      await hostContext.close();
    }
  });
}

type HostScenario = 'public' | 'protected-authorized' | 'protected-unauthorized';
type HostCaptureMode = 'synthetic' | 'web-audio';

async function readRoomJoinState(page: Page): Promise<RoomJoinE2eState | undefined> {
  return page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__);
}

async function readRoomQuality(page: Page) {
  return page.evaluate(() => window.__DOTIFY_ROOM_QUALITY__?.snapshot());
}

// Host: open a deterministic e2e track and broadcast it as a room. Returns the
// server-assigned room code so a listener context can join via its share link.
async function openHostRoom(
  page: Page,
  scenario: HostScenario,
  trackTitle: string,
  options: { captureMode?: HostCaptureMode; offerDelayMs?: number; catalogSequence?: boolean; autoplay?: boolean; sync?: boolean } = {}
) {
  const params = new URLSearchParams({ e2eRoom: scenario });
  if (options.captureMode) params.set('e2eCapture', options.captureMode);
  if (options.offerDelayMs) params.set('e2eOfferDelayMs', String(options.offerDelayMs));
  if (options.catalogSequence) params.set('e2eCatalog', 'sequence');
  if (options.autoplay) params.set('e2eAutoplay', 'on');
  if (options.sync) params.set('e2eSync', 'on');
  await page.goto(`/?${params.toString()}`);
  // Open the room straight from the create-room modal so an unauthorized
  // protected track does not raise an access-gate overlay over the player
  // before the room exists. Pick the track inside the modal, then open.
  await page.getByRole('button', { name: 'Open a room' }).click();
  await page.getByRole('button', { name: `Select ${trackTitle}` }).click();
  await page.getByLabel('Your name or nickname').fill('Room host');
  await page.getByRole('button', { name: 'Open the room' }).click();

  const roomCode = page.getByTestId('room-code');
  await expect(roomCode).toHaveText(/[A-Z0-9]{4,}/, { timeout: 15_000 });
  return (await roomCode.textContent())?.trim() ?? '';
}

test('operator times real guest playback only after explicit audible confirmation', async ({ browser }) => {
  test.setTimeout(60_000);
  const host = await browser.newContext();
  const guest = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    const code = await openHostRoom(await host.newPage(), 'public', PUBLIC_TITLE, { captureMode: 'web-audio', autoplay: true, sync: true });
    const page = await guest.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await page.goto('/?e2eRoom=listener&e2eReadiness=true');
    await page.getByRole('button', { name: 'You', exact: true }).click();
    const panel = page.locator('[aria-labelledby="first-sound-evidence-title"]');
    const solo = panel.getByRole('button', { name: 'Start sample' });
    const room = panel.getByRole('button', { name: 'Time next room join' });
    const probe = page.locator('.qa-room-clock');
    await panel.getByRole('button', { name: 'Use this candidate' }).click();
    await panel.getByRole('button', { name: 'Use this test profile' }).click();
    await room.press('Enter');
    await expect(solo).toBeDisabled();
    await expect(room).toBeDisabled();
    await panel.getByRole('button', { name: 'Reset', exact: true }).press('Enter');
    await expect(probe).toHaveCount(0);
    await expect(room).toBeDisabled();

    await panel.getByRole('button', { name: 'Use this candidate' }).click();
    await panel.getByRole('button', { name: 'Use this test profile' }).click();
    await solo.click();
    await expect(room).toHaveCount(0);
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    await room.click();
    await panel.getByLabel('Connection profile').selectOption('mobile');
    await panel.getByRole('button', { name: 'Use this test profile' }).click();
    await expect(probe).toHaveCount(0);
    await expect(solo).toBeEnabled();

    await page.setViewportSize({ width: 390, height: 844 });
    await room.click();
    await expect(probe).toContainText('Join a room');
    await expect(probe.getByRole('button', { name: 'I hear the room' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Rooms', exact: true }).click();
    await expect(page.locator('.first-sound-marker')).toHaveCount(0);
    await page.getByRole('button', { name: 'Join by link', exact: true }).click();
    await page.getByLabel('Room code or link').fill(code);
    await page.getByRole('button', { name: 'Join', exact: true }).first().click();
    await page.getByLabel('Your name or nickname').fill('Clock Guest');
    await page.getByRole('button', { name: /^Join (and listen|room)$/ }).click();
    await expect(page.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(page, { requireOutput: true });
    await expect(probe.getByRole('button', { name: 'Copy room timing' })).toHaveCount(0);
    await probe.getByRole('button', { name: 'I hear the room' }).click();
    await probe.getByRole('button', { name: 'Copy room timing' }).click();
    const raw = await probe.getByLabel('Room timing JSON').inputValue();
    expect(raw).not.toContain('Clock Guest');
    expect(raw).not.toContain(code);
    expect(raw).not.toContain(PUBLIC_TITLE);
    expect(raw).not.toContain('peerId');
    const sample = JSON.parse(raw);
    expect(sample).toMatchObject({ source: 'fixture', schema: 'dotify-room-sound-v1', measurement: 'human-confirmed', profile: { connection: 'mobile' } });
    expect(sample.ms.playing).toBeGreaterThanOrEqual(sample.ms.joined);
    expect(sample.ms.heard).toBeGreaterThanOrEqual(sample.ms.playing);
    await probe.getByRole('button', { name: 'Done' }).click();
    await expect(probe).toHaveCount(0);
    await expectRemoteAudioPlaying(page, { requireOutput: true });
  } finally {
    await guest.close();
    await host.close();
  }
});

test('host lineup is shared, advances on track end, and Previous follows real history', async ({ browser }, testInfo) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { captureMode: 'web-audio', catalogSequence: true });

    await host.getByRole('button', { name: 'Queue', exact: true }).click();
    await host.getByRole('textbox', { name: 'Find a track to add next' }).fill('Second room track');
    await host.getByRole('button', { name: 'Add to queue Second room track by Dotify Room Host' }).click();
    await expect(host.locator('.host-lineup')).toContainText('Second room track');

    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Echo' });
    await expect(listener.getByTestId('room-code')).toHaveText(roomId);
    await expect.poll(() => listener.evaluate(() => window.history.state?.dotifyView)).toBe('player');
    await listener.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(listener.locator('.host-lineup summary')).toContainText('Second room track');
    // A remembered-name join must seed player history before a sheet pushes its
    // entry. Closing that sheet must never send a still-connected guest to Rooms.
    await listener.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await expect(listener.getByRole('dialog', { name: 'Room queue', exact: true })).toBeHidden();
    await expect(listener.getByTestId('room-code')).toHaveText(roomId);
    await expect.poll(() => listener.evaluate(() => window.history.state?.dotifyView)).toBe('player');
    await listener.getByRole('button', { name: 'Queue', exact: true }).click();
    await Promise.all([
      host.screenshot({ path: testInfo.outputPath('host-lineup-desktop.png'), fullPage: true }),
      listener.screenshot({ path: testInfo.outputPath('listener-lineup-mobile.png'), fullPage: true })
    ]);

    await host.locator('audio.native-player-source').first().dispatchEvent('ended');
    await expect(listener.locator('.track-copy h2')).toHaveText('Second room track', { timeout: 20_000 });
    await expect(listener.locator('.host-lineup summary')).toContainText('Nothing queued');

    await host.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await host.getByRole('button', { name: 'Previous track' }).click();
    await expect(listener.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE, { timeout: 20_000 });
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('only host swipes change the shared track and a guest keeps their draft', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP dispatches real touch sequences.');
  test.setTimeout(60000);
  const mobile = { viewport: { width: 390, height: 844 }, hasTouch: true };
  const hostContext = await browser.newContext(mobile);
  const guestContext = await browser.newContext(mobile);
  try {
    const host = await hostContext.newPage();
    const code = await openHostRoom(host, 'public', PUBLIC_TITLE, { catalogSequence: true, captureMode: 'web-audio', autoplay: true, sync: true });
    await host.getByRole('button', { name: 'Queue', exact: true }).click();
    await host.getByRole('textbox', { name: 'Find a track to add next' }).fill('Second room track');
    await host.getByRole('button', { name: 'Add to queue Second room track by Dotify Room Host' }).click();
    await expect(host.locator('.host-lineup')).toContainText('Second room track');
    await host.getByRole('button', { name: 'Close room queue', exact: true }).click();
    const guest = await joinAsListener(guestContext, code, { displayName: 'Alex' });
    const title = guest.locator('.track-copy h2');
    const cover = host.locator('.player-stage .cover');
    await expect(title).toHaveText(PUBLIC_TITLE);
    await expect(guest.locator('.player-stage .cover')).not.toHaveAttribute('data-track-swipe');
    await dragTrack(guest.locator('.player-stage .cover'), -59);
    await expect(host.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE);
    // The host can reach Next with a curved thumb gesture on a small cover.
    await dragTrack(cover, -42, 23);
    await expect(title).toHaveText('Second room track', { timeout: 15000 });
    const draft = guest.getByLabel('Message the room');
    await draft.fill('Can we hear that first song again?');
    await dragTrack(cover, 38, -7);
    await expect(title).toHaveText(PUBLIC_TITLE, { timeout: 15000 });
    await expect(draft).toHaveValue('Can we hear that first song again?');
  } finally {
    await Promise.all([hostContext.close(), guestContext.close()]);
  }
});

test('reconnect restores the captured song and consumed queue when the last host packets never arrived', async ({ browser }) => {
  test.setTimeout(60_000);
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    let loseUpdates = false;
    let disconnect: (() => Promise<void>) | undefined;
    let missedTrack = false;
    let missedQueue = false;
    await host.routeWebSocket(/\/socket\.io\//, route => {
      const server = route.connectToServer();
      route.onMessage(message => {
        const frame = String(message);
        if (frame === '5') disconnect = () => route.close();
        // Simulate heartbeat expiry just before the app observes disconnect.
        // Leave the actual guest, reconnect handshake and WebRTC intact.
        if (loseUpdates && frame.startsWith('42["room:track"')) {
          if (frame.includes('Second room track')) missedTrack = true;
          return;
        }
        if (loseUpdates && frame.startsWith('42["room:lineup"')) {
          missedQueue = true;
          return;
        }
        server.send(message);
      });
    });
    // The final lineup entry is protected. Prove playback after the
    // reconnect with an authorized host, beyond the title changing.
    const roomId = await openHostRoom(host, 'protected-authorized', PUBLIC_TITLE, {
      captureMode: 'web-audio',
      catalogSequence: true,
      autoplay: true,
      sync: true
    });
    await expect.poll(() => !!disconnect).toBe(true);
    await host.getByRole('button', { name: 'Queue', exact: true }).click();
    for (const title of ['Second room track', PROTECTED_TITLE]) {
      await host.getByRole('textbox', { name: 'Find a track to add next' }).fill(title);
      await host.getByRole('button', { name: `Add to queue ${title} by Dotify Room Host` }).click();
    }
    const guest = await joinAsListener(guestContext, roomId, { storedDisplayName: 'Echo' });
    await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await guest.getByRole('button', { name: 'Queue', exact: true }).click();
    await expect(guest.locator('.host-lineup summary')).toContainText('Second room track');
    loseUpdates = true;
    const advance = () => host.locator('audio.native-player-source').first().dispatchEvent('ended');
    await advance();
    await expect.poll(() => missedTrack && missedQueue).toBe(true);
    await expect(host.locator('.track-copy h2')).toHaveText('Second room track');
    await expect(guest.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE);
    await disconnect!();
    loseUpdates = false;
    await expect(guest.locator('.track-copy h2')).toHaveText('Second room track', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest);
    for (const page of [host, guest]) await expect(page.locator('.host-lineup summary')).toContainText(PROTECTED_TITLE);
    await advance();
    await expect(guest.locator('.track-copy h2')).toHaveText(PROTECTED_TITLE, { timeout: 15_000 });
    expect((await readRoomJoinState(host))?.keyRequests).toBeGreaterThan(0);
    expect((await readRoomJoinState(guest))?.keyRequests ?? 0).toBe(0);
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await expect(guest.locator('.host-lineup summary')).toContainText('Nothing queued');
    await expect(guest.getByTestId('room-code')).toHaveText(roomId);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('rapid host Next commands consume distinct lineup entries', async ({ browser }) => {
  const hostContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    await openHostRoom(host, 'public', PUBLIC_TITLE, { catalogSequence: true });

    await host.getByRole('button', { name: 'Queue', exact: true }).click();
    await host.getByRole('textbox', { name: 'Find a track to add next' }).fill('Second room track');
    await host.getByRole('button', { name: 'Add to queue Second room track by Dotify Room Host' }).click();
    await host.getByRole('textbox', { name: 'Find a track to add next' }).fill(PROTECTED_TITLE);
    await host.getByRole('button', { name: `Add to queue ${PROTECTED_TITLE} by Dotify Room Host` }).click();
    await expect(host.locator('.host-lineup ol > li')).toHaveCount(2);

    // Same-task clicks reproduce hardware media keys or rapid touch input
    // before React can render the signaling echo.
    await host
      .locator('.host-lineup-actions')
      .getByRole('button', { name: 'Play next' })
      .evaluate(button => {
        (button as HTMLButtonElement).click();
        (button as HTMLButtonElement).click();
      });

    await expect(host.locator('.host-lineup summary')).toContainText('Nothing queued');
    await expect(host.locator('.track-copy h2')).toHaveText(PROTECTED_TITLE);
  } finally {
    await hostContext.close();
  }
});

type JoinAsListenerOptions = {
  storedDisplayName?: string;
  displayName?: string;
  delaySignalMessagesMs?: number;
};

// Listener: open the bare #/rooms/<id> share link (no e2eRoom param) in a fresh
// context. A remembered name auto-joins; first-time guests must choose the name
// the host will see before joining.
async function joinAsListener(context: BrowserContext, roomId: string, options: JoinAsListenerOptions = {}) {
  if (options.storedDisplayName) {
    await context.addInitScript(name => {
      window.localStorage.setItem('dotify:display-name:guest', name);
    }, options.storedDisplayName);
  }
  if (options.delaySignalMessagesMs) {
    await context.routeWebSocket(/\/socket\.io\//, webSocket => {
      const server = webSocket.connectToServer();
      server.onMessage(message => {
        setTimeout(() => webSocket.send(message), options.delaySignalMessagesMs);
      });
    });
  }
  const page = await context.newPage();
  await page.goto(`/#/rooms/${roomId}`);
  if (options.delaySignalMessagesMs) {
    // Socket.IO can satisfy the room lookup over its polling transport before
    // the WebSocket delay is visible, so this delayed path may already have
    // reached the join sheet. The durable contract is that lookup resolves to
    // the room threshold sheet before the guest chooses a display name.
    await expect(page.locator('#join-room-title')).toHaveText(/Finding this room|Join/);
  }
  if (options.displayName) {
    await expect(page.locator('#join-room-title')).toContainText('Join', { timeout: 15_000 });
    await expect(page.locator('.room-threshold-preview')).toHaveCount(0);
    await expect(page.getByLabel('Room code', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Join and listen' })).toBeDisabled();
    await page.getByLabel('Your name or nickname').fill(options.displayName);
    await page.getByRole('button', { name: 'Join and listen' }).click();
  }
  return page;
}

async function expectRoomGuestAccessBoundary(page: Page) {
  // Compact rooms hide the header; verify wallet state, not its visibility
  // during the brief pre-join render before the room layout takes over.
  await expect(page.locator('.wallet-pill')).toHaveAttribute('data-tone', 'muted');
  await expect(page.locator('.wallet-pill')).toHaveText('Connect');
  await expect(page.getByTestId('locked-player-state')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /support.*open|check access/i })).toHaveCount(0);
  await expect(page.locator('.player-context-panel')).not.toContainText(/\bDOT\b|wallet/i);
  await expect(page.locator('.access-badges')).toContainText('Live room stream');
}

async function expectRemoteAudioPlaying(page: Page, { requireOutput = false } = {}) {
  await expect
    .poll(() =>
      page.evaluate(checkOutput => {
        const audio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
        if (!(audio?.srcObject instanceof MediaStream) || audio.paused || audio.ended) return false;
        // A paused host still streams silence. Only require enabled output
        // when this scenario is actively playing a track.
        const tracks = audio.srcObject.getAudioTracks();
        return (
          tracks.length > 0 &&
          tracks.every(track => track.readyState === 'live' && !track.muted) &&
          (!checkOutput || (!audio.muted && tracks.every(track => track.enabled)))
        );
      }, requireOutput)
    )
    .toBe(true);
}

async function removeMediaElementCaptureSupport(context: BrowserContext) {
  await context.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'captureStream', { value: undefined, configurable: true });
    Object.defineProperty(HTMLMediaElement.prototype, 'mozCaptureStream', { value: undefined, configurable: true });
  });
}

async function blockFirstRemoteStreamAutoplay(context: BrowserContext) {
  await context.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    let blocked = false;

    HTMLMediaElement.prototype.play = function playWithBlockedFirstRemoteStream() {
      const remoteAudio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
      if (!blocked && remoteAudio === this) {
        blocked = true;
        this.pause();
        return Promise.reject(new DOMException('Autoplay blocked in Product iframe', 'NotAllowedError'));
      }

      return nativePlay.call(this);
    };
  });
}

// The first listener peer can see the track but cannot receive packets.
// Give later peers and the host a real local route on headless runners.
// Keep only state transitions and counts for failures, never ICE addresses.
async function installRecoveryPeer(context: BrowserContext, servers: RTCIceServer[], listener: boolean) {
  await context.addInitScript(
    ({ servers, listener }) => {
      const attempts: {
        pool: number;
        relayOnly: boolean;
        servers: number;
        gathering: string[];
        errors: number;
        candidates: number;
        transport: string[];
        ice: string[];
        signaling: string[];
      }[] = [];
      Reflect.set(window, '__recoveryAttempts', attempts);
      const Peer = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends Peer {
        constructor(config?: RTCConfiguration) {
          const blocked = listener && attempts.length === 0;
          // Gather on each attempt. The first listener has no usable route.
          // Its replacement and the host can use only this test's local server.
          super({ ...config, iceCandidatePoolSize: 0, iceTransportPolicy: blocked ? 'relay' : 'all', iceServers: blocked ? [] : servers });
          const effective = this.getConfiguration();
          const attempt = {
            pool: effective.iceCandidatePoolSize ?? 0,
            relayOnly: effective.iceTransportPolicy === 'relay',
            servers: effective.iceServers?.length ?? 0,
            gathering: [this.iceGatheringState],
            errors: 0,
            candidates: 0,
            transport: [this.connectionState],
            ice: [this.iceConnectionState],
            signaling: [this.signalingState]
          };
          attempts.push(attempt);
          this.addEventListener('icegatheringstatechange', () => attempt.gathering.push(this.iceGatheringState));
          this.addEventListener('icecandidateerror', () => attempt.errors++);
          this.addEventListener('icecandidate', event => {
            if (event.candidate) attempt.candidates++;
          });
          this.addEventListener('connectionstatechange', () => attempt.transport.push(this.connectionState));
          this.addEventListener('iceconnectionstatechange', () => attempt.ice.push(this.iceConnectionState));
          this.addEventListener('signalingstatechange', () => attempt.signaling.push(this.signalingState));
          if (listener)
            Reflect.set(window, '__receivedRoomAudio', async () => {
              const stats = await this.getStats();
              return Array.from(stats.values()).some(row => row.type === 'inbound-rtp' && row.kind === 'audio' && row.packetsReceived > 0);
            });
        }
      };
    },
    { servers, listener }
  );
}

async function recoveryEvidence(context: BrowserContext) {
  const page = context.pages()[0];
  return page
    ?.evaluate(() => ({
      attempts: Reflect.get(window, '__recoveryAttempts'),
      phases: window.__DOTIFY_ROOM_QUALITY__?.snapshot().events.map(({ phase }) => phase)
    }))
    .catch(() => undefined);
}

const recoveryTest = localIce.extend({ requireLocalRoute: true });

recoveryTest('a guest with a track but no network route stays connecting and recovers once', async ({ browser, iceServers }, testInfo) => {
  // The first attempt deliberately consumes the real ten-second deadline.
  test.setTimeout(45_000);
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    await installMediaSessionProbe(listenerContext);
    await installRecoveryPeer(hostContext, iceServers, false);
    await installRecoveryPeer(listenerContext, iceServers, true);
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { autoplay: true, sync: true });
    const guest = await joinAsListener(listenerContext, roomId, { displayName: 'River' });
    const status = guest.getByTestId('room-listener-sync');
    await expect.poll(async () => (await readRoomQuality(guest))?.events.some(event => event.phase === 'remote-track')).toBe(true);
    await expect(status).toHaveText('Connecting audio');
    expect((await readRoomQuality(guest))?.latestRemoteAudioMs).toBeNull();
    expect((await readMediaSessionProbe(guest)).album).toBeNull();
    await expect(status).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await expect.poll(async () => (await readMediaSessionProbe(guest)).album).toBe('Dotify');
    await expect.poll(() => guest.evaluate(() => Reflect.get(window, '__receivedRoomAudio')())).toBe(true);
    const quality = await readRoomQuality(guest);
    expect(quality?.events.filter(event => event.phase === 'retry-requested')).toHaveLength(1);
    expect(quality?.events.filter(event => event.phase === 'room-joined')).toHaveLength(1);
    const phases = quality?.events.map(event => event.phase) ?? [];
    expect(phases.filter(phase => phase === 'room-join-started')).toHaveLength(1);
    expect(phases).not.toContain('room-rejoined');
    const negotiation = ['offer-received', 'remote-track', 'answer-sent'];
    expect(phases.filter(phase => phase === 'retry-requested' || negotiation.includes(phase))).toEqual([...negotiation, 'retry-requested', ...negotiation]);
    expect((await readRoomJoinState(host))?.offers).toBe(2);
    expect((await readRoomJoinState(guest))?.keyRequests).toBe(0);
    const route = await guest.evaluate(() =>
      (Reflect.get(window, '__recoveryAttempts') as Array<{ pool: number; relayOnly: boolean; servers: number }>).map(({ pool, relayOnly, servers }) => ({
        pool,
        relayOnly,
        servers
      }))
    );
    expect(route).toEqual([
      { pool: 0, relayOnly: true, servers: 0 },
      { pool: 0, relayOnly: false, servers: 1 }
    ]);
  } catch (error) {
    const [host, guest] = await Promise.all([recoveryEvidence(hostContext), recoveryEvidence(listenerContext)]);
    await testInfo.attach('connection-attempts', { contentType: 'application/json', body: JSON.stringify({ host, guest }) });
    throw error;
  } finally {
    await Promise.all([hostContext.close(), listenerContext.close()]);
  }
});

test('public room: listener joins via link, hears full playback, no wallet, no content key', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  const secondListenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE);
    expect(roomId).toMatch(/[A-Z0-9]{4,}/);
    await expect(host.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');

    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Listener', displayName: 'Nomad', delaySignalMessagesMs: 500 });

    // Real WebRTC stream reaches the listener.
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect
      .poll(async () => {
        const quality = await readRoomQuality(listener);
        return Boolean(quality?.events.some(event => event.phase === 'room-joined') && quality.latestRemoteAudioMs !== null);
      })
      .toBe(true);
    await expect
      .poll(async () => {
        const quality = await readRoomQuality(host);
        return Boolean(quality?.events.some(event => event.phase === 'offer-sent'));
      })
      .toBe(true);
    // Both contexts use the real connection with host-only ICE. The QA
    // export must identify this direct route without exposing either ID.
    for (const page of [listener, host]) {
      await expect
        .poll(async () => {
          const quality = await readRoomQuality(page);
          return quality?.events.find(event => event.phase === 'peer-connected')?.stats?.relay;
        })
        .toBe(false);
      const quality = await readRoomQuality(page);
      expect(quality?.relayConnectionCount).toBe(0);
      expect(quality?.events.every(event => !('roomId' in event) && !('peerId' in event))).toBe(true);
    }
    await expect(listener.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');
    await expectRoomGuestAccessBoundary(listener);
    await expect(host.locator('.listener-list')).toContainText('Nomad', { timeout: 20_000 });

    const secondListener = await joinAsListener(secondListenerContext, roomId, { displayName: 'Zed' });
    await expect(secondListener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(host.locator('.listener-list')).toContainText('Zed', { timeout: 20_000 });
    await expect(listener.locator('.listener-list')).toContainText('Nomad', { timeout: 20_000 });
    await expect(listener.locator('.listener-list')).toContainText('Zed', { timeout: 20_000 });
    await expect(secondListener.locator('.listener-list')).toContainText('Nomad', { timeout: 20_000 });
    await expect(secondListener.locator('.listener-list')).toContainText('Zed', { timeout: 20_000 });

    if (await listener.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await listener.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await listener.getByRole('tab', { name: /People/ }).click();
    await listener.getByLabel('Your name or nickname').fill('Nia');
    await listener.getByRole('button', { name: 'Update my nickname' }).click();
    await expect(host.locator('.listener-list')).toContainText('Nia', { timeout: 20_000 });
    await expect(secondListener.locator('.listener-list')).toContainText('Nia', { timeout: 20_000 });

    // Key-delivery boundary: the listener never requested a content key.
    const listenerState = await readRoomJoinState(listener);
    expect(listenerState?.keyRequests ?? 0).toBe(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
    await secondListenerContext.close();
  }
});

if (process.env.DOTIFY_E2E_LOOPBACK_TURN === 'true') {
  for (const iceOnly of [false, true]) {
    test(`a relay-only guest receives audio and both peers identify the selected route (${iceOnly ? 'ICE-only' : 'peer state'})`, async ({ browser }, info) => {
      if (
        info.project.use.trace !== 'off' ||
        (info.project.use.video && info.project.use.video !== 'off') ||
        (info.project.use.screenshot && info.project.use.screenshot !== 'off')
      )
        throw Error('Run the local relay check with --trace off and recording disabled.');
      test.setTimeout(60_000);
      await withLocalRelay(async install => {
        const sender = await browser.newContext();
        const receiver = await browser.newContext();
        try {
          for (const context of [sender, receiver]) {
            if (iceOnly)
              await context.addInitScript(() => {
                if (window.RTCPeerConnection) Object.defineProperty(RTCPeerConnection.prototype, 'connectionState', { get: () => undefined });
              });
            await install(context);
          }
          const host = await sender.newPage();
          receiver.setDefaultTimeout(10_000);
          sender.setDefaultTimeout(10_000);
          const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { autoplay: true, sync: true });
          const guest = await joinAsListener(receiver, roomId, { displayName: 'Nomad' });
          await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
          await expectRemoteAudioPlaying(guest, { requireOutput: true });
          await expect.poll(() => guest.evaluate(() => Reflect.get(window, '__testDecodedAudio')?.())).toBe(true);
          await expectRoomGuestAccessBoundary(guest);
          expect((await readRoomJoinState(guest))?.keyRequests).toBe(0);
          for (const page of [guest, host]) {
            await expect.poll(async () => (await readRoomQuality(page))?.events.find(event => event.phase === 'peer-connected')?.stats?.relay).toBe(true);
            const quality = await readRoomQuality(page);
            expect(quality?.relayConnectionCount).toBeGreaterThan(0);
            expect(quality?.events.every(event => !('roomId' in event) && !('peerId' in event))).toBe(true);
            expect(JSON.stringify(quality).includes('127.0.0.1')).toBe(false);
          }
        } finally {
          await Promise.all([receiver.close(), sender.close()]);
        }
      });
    });
  }
}

test('embedded Product Web guest can join a private room by link before media permission', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE);

    const listenerHost = await listenerContext.newPage();
    await listenerHost.goto('/');
    await listenerHost.evaluate(() => window.localStorage.setItem('dotify:display-name:guest', 'Product guest'));
    await listenerHost.setContent(`<iframe title="Product Web" src="${new URL(`/#/rooms/${roomId}`, listenerHost.url())}"></iframe>`);

    const embeddedDotify = listenerHost.frameLocator('iframe[title="Product Web"]');
    await expect(embeddedDotify.locator('#join-room-title')).toContainText('Join', { timeout: 15_000 });
    await expect(embeddedDotify.locator('.room-threshold-preview')).toHaveCount(0);
    await expect(embeddedDotify.getByLabel('Room code', { exact: true })).toHaveCount(0);
    await expect(embeddedDotify.getByLabel('Your name or nickname')).toHaveValue('Product guest');
    await expect(embeddedDotify.getByRole('button', { name: 'Join and listen' })).toBeEnabled();
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('public room: listener can manually start audio when embedded autoplay is blocked', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    await blockFirstRemoteStreamAutoplay(listenerContext);

    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE);
    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Product guest' });

    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    const startAudio = listener.getByRole('button', { name: 'Start audio' });
    await expect(startAudio).toBeVisible({ timeout: 15_000 });
    await listener.waitForTimeout(2_000);
    await expect(startAudio).toBeVisible();

    await startAudio.click();
    await expectRemoteAudioPlaying(listener);
    await expect(listener.getByTestId('session-error')).toHaveCount(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('public room: mobile-style host without captureStream uses Web Audio capture', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    await removeMediaElementCaptureSupport(hostContext);
    await removeMediaElementCaptureSupport(listenerContext);

    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { captureMode: 'web-audio' });
    await expect(host.getByTestId('session-error')).toHaveCount(0);

    const hostState = await readRoomJoinState(host);
    expect(hostState?.webAudioCaptures ?? 0).toBeGreaterThan(0);

    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Mobile guest' });
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectRoomGuestAccessBoundary(listener);

    await host.getByRole('button', { name: 'Play', exact: true }).click();
    await expectRemoteAudioPlaying(listener);
    await expect(listener.getByTestId('session-error')).toHaveCount(0);
    await expect.poll(async () => (await readRoomJoinState(host))?.webAudioMonitorGain ?? 0).toBe(1);

    await host.getByRole('button', { name: 'Mute', exact: true }).click();
    await expect.poll(async () => (await readRoomJoinState(host))?.webAudioMonitorGain ?? 1).toBe(0);

    await host.getByRole('button', { name: 'Unmute', exact: true }).click();
    await expect.poll(async () => (await readRoomJoinState(host))?.webAudioMonitorGain ?? 0).toBe(1);

    const listenerState = await readRoomJoinState(listener);
    expect(listenerState?.keyRequests ?? 0).toBe(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('Product Mobile without RTCPeerConnection sends room audio to the external browser', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, '__HOST_WEBVIEW_MARK__', { value: true, configurable: true });
      Object.defineProperty(window, 'RTCPeerConnection', { value: undefined, configurable: true });
    });
    const page = await context.newPage();
    await page.goto('/?e2eRoom=public');

    await page.getByRole('button', { name: 'Open a room' }).click();
    await page.getByRole('button', { name: `Select ${PUBLIC_TITLE}` }).click();
    await page.getByLabel('Your name or nickname').fill('Room host');
    await page.getByRole('button', { name: 'Open the room' }).click();

    await expect(page.getByTestId('session-error')).toContainText('does not expose Product WebRTC');
    await expect(page.getByRole('button', { name: 'Open Dotify in browser' })).toBeVisible();
    await expect(page.getByTestId('room-code')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('public room: listener keeps trickled ICE candidates that arrive before the host offer', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    // The e2e harness snapshots an SDP without embedded candidates and delays
    // the offer. Real host candidates therefore arrive first, matching Product
    // Mobile Fetch polling and exercising the pre-offer candidate queue.
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { offerDelayMs: 800 });
    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Early ICE guest' });

    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(listener);
    await expect(listener.getByTestId('session-error')).toHaveCount(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('protected room with authorized host: host gets the key, listener streams full without one', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'protected-authorized', PROTECTED_TITLE, { captureMode: 'web-audio' });
    await expect(host.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');

    // The host satisfied the policy and received a content key.
    const hostState = await readRoomJoinState(host);
    expect(hostState?.keyRequests ?? 0).toBeGreaterThanOrEqual(1);
    expect(hostState?.deniedKeyRequests ?? 0).toBe(0);

    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Ada' });
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(listener.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');
    await expectRoomGuestAccessBoundary(listener);
    await expect(host.locator('.listener-list')).toContainText('Ada', { timeout: 20_000 });

    const stateBeforeSwitch = await readRoomJoinState(host);
    expect(stateBeforeSwitch?.offers ?? 0).toBeGreaterThanOrEqual(1);
    expect(stateBeforeSwitch?.replaceTrackSwaps ?? 0).toBe(0);
    expect(stateBeforeSwitch?.captureTrackStops ?? 0).toBe(0);
    expect(stateBeforeSwitch?.webAudioCaptureCloses ?? 0).toBe(0);

    await host.getByRole('button', { name: 'Next track' }).click();
    await host.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(listener.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');
    await expect(listener.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE, { timeout: 20_000 });
    await expectRemoteAudioPlaying(listener);

    const stateAfterSwitch = await readRoomJoinState(host);
    // Source changes keep the negotiated receiver instead of rebuilding it.
    expect(stateAfterSwitch?.offers ?? 0).toBe(stateBeforeSwitch?.offers ?? 0);
    expect(stateAfterSwitch?.replaceTrackSwaps ?? 0).toBeGreaterThanOrEqual(stateBeforeSwitch?.replaceTrackSwaps ?? 0);
    expect(stateAfterSwitch?.captureTrackStops ?? 0).toBe(0);
    expect(stateAfterSwitch?.webAudioCaptureCloses ?? 0).toBeGreaterThan(stateBeforeSwitch?.webAudioCaptureCloses ?? 0);
    expect(stateAfterSwitch?.streamReadySignals ?? 0).toBeGreaterThan(stateBeforeSwitch?.streamReadySignals ?? 0);

    // Switching back also preserves the receiver. Source replacement retires
    // the old Web Audio graph only after its sender has moved to the new track.
    // Previous intentionally restarts after three seconds; choose the intro
    // here so this test exercises history even on a busy browser worker.
    await host.getByRole('slider', { name: 'Seek', exact: true }).fill('0');
    await host.getByRole('button', { name: 'Previous track' }).click();
    await host.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(listener.locator('.track-copy h2')).toHaveText(PROTECTED_TITLE, { timeout: 20_000 });
    await expectRemoteAudioPlaying(listener);

    const stateAfterReturn = await readRoomJoinState(host);
    expect(stateAfterReturn?.offers ?? 0).toBe(stateAfterSwitch?.offers ?? 0);
    expect(stateAfterReturn?.replaceTrackSwaps ?? 0).toBeGreaterThanOrEqual(stateAfterSwitch?.replaceTrackSwaps ?? 0);
    expect(stateAfterReturn?.captureTrackStops ?? 0).toBe(0);
    expect(stateAfterReturn?.webAudioCaptureCloses ?? 0).toBeGreaterThan(stateAfterSwitch?.webAudioCaptureCloses ?? 0);
    expect(stateAfterReturn?.streamReadySignals ?? 0).toBeGreaterThan(stateAfterSwitch?.streamReadySignals ?? 0);

    const listenerAfterReturn = await readRoomJoinState(listener);
    expect(listenerAfterReturn?.remotePlaybackCues ?? 0).toBeGreaterThan(0);

    // The listener never requested a key, even for a protected track.
    const listenerState = await readRoomJoinState(listener);
    expect(listenerState?.keyRequests ?? 0).toBe(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('protected room with unauthorized host: no stream, no keys, host moves to a public track', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'protected-unauthorized', PROTECTED_TITLE, { sync: true });

    // Access model v2: there is no preview fallback. An unauthorized host
    // streams nothing at all - the unlock gate is the whole answer - and no
    // content key was ever requested for the locked track.
    await expect(host.getByTestId('access-warning')).toBeVisible();
    const hostState = await readRoomJoinState(host);
    expect(hostState?.keyRequests ?? 0).toBe(0);

    // The listener can be in the room, but with no stream they are connected,
    // not in sync.
    const listener = await joinAsListener(listenerContext, roomId, { displayName: 'Rin' });
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('Waiting for host', { timeout: 20_000 });

    // The host dismisses the gate and moves the room to the public track;
    // playback starts on the explicit Play (e2e disables autoplay).
    await host.keyboard.press('Escape');
    await host.getByRole('button', { name: 'Next track' }).click();
    // The sample must outlast the initial negotiation and the one allowed
    // audio retry, otherwise the queue advances back into the access gate.
    await expect
      .poll(() =>
        host
          .locator('audio.native-player-source')
          .first()
          .evaluate((audio: HTMLAudioElement) => audio.duration)
      )
      .toBe(60);
    await host.getByRole('button', { name: 'Play', exact: true }).click();

    // The room now streams the public track in full.
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
    await expect(listener.getByTestId('room-playback-mode')).toHaveAttribute('data-mode', 'full');
    await expect(listener.locator('.track-copy h2')).toHaveText(PUBLIC_TITLE, { timeout: 20_000 });

    await expectRemoteAudioPlaying(listener, { requireOutput: true });

    // The locked track never produced a key request, for host or listener.
    expect((await readRoomJoinState(host))?.keyRequests).toBe(0);
    expect((await readRoomJoinState(listener))?.keyRequests).toBe(0);
  } finally {
    await hostContext.close();
    await listenerContext.close();
  }
});

test('a denied change clears the old guest stream and the next allowed song reaches the same visit', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'protected-unauthorized', PUBLIC_TITLE, { sync: true, autoplay: true });
    const guest = await joinAsListener(guestContext, roomId, { storedDisplayName: 'Echo' });
    const status = guest.getByTestId('room-listener-sync');
    const title = guest.locator('.track-copy h2');
    await expect(status).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await host.getByRole('slider', { name: 'Seek', exact: true }).fill('0');
    await host.getByRole('button', { name: 'Previous track' }).click();
    await expect(host.getByTestId('access-warning')).toBeVisible();
    await expect(status).toHaveText('Waiting for host');
    await expect(title).toHaveText('Waiting for the host’s track');
    await expect(guest.locator('audio.native-player-source').nth(1)).toHaveJSProperty('srcObject', null);
    await host.keyboard.press('Escape');
    await host.getByRole('button', { name: 'Next track' }).click();
    await expect(title).toHaveText(PUBLIC_TITLE);
    await expect(status).toHaveText('In sync', { timeout: 20_000 });
    await expectRemoteAudioPlaying(guest, { requireOutput: true });
    await expect(guest.getByTestId('room-code')).toHaveText(roomId);
    for (const page of [host, guest]) expect((await readRoomJoinState(page))?.keyRequests ?? 0).toBe(0);
  } finally {
    await hostContext.close();
    await guestContext.close();
  }
});

test('host explicitly closes: the room is removed and the listener sees a clear closed state', async ({ browser }) => {
  const hostContext = await browser.newContext();
  const listenerContext = await browser.newContext();
  try {
    const host = await hostContext.newPage();
    const roomId = await openHostRoom(host, 'public', PUBLIC_TITLE, { captureMode: 'web-audio', catalogSequence: true });

    const listener = await joinAsListener(listenerContext, roomId, { storedDisplayName: 'Echo' });
    await expect(listener.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });

    // An explicit close is authoritative and bypasses the transient transport
    // resume window, so listeners are notified immediately.
    // The exit lives in the room header; with a guest present the host confirms.
    await host.getByRole('button', { name: 'Close room', exact: true }).click();
    await expect(host.getByRole('dialog', { name: 'Close this room?' })).toContainText('1 person is listening with you');
    await host.getByRole('button', { name: 'Close room and keep listening', exact: true }).click();

    await expect(listener.getByRole('heading', { name: 'Listen together.', exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(listener.getByRole('region', { name: 'Status messages' })).toContainText('Room ended');
    await expect(listener.locator('.topbar').getByRole('button', { name: 'Rooms', exact: true })).toBeVisible();
    // The room is gone from the listener UI (no lingering room code).
    await expect(listener.getByTestId('room-code')).toHaveCount(0);

    const stateAfterClose = await readRoomJoinState(host);
    expect(stateAfterClose?.webAudioCaptureCloses ?? 0).toBe(0);

    // Reopening on the same element/source reuses the retained live capture
    // and must restore the host-ready UI even though no new media event fires.
    await host.getByRole('button', { name: 'Open a room', exact: true }).click();
    await host.getByLabel('Your name or nickname').fill('Room host');
    await host.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(host.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/, { timeout: 15_000 });
    await expect(host.locator('.player-stage .cover')).toHaveAttribute('data-live', 'true');
    if (await host.getByRole('button', { name: 'Close room queue', exact: true }).isVisible())
      await host.getByRole('button', { name: 'Close room queue', exact: true }).click();
    await host.getByRole('tab', { name: /People/ }).click();
    await host.getByRole('button', { name: 'Close room' }).click();
    await host.getByRole('button', { name: 'Close room and stop', exact: true }).click();

    // Once solo playback moves to another source generation, the retained
    // capture owner is finally retired and its Web Audio graph is closed.
    await host.getByRole('button', { name: 'Music', exact: true }).click();
    await host.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();
    await expect.poll(async () => (await readRoomJoinState(host))?.webAudioCaptureCloses ?? 0).toBeGreaterThan(0);
  } finally {
    await hostContext.close().catch(() => {});
    await listenerContext.close();
  }
});

test('missing room link reports authoritative join failure without exposing other rooms', async ({ page }) => {
  const roomId = 'NOPE99';
  await page.goto(`/#/rooms/${roomId}`);

  await expect(page.locator('#join-room-title')).toContainText('Join');
  await expect(page.getByLabel('Room code', { exact: true })).toHaveCount(0);
  await expect(page.locator('.room-threshold-preview')).toHaveCount(0);
  await page.getByLabel('Your name or nickname').fill('Invited guest');
  await page.getByRole('button', { name: 'Join and listen', exact: true }).click();
  await expect(page.getByText(/room not found|room is unavailable|room no longer exists/i)).toBeVisible();
  await expect(page.getByTestId('room-code')).toHaveCount(0);
});
