import { isDeepStrictEqual } from 'node:util';
import { expect, test, type Page } from '@playwright/test';

type Transport = 'polling' | 'websocket';
type Role = 'host' | 'listener';
const sentinel = 'private-ice-fixture';

// Keep raw signaling frames out of reports even if a future regression leaks data.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

function matchesDiagnostic(packet: string, role: Role) {
  if (!packet.startsWith('42[')) return false; // Engine.IO message, Socket.IO event
  try {
    const event = JSON.parse(packet.slice(2));
    const iceConnectionState = event[1]?.iceConnectionState;
    if (iceConnectionState !== 'connected' && iceConnectionState !== 'completed') return false;
    return isDeepStrictEqual(event, [
      'webrtc:diagnostic',
      {
        phase: `${role}:ice-candidate-error`,
        errorCode: 701,
        peerConnectionAvailable: true,
        turnRelayAvailable: false,
        embedded: false,
        connectionState: 'connected',
        iceConnectionState,
        iceGatheringState: 'complete',
        signalingState: 'stable'
      }
    ]);
  } catch {
    return false;
  }
}

async function observePeer(page: Page, role: Role, transport: Transport) {
  const wire = { upgraded: false, leaked: false, diagnostics: [] as { via: Transport; valid: boolean }[] };
  function sent(body: string, via: Transport) {
    wire.leaked ||= body.includes(sentinel);
    // Engine.IO separates batched polling packets with a record separator.
    for (const packet of body.split('\x1e')) {
      if (packet.includes('webrtc:diagnostic')) wire.diagnostics.push({ via, valid: matchesDiagnostic(packet, role) });
    }
  }
  page.on('request', request => {
    if (request.url().includes('/socket.io/')) sent(request.postData() ?? '', 'polling');
  });
  page.on('websocket', socket => {
    if (!socket.url().includes('/socket.io/')) return;
    socket.on('framesent', ({ payload }) => {
      if (payload === '5') wire.upgraded = true; // Engine.IO upgrade
      sent(String(payload), 'websocket');
    });
  });
  page.on('console', message => {
    wire.leaked ||= message.text().includes(sentinel);
  });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, route => route.abort());
  await page.routeWebSocket(/^wss?:\/\/(?!127\.0\.0\.1[:/])/, socket => socket.close());
  // Keep the real Fetch polling connection by declining the optional upgrade.
  if (transport === 'polling') await page.routeWebSocket('**/socket.io/**', socket => socket.close());
  await page.addInitScript(() => {
    window.RTCPeerConnection = new Proxy(RTCPeerConnection, {
      construct(target, args) {
        if (args[0]?.iceServers?.length) throw new Error('Room fixtures must use local ICE only.');
        const peer = Reflect.construct(target, args);
        Reflect.set(window, '__diagnosticPeer', peer);
        return peer;
      }
    });
  });
  return wire;
}

async function injectIceError(page: Page) {
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__diagnosticPeer')?.iceGatheringState)).toBe('complete');
  await page.evaluate(marker => {
    const peer = Reflect.get(window, '__diagnosticPeer') as RTCPeerConnection;
    peer.dispatchEvent(
      Object.assign(new Event('icecandidateerror'), {
        address: '192.0.2.17',
        port: 3478,
        url: `turn:${marker}.invalid:3478`,
        errorCode: 701,
        errorText: `${marker} credential at 192.0.2.17`
      })
    );
  }, sentinel);
}

function receivedEnergy(page: Page) {
  return page.evaluate(async () => {
    const audio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
    if (audio.paused || audio.muted || !(audio.srcObject instanceof MediaStream)) return 0;
    const peer = Reflect.get(window, '__diagnosticPeer') as RTCPeerConnection;
    const stats = await peer.getStats();
    return Array.from(stats.values()).find(row => row.type === 'inbound-rtp' && row.kind === 'audio')?.totalAudioEnergy ?? 0;
  });
}

for (const transport of ['polling', 'websocket'] as const) {
  test(`Room host and guest send only bounded ICE diagnostics over ${transport} while audio continues`, async ({ page: host, browser }) => {
    test.setTimeout(45_000);
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
      const hostWire = await observePeer(host, 'host', transport);
      const guestWire = await observePeer(guest, 'listener', transport);
      await host.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eAutoplay=on');
      await host.getByRole('button', { name: 'Open a room', exact: true }).click();
      await host.getByRole('button', { name: 'Select E2E Public Room Track' }).click();
      await host.getByLabel('Your name or nickname').fill('Room host');
      await host.getByRole('button', { name: 'Open the room', exact: true }).click();
      const code = host.getByTestId('room-code');
      await expect(code).toHaveText(/[A-Z0-9]{4,}/, { timeout: 15_000 });
      await guest.goto(`/#/rooms/${(await code.innerText()).trim()}`);
      await guest.getByLabel('Your name or nickname').fill('Room guest');
      await guest.getByRole('button', { name: 'Join and listen' }).tap();
      await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
      await expect.poll(() => receivedEnergy(guest)).toBeGreaterThan(0);
      if (transport === 'websocket') await expect.poll(() => hostWire.upgraded && guestWire.upgraded).toBe(true);

      await Promise.all([injectIceError(host), injectIceError(guest)]);
      await expect.poll(() => [hostWire.diagnostics.length, guestWire.diagnostics.length]).toEqual([1, 1]);
      const energy = await receivedEnergy(guest);
      await expect.poll(() => receivedEnergy(guest)).toBeGreaterThan(energy);
      await expect(host.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
      await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync');
      for (const wire of [hostWire, guestWire]) {
        expect(wire.leaked).toBe(false);
        expect(wire.diagnostics).toEqual([{ via: transport, valid: true }]);
      }
    } finally {
      await guest.close();
    }
  });
}
