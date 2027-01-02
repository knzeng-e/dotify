import { expect, test } from '@playwright/test';

function toneWav(frequency: number): Buffer {
  const sampleRate = 8_000;
  const dataLength = sampleRate * 60;
  const bytes = Buffer.alloc(44 + dataLength);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + dataLength, 4);
  bytes.write('WAVE', 8);
  bytes.write('fmt ', 12);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(sampleRate, 24);
  bytes.writeUInt32LE(sampleRate, 28);
  bytes.writeUInt16LE(1, 32);
  bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(dataLength, 40);
  for (let index = 0; index < dataLength; index += 1) {
    bytes[44 + index] = 128 + Math.round(32 * Math.sin((2 * Math.PI * frequency * index) / sampleRate));
  }
  return bytes;
}

for (const capture of ['standard', 'without-native-api', 'classic']) {
  test(`room audio survives next and home navigation with ${capture} capture`, async ({ browser }, testInfo) => {
    // Two peers, three decoded changes and both returns share this clock.
    // Keep the tighter join, tone and action limits on each individual step.
    test.setTimeout(60_000);
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext({ reducedMotion: 'no-preference' });
    try {
      if (capture === 'without-native-api')
        await hostContext.addInitScript(() => {
          Object.defineProperty(HTMLMediaElement.prototype, 'captureStream', { value: undefined, configurable: true });
          Object.defineProperty(HTMLMediaElement.prototype, 'mozCaptureStream', { value: undefined, configurable: true });
        });
      for (const context of [hostContext, guestContext])
        await context.addInitScript(() => {
          const Native = window.RTCPeerConnection;
          Reflect.set(window, '__continuityPeers', []);
          window.RTCPeerConnection = class extends Native {
            constructor(configuration?: RTCConfiguration) {
              super(configuration);
              Reflect.get(window, '__continuityPeers').push(this);
            }
          };
        });
      const host = await hostContext.newPage();
      await host.route('**/__dotify_e2e__/room-sequence.wav', async route => {
        await new Promise(resolve => setTimeout(resolve, 1_000));
        await route.fulfill({ contentType: 'audio/wav', body: toneWav(660) });
      });
      const classic = capture === 'classic';
      await host.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eCatalog=sequence&e2eAutoplay=on&e2eTrackDelay=on' + (classic ? '&ui=classic' : ''));
      if (!classic) await expect(host.locator('.lagon-hero')).toBeVisible();
      await host.getByRole('button', { name: 'Open a room', exact: true }).click();
      await host.getByRole('button', { name: 'Select E2E Public Room Track', exact: true }).click();
      const hostName = `Continuity ${capture}`;
      await host.getByLabel('Your name or nickname').fill(hostName);
      await host.getByRole('button', { name: 'Open the room', exact: true }).click();
      const code = host.getByTestId('room-code');
      await expect(code).toHaveText(/[A-Z0-9]{4,}/);
      const roomId = (await code.textContent())!.trim();
      // Measure one active source before opening the guest page. A different
      // foreground page can suspend a host that is still starting its graph.
      // Keep the two original readiness budgets and require the current
      // element to be playing when the clock advances.
      const hostAudio = host.locator('audio.native-player-source').first();
      try {
        await expect(hostAudio).toHaveJSProperty('paused', false);
        await expect
          .poll(() =>
            hostAudio.evaluate((audio: HTMLAudioElement) => ({
              paused: audio.paused,
              ready: audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA,
              started: audio.currentTime > 0
            }))
          )
          .toEqual({ paused: false, ready: true, started: true });
      } catch (error) {
        const events = await host
          .evaluate(async () => {
            const path = '/src/features/player/audioOutputLifecycle.ts';
            return (await import(path)).audioOutputObservations();
          })
          .catch(() => null);
        if (events) await testInfo.attach('host-audio-start', { body: JSON.stringify(events), contentType: 'application/json' });
        throw error;
      }
      const guest = await guestContext.newPage();
      await guest.goto(`/${classic ? '?ui=classic' : ''}#/rooms/${roomId}`);
      if (!classic) await expect(guest.locator('html')).toHaveAttribute('data-dotify-preview', 'lagon');
      await guest.getByLabel('Your name or nickname').fill('Continuous listener');
      await guest.getByRole('button', { name: 'Join and listen', exact: true }).click();
      await expect(guest.getByTestId('room-listener-sync')).toHaveText('In sync', { timeout: 20_000 });
      await guest.evaluate(async () => {
        const audio = document.querySelectorAll<HTMLAudioElement>('audio.native-player-source')[1];
        const stream = audio.srcObject as MediaStream;
        const context = new AudioContext();
        await context.resume();
        const analyser = context.createAnalyser();
        analyser.fftSize = 4096;
        context.createMediaStreamSource(stream).connect(analyser);
        // Keep the graph rendering without duplicating audible output.
        const gain = context.createGain();
        gain.gain.value = 0;
        analyser.connect(gain).connect(context.destination);
        const data = new Uint8Array(analyser.frequencyBinCount);
        Reflect.set(window, '__continuityStream', stream);
        Reflect.set(window, '__continuityContext', context);
        Reflect.set(window, '__continuityTone', () => {
          analyser.getByteFrequencyData(data);
          let peak = 0;
          for (let i = 1; i < data.length; i++) if (data[i] > data[peak]) peak = i;
          return data[peak] > 30 ? (peak * context.sampleRate) / analyser.fftSize : 0;
        });
      });
      const tone = () => guest.evaluate(() => Reflect.get(window, '__continuityTone')() as number);
      async function expectTone(frequency: number, phase: string) {
        try {
          await expect.poll(async () => Math.abs((await tone()) - frequency), { timeout: 12_000 }).toBeLessThan(25);
        } catch (error) {
          for (const page of [host, guest]) {
            const diagnostics = await page.evaluate(() => {
              const a = Array.from(document.querySelectorAll<HTMLAudioElement>('audio'));
              const ctx = Reflect.get(window, '__continuityContext') as AudioContext | undefined;
              const peers = Reflect.get(window, '__continuityPeers') as RTCPeerConnection[];
              return {
                title: document.querySelector('.track-copy h2')?.textContent,
                meter: [ctx?.state, ctx?.currentTime, Reflect.get(window, '__continuityTone')?.()],
                sameStream: Reflect.get(window, '__continuityStream') === a[1].srcObject,
                audio: a.map(x => ({
                  time: x.currentTime,
                  paused: x.paused,
                  muted: x.muted,
                  ready: x.readyState,
                  sourceTail: x.src.slice(-16),
                  tracks: (x.srcObject as MediaStream)?.getTracks().map(t => [t.id, t.enabled, t.readyState, t.muted])
                })),
                peers: peers.map(p => ({
                  state: p.connectionState,
                  ice: p.iceConnectionState,
                  gathering: p.iceGatheringState,
                  signaling: p.signalingState,
                  localCandidateCount: p.localDescription?.sdp?.split(/\r?\n/).filter(line => line.startsWith('a=candidate:')).length ?? 0,
                  remoteCandidateCount: p.remoteDescription?.sdp?.split(/\r?\n/).filter(line => line.startsWith('a=candidate:')).length ?? 0,
                  tracks: p.getSenders().map(s => [s.track?.id, s.track?.enabled, s.track?.readyState])
                })),
                metrics: window.__DOTIFY_E2E_ROOM_JOIN__
              };
            });
            await testInfo.attach(`${phase}-${page === host ? 'host' : 'guest'}-continuity`, {
              body: JSON.stringify(diagnostics),
              contentType: 'application/json'
            });
          }
          throw error;
        }
      }
      // A synchronized room clock is not proof that decoded RTP audio has
      // arrived. Use the same bounded frequency check as track transitions.
      await expectTone(440, 'startup');
      // These peers run on the same test machine with no public STUN/TURN.
      // Pin the direct host route: an mDNS name would reintroduce a runner's
      // multicast resolver dependency even though signaling/media are local.
      for (const page of [host, guest]) {
        const routes = await page.evaluate(() => {
          const peers = Reflect.get(window, '__continuityPeers') as RTCPeerConnection[];
          return peers.flatMap(peer => peer.localDescription?.sdp?.split(/\r?\n/).filter(line => line.startsWith('a=candidate:')) ?? []);
        });
        expect(routes.length).toBeGreaterThan(0);
        expect(routes.some(candidate => candidate.includes('.local'))).toBe(false);
      }
      const offers = await host.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.offers);
      await guest.evaluate(() => {
        const sleeves: string[] = [];
        document.addEventListener('animationstart', event => {
          if (event.animationName === 'sleeve-throw') sleeves.push(document.querySelector('.track-copy h2')?.textContent ?? '');
        });
        Reflect.set(window, '__guestSleeves', sleeves);
      });
      const heard: string[] = [];
      expect(await host.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.webAudioCaptures)).toBe(1);
      for (const [action, title, frequency] of [
        ['Next track', 'Second room track', 660],
        ['Previous track', 'E2E Public Room Track', 440],
        ['Next track', 'Second room track', 660]
      ] as const) {
        if (action === 'Previous track') {
          // Exercise a guest whose first rendered frame is later than the
          // whole normal animation. The sound must still arrive immediately.
          if (capture === 'without-native-api') {
            await guest.addStyleTag({ content: ".player-stage .cover[data-swipe-phase='throw'] > img { animation-delay: 650ms; }" });
          }
          // Previous intentionally restarts a track after its opening seconds.
          // This scenario checks history navigation, not that restart policy;
          // reset through the real transport so runner speed cannot change it.
          await host.getByRole('slider', { name: 'Seek', exact: true }).press('Home');
          await expect.poll(() => hostAudio.evaluate(audio => (audio as HTMLAudioElement).currentTime)).toBeLessThan(1);
        }
        await host.getByRole('button', { name: action, exact: true }).click();
        if (title === 'Second room track') {
          // The compact desktop room hides the cover status visually, but the
          // same state remains in the DOM. A resolved, permitted source must
          // still accept Play before metadata on gesture-gated mobile engines.
          await expect(host.locator('.remote-state')).toHaveText('Preparing audio');
          await expect(host.locator('.transport-progress > span').first()).toHaveText('0:00');
          await expect(host.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
          await expect(host.getByRole('button', { name: 'Next track', exact: true })).toBeEnabled();
          await expect(host.getByRole('button', { name: 'Previous track', exact: true })).toBeEnabled();
        }
        await expect(guest.locator('.track-copy h2')).toHaveText(title);
        await expect(host.locator('audio').first()).toHaveJSProperty('paused', false);
        await expectTone(frequency, action);
        heard.push(title);
        await expect.poll(() => guest.evaluate(() => Reflect.get(window, '__guestSleeves'))).toEqual(heard);
        await expect(guest.locator('.player-stage .cover')).not.toHaveAttribute('data-track-swipe');
        expect(
          await guest.evaluate(() => Reflect.get(window, '__continuityStream') === document.querySelectorAll<HTMLAudioElement>('audio')[1].srcObject)
        ).toBe(true);
      }
      expect(await host.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.offers)).toBe(offers);
      await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
      await expect(host.getByRole('heading', { level: 1, name: classic ? 'Listen together.' : 'Second room track', exact: true })).toBeVisible();
      await expect.poll(async () => Math.abs((await tone()) - 660)).toBeLessThan(25);
      // Returning through the persistent dock must retain hosting without public discovery.
      await host.getByRole('button', { name: 'Return to your room', exact: true }).click();
      await expect(code).toHaveText(roomId);
      await expect(host.locator('.room-live-chip')).toHaveText('Hosting');
      await expect.poll(async () => Math.abs((await tone()) - 660)).toBeLessThan(25);
      await host.getByRole('button', { name: 'Keep listening and browse', exact: true }).click();
      await host.getByRole('link', { name: 'Dotify home', exact: true }).click();
      await expect(host.getByRole('heading', { level: 1, name: classic ? 'Listen together.' : 'Second room track', exact: true })).toBeVisible();
      await expect(host.getByRole('button', { name: /Toile · Le fil/ })).toHaveCount(0);
      if (!classic) await expect(host.getByRole('button', { name: 'Back to room' })).toBeVisible();
      await host.getByRole('button', { name: 'Return to your room', exact: true }).click();
      await expect(code).toHaveText(roomId);
      await expect(host.locator('.room-live-chip')).toHaveText('Hosting');
      await expect.poll(async () => Math.abs((await tone()) - 660)).toBeLessThan(25);
    } finally {
      await guestContext.close();
      await hostContext.close();
    }
  });
}
