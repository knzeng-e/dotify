import { expect, test, type Page } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';
import { installMediaSessionProbe } from './fixtures/mediaSessionProbe';

test.beforeEach(async ({ page }) => {
  // The neighbouring fixture has a synthetic IPFS reference. Its prefetch
  // must not involve a public gateway in a local audio test.
  await page.route('https://**', route => route.abort());
});

async function instrumentOutput(page: Page) {
  await page.addInitScript(() => {
    const captures: { context: AudioContext; input: AudioNode; rms: () => number; frequency: () => number }[] = [];
    Reflect.set(window, '__hostOutputs', captures);
    // Parameters<AudioNode['connect']> alone keeps only the AudioParam overload.
    type Connection = [AudioNode, number?, number?] | [AudioParam, number?];
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: Connection) => AudioNode | void;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: Connection) {
      const destination = args[0];
      if (this instanceof MediaElementAudioSourceNode && destination instanceof AudioNode) {
        const context = this.context as AudioContext;
        const existing = captures.find(item => item.context === context);
        if (existing) existing.input = destination;
        else captures.push({ context, input: destination, rms: () => -1, frequency: () => -1 });
      }
      if (destination === this.context.destination) {
        const capture = captures.find(item => item.context === this.context);
        if (capture) {
          const analyser = this.context.createAnalyser();
          connect.call(this, analyser);
          const samples = new Float32Array(analyser.fftSize);
          capture.rms = () => {
            analyser.getFloatTimeDomainData(samples);
            return Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
          };
          const spectrum = new Float32Array(analyser.frequencyBinCount);
          capture.frequency = () => {
            analyser.getFloatFrequencyData(spectrum);
            let peak = 0;
            for (let index = 1; index < spectrum.length; index++) if (spectrum[index] > spectrum[peak]) peak = index;
            return (peak * capture.context.sampleRate) / analyser.fftSize;
          };
        }
      }
      return Reflect.apply(connect, this, args);
    } as AudioNode['connect'];
  });
}

test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const snapshot = await page
    .evaluate(async () => {
      const path = '/src/features/player/audioOutputLifecycle.ts';
      const { audioOutputObservations } = await import(path);
      return {
        audio: [...document.querySelectorAll('audio')].map(audio => ({
          paused: audio.paused,
          ended: audio.ended,
          muted: audio.muted,
          volume: audio.volume,
          readyState: audio.readyState,
          time: audio.currentTime,
          error: audio.error?.code
        })),
        outputs: Reflect.get(window, '__hostOutputs')?.map((output: { context: AudioContext; input: GainNode; rms: () => number }) => ({
          state: output.context.state,
          time: output.context.currentTime,
          gain: output.input.gain?.value,
          rms: output.rms()
        })),
        observations: audioOutputObservations()
      };
    })
    .catch(() => null);
  if (snapshot) {
    const path = info.outputPath('host-output-state.json');
    writeFileSync(path, JSON.stringify(snapshot, null, 2));
    await info.attach('host-output-state', { path, contentType: 'application/json' });
  }
});

async function openRoom(page: Page, autoplay = false, delayed = false) {
  await page.goto(
    `/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eCapture=web-audio&e2eAutoplay=${autoplay ? 'on' : 'off'}${delayed ? '&e2eTrackDelay=on' : ''}`
  );
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select E2E Public Room Track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Mobile host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  await expect(page.locator('.transport-play')).toBeEnabled();
  // With autoplay enabled, wait for playback to start before pausing it.
  // A one-time visibility snapshot can race the asynchronous Room handoff.
  if (autoplay) {
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
  }
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
}

test('mobile host silences residual audio, switches while paused and resumes the selected track', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await instrumentOutput(page);
  await openRoom(page, true);
  const audio = page.locator('audio.native-player-source').first();
  const rms = () => page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1)?.rms() ?? -1);
  const frequency = () => page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1)?.frequency() ?? -1);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(rms).toBeGreaterThan(0.01);
  await expect.poll(frequency).toBeGreaterThan(410);
  expect(await frequency()).toBeLessThan(470);

  // Simulate an engine still producing residual frames after media.pause().
  // The output gate, rather than the browser's pause behavior, must stop them.
  await page.evaluate(() => {
    const capture = Reflect.get(window, '__hostOutputs').at(-1);
    const residual = capture.context.createOscillator();
    residual.connect(capture.input);
    residual.start();
    Reflect.set(window, '__retiredHostAudio', document.querySelector('audio.native-player-source'));
  });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(rms).toBeLessThan(0.0001);
  await page.waitForTimeout(300);
  expect(await rms()).toBeLessThan(0.0001);

  await page.getByRole('button', { name: 'Next track', exact: true }).click();
  await expect(page.locator('.track-copy h2')).toHaveText('Second room track');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(audio).toHaveJSProperty('paused', true);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__hostOutputs')[0].context.state)).toBe('closed');
  expect(await page.evaluate(() => (Reflect.get(window, '__retiredHostAudio') as HTMLAudioElement).getAttribute('src'))).toBeNull();
  await page.waitForTimeout(300);
  await expect(audio).toHaveJSProperty('paused', true);

  // Mobile hosts may suspend Web Audio independently of the media element.
  await page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1).context.suspend());
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(audio).toHaveJSProperty('paused', false);
  await expect.poll(rms).toBeGreaterThan(0.01);
  await expect(page.locator('.track-copy h2')).toHaveText('Second room track');
  await expect.poll(frequency).toBeGreaterThan(630);
  expect(await frequency()).toBeLessThan(690);
  await audio.evaluate((element: HTMLAudioElement) => {
    element.currentTime = 1;
  });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Previous track', exact: true }).click();
  await expect(page.locator('.track-copy h2')).toHaveText('E2E Public Room Track');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(audio).toHaveJSProperty('paused', true);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(rms).toBeGreaterThan(0.01);
  await expect.poll(frequency).toBeGreaterThan(410);
  expect(await frequency()).toBeLessThan(470);
  await page.screenshot({ path: testInfo.outputPath('mobile-host-playing.png'), animations: 'disabled' });
});

test('a delayed capture fetch cannot replace the newer paused selection', async ({ page }) => {
  // WebKit can label the media request and fetch alike. Hold only the
  // explicit Room copy until the host has returned to the original track.
  await page.addInitScript(() => {
    const load = window.fetch.bind(window);
    const gate = new Promise<void>(resolve => Reflect.set(window, '__finishCapture', resolve));
    window.fetch = async (...args) => {
      const response = await load(...args);
      if (args[0] !== '/__dotify_e2e__/room-sequence.wav') return response;
      const read = response.blob.bind(response);
      response.blob = async () => {
        const blob = await read();
        Reflect.set(window, '__readingCapture', true);
        await gate;
        Reflect.set(window, '__readCapture', true);
        return blob;
      };
      return response;
    };
  });
  let wave = Buffer.alloc(0);
  await page.route('**/__dotify_e2e__/room-sequence.wav', route => route.fulfill({ contentType: 'audio/wav', body: wave }));
  await openRoom(page, false, true);
  const audio = page.locator('audio.native-player-source').first();
  const original = await audio.getAttribute('src');
  wave = Buffer.from(original!.split(',')[1], 'base64');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Next track', exact: true }).click();
  await page.waitForFunction(() => Reflect.get(window, '__readingCapture'));
  await page.getByRole('button', { name: 'Previous track', exact: true }).click();
  await expect(page.locator('.track-copy h2')).toHaveText('E2E Public Room Track');
  await page.evaluate(() => Reflect.get(window, '__finishCapture')());
  await page.waitForFunction(() => Reflect.get(window, '__readCapture'));
  await expect(audio).toHaveAttribute('src', original!);
  await expect(audio).toHaveJSProperty('paused', true);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(audio).toHaveJSProperty('paused', false);
  await expect(audio).toHaveAttribute('src', original!);
});

test('opening a room with another track re-arms playback after a solo pause', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eCatalog=sequence&e2eAutoplay=on');
  const audio = page.locator('audio.native-player-source').first();

  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
  await expect(audio).toHaveJSProperty('paused', false);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(audio).toHaveJSProperty('paused', true);

  await page.getByRole('button', { name: 'Back to Music', exact: true }).click();
  await page.getByRole('button', { name: 'Rooms', exact: true }).click();
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByRole('button', { name: 'Select Second room track', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Paused mobile host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();

  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  await expect(page.locator('.track-copy h2')).toHaveText('Second room track');
  await expect(audio).toHaveJSProperty('paused', false);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
});

for (const pause of ['transport', 'native'] as const)
  test(`opening the current paused track in a Room preserves its ${pause} pause`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eAutoplay=on');
    await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    const audio = page.locator('audio.native-player-source').first();
    await expect(audio).toHaveJSProperty('paused', false);
    if (pause === 'transport') await page.getByRole('button', { name: 'Pause', exact: true }).click();
    else await audio.evaluate((element: HTMLAudioElement) => element.pause());
    await expect(audio).toHaveJSProperty('paused', true);
    const position = await audio.evaluate((element: HTMLAudioElement) => element.currentTime);
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByLabel('Your name or nickname').fill('Paused host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
    await expect(audio).toHaveJSProperty('paused', true);
    await page.waitForTimeout(250);
    expect(await audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeCloseTo(position, 1);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(audio).toHaveJSProperty('paused', false);
  });

for (const pause of ['system', 'native'] as const)
  test(`a ${pause} pause rejects an unsolicited foreground play until explicit Play`, async ({ page, isMobile }) => {
    await installMediaSessionProbe(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async (text: string) => {
            Reflect.set(window, '__supportCopy', text);
          }
        }
      });
    });
    await page.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eAutoplay=on');
    await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    const audio = page.locator('audio.native-player-source').first();
    await expect(audio).toHaveJSProperty('paused', false);
    if (pause === 'system') await page.evaluate(() => Reflect.get(window, '__TEST_MUSIC_SESSION__').handlers.pause({ action: 'pause' }));
    else await audio.evaluate((element: HTMLAudioElement) => element.pause());
    await expect(audio).toHaveJSProperty('paused', true);
    const position = await audio.evaluate((element: HTMLAudioElement) => element.currentTime);
    // Controlled Host fault: foreground completion attempts play without a new
    // registered Play command. This does not claim to emulate iOS locking.
    await page.evaluate(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await document
        .querySelector('audio')!
        .play()
        .catch(() => undefined);
    });
    await expect(audio).toHaveJSProperty('paused', true);
    await page.waitForTimeout(250);
    expect(await audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeCloseTo(position, 1);
    await page.evaluate(() => Reflect.get(window, '__TEST_MUSIC_SESSION__').handlers.play({ action: 'play' }));
    await expect(audio).toHaveJSProperty('paused', false);

    // Copy before reloading. A native element pause is not a Media Session command.
    if (isMobile) await page.getByRole('button', { name: 'Back to Music', exact: true }).click();
    await page.getByRole('button', { name: 'You', exact: true }).click();
    await page.getByRole('button', { name: 'About Dotify', exact: true }).click();
    expect(await page.evaluate(() => Reflect.get(window, '__supportCopy'))).toBeUndefined();
    await page.getByRole('button', { name: 'Copy support report', exact: true }).click();
    const text = await page.evaluate(() => Reflect.get(window, '__supportCopy'));
    const commands = JSON.parse(text).commands;
    expect(commands).toEqual((pause === 'system' ? ['pause', 'play'] : ['play']).map(action => ({ action, timestamp: expect.any(Number) })));
    expect(text).not.toContain('E2E Public Room Track');
  });

test('room colors stay consistent between desktop and mobile in either system theme', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openRoom(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.mouse.move(0, 0);
  const colors = () =>
    page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const shell = getComputedStyle(document.querySelector('.app-shell')!);
      const backdrop = shell.backgroundColor === 'rgba(0, 0, 0, 0)' ? getComputedStyle(document.body) : shell;
      return {
        tokens: ['--canvas', '--ink', '--action', '--aura-a', '--aura-b', '--aura-accent'].map(name => style.getPropertyValue(name)),
        canvas: backdrop.backgroundColor,
        background: backdrop.backgroundImage,
        aura: getComputedStyle(document.querySelector('.app-shell > .aura-bg')!).backgroundImage,
        play: getComputedStyle(document.querySelector('.transport-play')!).backgroundColor
      };
    });
  const desktop = await colors();
  await page.screenshot({ path: testInfo.outputPath('desktop-colors.png'), animations: 'disabled' });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await colors()).toEqual(desktop);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`mobile-colors-${colorScheme}.png`), animations: 'disabled' });
  }
});

test('re-preparing a playing managed source for a room retains its position', async ({ page }) => {
  // Two real media sources and a signalling handshake share the CI runner.
  // Keep the default per-assertion deadline after the Room is acknowledged.
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eCapture=web-audio&e2eAutoplay=on', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^Play E2E Public Room Track by/ }).click();
  const audio = page.locator('audio.native-player-source').first();
  await expect(audio).toHaveJSProperty('paused', false);
  await audio.evaluate(async (audio: HTMLAudioElement) => {
    // The E2E PCM source supplies the real media clock; ownership marks the
    // managed → compatibility selection branch without a device/user-agent fake.
    const modulePath = '/src/features/catalog/streamingMediaSource.ts';
    const { ownManagedAudioUrl } = await import(modulePath);
    ownManagedAudioUrl(audio.getAttribute('src')!, new AbortController().signal);
    audio.currentTime = 23;
    Reflect.set(window, '__beforeRoomCapture', audio);
  });
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Continuing host');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  await expect
    .poll(() =>
      audio.evaluate((source: HTMLAudioElement) => ({
        replaced: source !== Reflect.get(window, '__beforeRoomCapture'),
        resumed: !source.paused && source.currentTime >= 23
      }))
    )
    .toEqual({ replaced: true, resumed: true });
});

async function openRemoteTrackCatalog(page: Page) {
  // Exercise the existing compressed fixture through the real normalization graph.
  // PCM data-URL capture is not a reliable energy probe on WebKit.
  await page.route('**/__dotify_e2e__/room-sequence.wav', route =>
    route.fulfill({
      contentType: 'audio/mpeg',
      body: readFileSync('e2e/fixtures/continuity-tone.mp3')
    })
  );
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eCatalog=sequence&e2eCapture=web-audio&e2eAutoplay=on&e2eTrackDelay=on');
  await page.evaluate(async () => {
    const modulePath = '/src/features/player/audioNormalization.ts';
    const { registerAudioGain } = await import(modulePath);
    registerAudioGain('/__dotify_e2e__/room-sequence.wav', 0);
  });
}

test('opening a Room from a paused solo URL prepares the same track at its position', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await instrumentOutput(page);
  await openRemoteTrackCatalog(page);
  await page.getByRole('button', { name: /^Play Second room track by/ }).click();
  const audio = page.locator('audio.native-player-source').first();
  await expect(audio).toHaveJSProperty('paused', false);
  // Use elapsed playback. A plain 200 response may not support byte-range seeking.
  await expect.poll(() => audio.evaluate((current: HTMLAudioElement) => current.currentTime)).toBeGreaterThan(0.5);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(audio).toHaveAttribute('src', '/__dotify_e2e__/room-sequence.wav');
  await expect(audio).toHaveJSProperty('paused', true);
  const position = await audio.evaluate((current: HTMLAudioElement) => current.currentTime);
  expect(position).toBeGreaterThan(0.5);
  await page.getByRole('button', { name: 'Open a room', exact: true }).click();
  await page.getByLabel('Your name or nickname').fill('Same title');
  await page.getByRole('button', { name: 'Open the room', exact: true }).click();
  await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
  await expect(audio).toHaveAttribute('src', /^blob:/);
  await expect
    .poll(() => audio.evaluate((current: HTMLAudioElement) => ({ paused: current.paused, position: current.currentTime })))
    .toEqual({ paused: true, position: expect.closeTo(position, 1) });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.cover')).toHaveAttribute('data-live', 'true');
  await expect.poll(() => page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1)?.rms() ?? -1)).toBeGreaterThan(0.01);
});

for (const paused of [false, true]) {
  test(`closing a room preserves the host's ${paused ? 'paused' : 'playing'} source and solo output`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 320, height: 844 });
    await instrumentOutput(page);
    // Let admission finish before the capture copy on one of the two paths.
    // WebKit can label both the element and fetch requests as "other".
    if (paused) {
      await page.addInitScript(() => {
        const request = window.fetch.bind(window);
        const admitted = new Promise<void>(resolve => {
          Reflect.set(window, '__admitCapture', resolve);
        });
        window.fetch = async (...args) => {
          if (args[0] === '/__dotify_e2e__/room-sequence.wav') await admitted;
          return request(...args);
        };
      });
    }
    await openRemoteTrackCatalog(page);
    await page.getByRole('button', { name: 'Open a room', exact: true }).click();
    await page.getByRole('button', { name: 'Select Second room track', exact: true }).click();
    await page.getByLabel('Your name or nickname').fill('Continuing host');
    await page.getByRole('button', { name: 'Open the room', exact: true }).click();
    await expect(page.getByTestId('room-code')).toHaveText(/[A-Z0-9]{4,}/);
    if (paused) await page.evaluate(() => Reflect.get(window, '__admitCapture')());
    const audio = page.locator('audio.native-player-source').first();
    const rms = () => page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1)?.rms() ?? -1);
    await expect.poll(rms).toBeGreaterThan(0.01);
    // Initial local output can play before the asynchronous URL-to-Blob capture
    // handoff finishes. Compare the source owned by the ready Room, not that
    // deliberately replaced preparation node (particularly on CI WebKit).
    await expect(page.locator('.cover')).toHaveAttribute('data-live', 'true');
    await expect(audio).toHaveAttribute('src', /^blob:/);
    await audio.evaluate((element: HTMLAudioElement) => {
      element.currentTime = 3;
      Reflect.set(window, '__continuingAudio', element);
    });
    if (paused) await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await page.getByRole('button', { name: 'Room menu', exact: true }).click();
    await page.getByRole('button', { name: 'Close room', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Close this room?' });
    await expect(dialog).toBeVisible();
    await expect(audio).toHaveJSProperty('paused', paused);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('room-exit-choices.png'), animations: 'disabled' });
    await dialog.getByRole('button', { name: 'Close room and keep listening', exact: true }).click();
    await expect(page.locator('.player-dock-room')).toHaveCount(0);
    await expect(page.locator('.player-dock')).toBeVisible();
    expect(await audio.evaluate(element => element === Reflect.get(window, '__continuingAudio'))).toBe(true);
    await expect(audio).toHaveJSProperty('paused', paused);
    expect(await audio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThanOrEqual(3);
    if (paused) {
      await expect.poll(rms).toBeLessThan(0.0001);
      await page.locator('.player-dock').getByRole('button', { name: 'Play', exact: true }).click();
    }
    await expect.poll(rms).toBeGreaterThan(0.01);
    // Closing the solo player really ends this output generation, even if its
    // context was suspended by the phone. A subsequent selection starts fresh.
    await page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1).context.suspend());
    await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, '__hostOutputs').at(-1).context.state)).toBe('closed');
    expect(await page.evaluate(() => (Reflect.get(window, '__continuingAudio') as HTMLAudioElement).getAttribute('src'))).toBeNull();
    await page.evaluate(() => {
      const starts: string[] = [];
      Reflect.set(window, '__replayStarts', starts);
      window.addEventListener('dotify:host-audio-startup', event => {
        const { phase } = (event as CustomEvent).detail;
        if (phase === 'source-selected' || phase === 'media-playing') starts.push(phase);
      });
    });
    await page.getByRole('button', { name: /^Play Second room track by/ }).click();
    // Require one audible solo element. Observing the brief initial URL before
    // a stale Room copy replaces it must not pass the restart check.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const current = document.querySelector<HTMLAudioElement>('audio.native-player-source');
          const output = Reflect.get(window, '__hostOutputs').at(-1);
          return {
            fresh: !!current && current !== Reflect.get(window, '__continuingAudio'),
            source: current?.getAttribute('src'),
            playingFromStart: !!current && !current.paused && current.currentTime > 0 && current.currentTime < 5,
            running: output?.context.state,
            audible: output?.rms() > 0.01,
            starts: Reflect.get(window, '__replayStarts')
          };
        })
      )
      .toEqual({
        fresh: true,
        source: '/__dotify_e2e__/room-sequence.wav',
        playingFromStart: true,
        running: 'running',
        audible: true,
        starts: ['source-selected', 'media-playing']
      });
    const replay = await audio.elementHandle();
    await page.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(audio).toHaveJSProperty('paused', true);
    await expect.poll(rms).toBeLessThan(0.0001);
    expect(await audio.evaluate((element, previous) => element === previous, replay)).toBe(true);
    await expect(audio).toHaveAttribute('src', '/__dotify_e2e__/room-sequence.wav');
    expect(await page.evaluate(() => Reflect.get(window, '__replayStarts'))).toEqual(['source-selected', 'media-playing']);
  });
}
