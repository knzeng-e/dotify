import { isDeepStrictEqual } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { safeRoomDiagnostic } from '../shared/room-diagnostic.mjs';

type Transport = 'polling' | 'websocket';
type Role = 'host' | 'listener';
const sentinel = 'private-ice-fixture';

// Keep raw signaling frames out of reports even if a future regression leaks data.
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

type Result = 'invalid' | 'background' | 438 | 701;
function inspectDiagnostic(packet: string, role: Role): Result {
  if (!packet.startsWith('42[')) return 'invalid'; // Engine.IO message, Socket.IO event
  try {
    const event = JSON.parse(packet.slice(2));
    // Check every frame, including a real failure before a peer recovers.
    // Keep only the verdict, never the received fields, in failure reports.
    const safe = safeRoomDiagnostic(role, event[1]);
    if (!safe.phase || !isDeepStrictEqual(event, ['webrtc:diagnostic', safe])) return 'invalid';
    const { errorCode, iceConnectionState } = safe;
    if ((errorCode !== 701 && errorCode !== 438) || (iceConnectionState !== 'connected' && iceConnectionState !== 'completed')) return 'background';
    return isDeepStrictEqual(event, [
      'webrtc:diagnostic',
      {
        phase: `${role}:ice-candidate-error`,
        errorCode,
        peerConnectionAvailable: true,
        turnRelayAvailable: false,
        embedded: false,
        connectionState: 'connected',
        iceConnectionState,
        iceGatheringState: 'complete',
        signalingState: 'stable'
      }
    ])
      ? errorCode
      : 'background';
  } catch {
    return 'invalid';
  }
}

test('earlier Room diagnostics must have the right role and no extra data', () => {
  const send = (fields: object) => inspectDiagnostic('42' + JSON.stringify(['webrtc:diagnostic', fields]), 'host');
  const timeout = { phase: 'host:connection-timeout', connectionState: 'connecting' };
  expect(send(timeout)).toBe('background');
  expect(send({ ...timeout, phase: 'listener:connection-timeout' })).toBe('invalid');
  expect(send({ ...timeout, connectionState: 'unknown' })).toBe('invalid');
  expect(send({ ...timeout, errorText: sentinel })).toBe('invalid');
  expect(send({})).toBe('invalid');
});

async function observePeer(page: Page, role: Role, transport: Transport) {
  const wire = { upgraded: false, leaked: false, diagnostics: [] as { via: Transport; result: Result }[] };
  function sent(body: string, via: Transport) {
    wire.leaked ||= body.includes(sentinel) || body.includes('192.0.2.17');
    // Engine.IO separates batched polling packets with a record separator.
    for (const packet of body.split('\x1e')) {
      if (packet.includes('webrtc:diagnostic')) wire.diagnostics.push({ via, result: inspectDiagnostic(packet, role) });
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
    wire.leaked ||= message.text().includes(sentinel) || message.text().includes('192.0.2.17');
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

async function waitForIce(page: Page) {
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__diagnosticPeer')?.iceGatheringState)).toBe('complete');
}

async function injectIceError(page: Page, code: 438 | 701 = 701) {
  await page.evaluate(
    ({ marker, code }) => {
      const peer = Reflect.get(window, '__diagnosticPeer') as RTCPeerConnection;
      peer.dispatchEvent(
        Object.assign(new Event('icecandidateerror'), {
          address: '192.0.2.17',
          port: 3478,
          url: `turn:${marker}.invalid:3478`,
          errorCode: code,
          errorText: `${marker} credential at 192.0.2.17`
        })
      );
    },
    { marker: sentinel, code }
  );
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

      await Promise.all([waitForIce(host), waitForIce(guest)]);
      // Inspect everything, but count the exact sequence from the start of
      // the probes, after the room has recovered and both peers are ready.
      const hostStart = hostWire.diagnostics.length;
      const guestStart = guestWire.diagnostics.length;
      const paired = () => [hostWire.diagnostics.slice(hostStart), guestWire.diagnostics.slice(guestStart)];
      const prior = transport === 'websocket' ? [{ via: transport, result: 438 }] : [];
      if (transport === 'websocket') {
        await injectIceError(host, 438);
        await expect.poll(paired).toEqual([prior, []]);
      }
      const expected = [[...prior, { via: transport, result: 701 }], [{ via: transport, result: 701 }]];
      await Promise.all([injectIceError(host), injectIceError(guest)]);
      await expect.poll(paired).toEqual(expected);
      const energy = await receivedEnergy(guest);
      await expect.poll(() => receivedEnergy(guest)).toBeGreaterThan(energy);
      await expect(host.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
      await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync');
      expect(paired()).toEqual(expected);
      for (const wire of [hostWire, guestWire]) {
        expect(wire.leaked).toBe(false);
        expect(wire.diagnostics.map(({ result }) => result)).not.toContain('invalid');
      }
    } finally {
      await guest.close();
    }
  });
}
