import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

type AudioStartupSnapshot = {
  streaming: Array<{ phase: string; elapsedMs: number }>;
  host: Array<{ phase: string; attemptId: string; elapsedMs: number; terminalReason?: string }>;
  latestMediaPlayingMs: number | null;
};

declare global {
  interface Window {
    __DOTIFY_AUDIO_STARTUP__?: {
      snapshot: () => AudioStartupSnapshot;
      clear: () => void;
    };
  }
}

async function readStartupSnapshot(page: Page) {
  return page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.snapshot());
}

test('audio startup telemetry is retained for QA in the browser', async ({ page }) => {
  await page.goto('/?e2eRoom=public');

  await expect.poll(() => page.evaluate(() => typeof window.__DOTIFY_AUDIO_STARTUP__?.snapshot === 'function')).toBe(true);

  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());
  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
  await expect.poll(async () => (await readStartupSnapshot(page))?.host.some(metric => metric.phase === 'playback-intent')).toBe(true);

  await page.evaluate(() => {
    window.__DOTIFY_AUDIO_STARTUP__?.clear();
    window.dispatchEvent(
      new CustomEvent('dotify:streaming-startup', {
        detail: {
          phase: 'first-object-ready',
          audioRef: 'dotify:enc:v3:key-v2:ipfs://QmJ7fA5bNjqk4JzEfAoEv9TNLx4Wc7m5pMQYUY91dGfGmL',
          cid: 'bafy-audio',
          elapsedMs: 317.4,
          timestamp: Date.now(),
          gatewayUrl: 'https://gateway.example/ipfs/bafy-audio',
          objectBytes: 513,
          segmentIndex: 0,
          fromCache: false
        }
      })
    );
    window.dispatchEvent(
      new CustomEvent('dotify:host-audio-startup', {
        detail: {
          phase: 'media-playing',
          attemptId: 'synthetic-a',
          source: 'data:audio/wav;base64,test',
          elapsedMs: 821.6,
          timestamp: Date.now(),
          durationSeconds: 2
        }
      })
    );
  });

  const streamingSnapshot = await readStartupSnapshot(page);
  expect(streamingSnapshot?.streaming).toEqual([expect.objectContaining({ phase: 'first-object-ready', elapsedMs: 317.4 })]);
  expect(streamingSnapshot?.host).toEqual(expect.arrayContaining([expect.objectContaining({ phase: 'media-playing', elapsedMs: 821.6 })]));
  expect(streamingSnapshot?.latestMediaPlayingMs).toBe(821.6);
});

test('resuming an already loaded track records a fresh warm startup attempt', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eSync=on&e2eAutoplay=on');

  const trackAction = page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ });
  await trackAction.click();
  const audio = page.locator('audio.native-player-source').first();
  await expect(audio).toHaveJSProperty('paused', false);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(audio).toHaveJSProperty('paused', true);

  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await trackAction.click();
  await expect(audio).toHaveJSProperty('paused', false);

  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.map(metric => metric.phase))
    .toEqual(expect.arrayContaining(['playback-intent', 'media-playing']));

  const snapshot = await readStartupSnapshot(page);
  const playbackIntentIndex = snapshot?.host.findIndex(metric => metric.phase === 'playback-intent') ?? -1;
  const mediaPlayingIndex = snapshot?.host.findIndex(metric => metric.phase === 'media-playing') ?? -1;
  expect(playbackIntentIndex).toBeGreaterThanOrEqual(0);
  expect(mediaPlayingIndex).toBeGreaterThan(playbackIntentIndex);
  expect(snapshot?.latestMediaPlayingMs).not.toBeNull();
});

test('autoplay rejection terminates a new-source startup attempt', async ({ page }) => {
  await page.addInitScript(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    Reflect.set(window, '__dotifyRejectNextHostPlay', true);
    HTMLMediaElement.prototype.play = function () {
      const hostAudio = document.querySelector('audio.native-player-source');
      if (this === hostAudio && Reflect.get(window, '__dotifyRejectNextHostPlay')) {
        Reflect.set(window, '__dotifyRejectNextHostPlay', false);
        return Promise.reject(new DOMException('Autoplay blocked for test', 'NotAllowedError'));
      }
      return nativePlay.call(this);
    };
  });
  await page.goto('/?e2eRoom=public&e2eAutoplay=on');
  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());

  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.map(metric => metric.phase))
    .toEqual(expect.arrayContaining(['playback-intent', 'metadata-ready', 'error']));

  const phases = (await readStartupSnapshot(page))?.host.map(metric => metric.phase) ?? [];
  expect(phases.indexOf('error')).toBeGreaterThan(phases.indexOf('playback-intent'));
  expect(phases).not.toContain('media-playing');
});

test('a late play rejection cannot fail the replacement startup', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eCatalog=sequence');
  await page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();

  await page.evaluate(() => {
    const nativePlay = HTMLMediaElement.prototype.play;
    let deferFirstHostPlay = true;
    HTMLMediaElement.prototype.play = function () {
      const hostAudio = document.querySelector('audio.native-player-source');
      if (this === hostAudio && deferFirstHostPlay) {
        deferFirstHostPlay = false;
        return new Promise<void>((_resolve, reject) => {
          Reflect.set(window, '__dotifyRejectOldHostPlay', () => reject(new DOMException('Old source failed late', 'NotAllowedError')));
        });
      }
      return nativePlay.call(this);
    };
  });
  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());

  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(() => page.evaluate(() => typeof Reflect.get(window, '__dotifyRejectOldHostPlay') === 'function')).toBe(true);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'playback-intent').length).toBe(2);

  const replacementAttemptId = (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'playback-intent').at(-1)?.attemptId;
  expect(replacementAttemptId).toBeTruthy();
  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'media-playing'))
    .toBe(true);

  await page.evaluate(() => (Reflect.get(window, '__dotifyRejectOldHostPlay') as (() => void) | undefined)?.());
  await page.waitForTimeout(100);

  const host = (await readStartupSnapshot(page))?.host ?? [];
  expect(host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'media-playing')).toBe(true);
  expect(host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'error')).toBe(false);
});

test('a native error from a retired media element cannot fail its replacement', async ({ page }) => {
  // Use the 60-second fixture so natural completion cannot navigate away
  // while the test selects the replacement from the music catalogue.
  await page.goto('/?e2eRoom=public&e2eCatalog=sequence&e2eSync=on&e2eAutoplay=on');
  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
  await expect(page.locator('audio.native-player-source').first()).toHaveJSProperty('paused', false);
  await page.evaluate(() => {
    Reflect.set(window, '__dotifyRetiredHostAudio', document.querySelector('audio.native-player-source'));
    window.__DOTIFY_AUDIO_STARTUP__?.clear();
  });

  await page.getByRole('button', { name: 'Music', exact: true }).click();
  const replacement = page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ });
  await replacement.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }));
  await replacement.click();
  await expect(page.getByRole('heading', { name: 'Second room track', exact: true })).toBeVisible();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const retired = Reflect.get(window, '__dotifyRetiredHostAudio');
        const current = document.querySelector('audio.native-player-source');
        return Boolean(retired && current && retired !== current);
      })
    )
    .toBe(true);

  const replacementAttemptId = (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'source-selected').at(-1)?.attemptId;
  expect(replacementAttemptId).toBeTruthy();
  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'media-playing'))
    .toBe(true);

  await page.evaluate(() => {
    const retired = Reflect.get(window, '__dotifyRetiredHostAudio') as HTMLAudioElement | undefined;
    retired?.dispatchEvent(new Event('error'));
  });
  await page.waitForTimeout(100);

  const host = (await readStartupSnapshot(page))?.host ?? [];
  expect(host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'media-playing')).toBe(true);
  expect(host.some(metric => metric.attemptId === replacementAttemptId && metric.phase === 'error')).toBe(false);
});

test('repeat remains applied when a new host media generation replaces the track', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eCatalog=sequence');
  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();

  const repeat = page.getByRole('button', { name: 'Repeat this track', exact: true });
  await repeat.click();
  await expect(repeat).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      page
        .locator('audio.native-player-source')
        .first()
        .evaluate((audio: HTMLAudioElement) => audio.loop)
    )
    .toBe(true);

  await page.evaluate(() => Reflect.set(window, '__dotifyRepeatHostAudio', document.querySelector('audio.native-player-source')));
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const previous = Reflect.get(window, '__dotifyRepeatHostAudio');
        const current = document.querySelector('audio.native-player-source');
        return Boolean(previous && current && previous !== current);
      })
    )
    .toBe(true);
  await expect(repeat).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      page
        .locator('audio.native-player-source')
        .first()
        .evaluate((audio: HTMLAudioElement) => audio.loop)
    )
    .toBe(true);
});

test('replacing a pending track terminates its startup attempt before the next intent', async ({ page }) => {
  let releaseMediaRequest = () => undefined;
  const mediaRequestGate = new Promise<void>(resolve => {
    releaseMediaRequest = resolve;
  });
  await page.route('**/__dotify_e2e__/room-sequence.wav', async route => {
    await mediaRequestGate;
    return route.abort();
  });

  try {
    await page.goto('/?e2eRoom=public&e2eCatalog=sequence&e2eTrackDelay=on');
    await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());

    await page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();
    await expect.poll(async () => (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'playback-intent').length).toBe(1);

    await page.getByRole('button', { name: 'Music', exact: true }).click();
    await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    await expect.poll(async () => (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'playback-intent').length).toBe(2);

    const phases = (await readStartupSnapshot(page))?.host.map(metric => metric.phase) ?? [];
    const firstIntent = phases.indexOf('playback-intent');
    const cancellation = phases.indexOf('error', firstIntent + 1);
    const replacementIntent = phases.indexOf('playback-intent', firstIntent + 1);
    expect(cancellation).toBeGreaterThan(firstIntent);
    expect(cancellation).toBeLessThan(replacementIntent);
  } finally {
    releaseMediaRequest();
  }
});

test('canplay keeps cancellation armed until the track reaches a terminal event', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eCatalog=sequence');
  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());

  await page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();
  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.map(metric => metric.phase))
    .toEqual(expect.arrayContaining(['playback-intent', 'source-selected', 'metadata-ready']));
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  expect((await readStartupSnapshot(page))?.host.map(metric => metric.phase)).not.toContain('media-playing');

  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
  await expect.poll(async () => (await readStartupSnapshot(page))?.host.filter(metric => metric.phase === 'playback-intent').length).toBe(2);

  const phases = (await readStartupSnapshot(page))?.host.map(metric => metric.phase) ?? [];
  const firstIntent = phases.indexOf('playback-intent');
  const cancellation = phases.indexOf('error', firstIntent + 1);
  const replacementIntent = phases.indexOf('playback-intent', firstIntent + 1);
  expect(cancellation).toBeGreaterThan(firstIntent);
  expect(cancellation).toBeLessThan(replacementIntent);
});

test('Previous stays available during a slow Next and the final direction wins', async ({ page }) => {
  let releaseMediaRequest!: () => void;
  const gate = new Promise<void>(resolve => {
    releaseMediaRequest = resolve;
  });
  await page.route('**/__dotify_e2e__/room-sequence.wav', async route => {
    await gate;
    await route.abort();
  });
  try {
    await page.goto('/?e2eRoom=public&e2eCatalog=sequence&e2eTrackDelay=on&e2eSync=on&e2eAutoplay=on');
    await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    const audio = page.locator('audio.native-player-source').first();
    await expect(audio).toHaveJSProperty('paused', false);
    await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.getByRole('button', { name: 'Next track', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Second room track', exact: true })).toBeVisible();
      // The permitted URL is resolved; Play must remain usable even while the
      // engine is waiting for metadata. Previous must still cancel this source.
      await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
      await page.getByRole('button', { name: 'Previous track', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'E2E Public Room Track', exact: true })).toBeVisible();
      await expect(audio).toHaveJSProperty('paused', false);
    }
    releaseMediaRequest();
    await page.waitForTimeout(200);
    const host = (await readStartupSnapshot(page))?.host ?? [];
    const intents = host.filter(metric => metric.phase === 'playback-intent');
    expect(intents).toHaveLength(4);
    for (const cancelled of [intents[0], intents[2]]) {
      expect(
        host.some(metric => metric.attemptId === cancelled.attemptId && metric.phase === 'error' && metric.terminalReason === 'selection-interrupted')
      ).toBe(true);
      expect(host.some(metric => metric.attemptId === cancelled.attemptId && metric.phase === 'media-playing')).toBe(false);
    }
    expect(host.some(metric => metric.attemptId === intents[3].attemptId && metric.phase === 'media-playing')).toBe(true);
    await expect(audio).toHaveJSProperty('paused', false);
  } finally {
    releaseMediaRequest();
  }
});

test('muted playback cannot satisfy a first-sound measurement', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eCatalog=sequence');

  await page.getByRole('button', { name: /^Play Second room track by Dotify Room Host,/ }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Mute', exact: true }).click();

  await page.evaluate(() => window.__DOTIFY_AUDIO_STARTUP__?.clear());
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect
    .poll(async () => (await readStartupSnapshot(page))?.host.map(metric => metric.phase))
    .toEqual(expect.arrayContaining(['playback-intent', 'error']));

  const phases = (await readStartupSnapshot(page))?.host.map(metric => metric.phase) ?? [];
  expect(phases).not.toContain('media-playing');
});

test('the readiness panel captures a candidate-bound first-sound sample without media identifiers', async ({ page }) => {
  await page.goto('/?e2eRoom=public&e2eReadiness=true');
  await page.getByRole('button', { name: 'You', exact: true }).click();

  const panel = page.locator('[aria-labelledby="first-sound-evidence-title"]');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Use this candidate' }).click();
  await panel.getByLabel('Tested surface').selectOption('standalone-chrome');
  await panel.getByLabel('Device class').selectOption('desktop');
  await panel.getByLabel('Operating system').selectOption('linux');
  await panel.getByLabel('Browser family').selectOption('chrome');
  await panel.getByLabel('Connection profile').selectOption('ethernet');
  await panel.getByRole('button', { name: 'Use this test profile' }).click();
  await panel.getByLabel('Listening flow').selectOption('free');
  await panel.getByLabel('Cache condition').selectOption('cold');
  await panel.getByRole('button', { name: 'Start sample' }).click();

  await page.evaluate(() => {
    const timestamp = Date.now();
    window.dispatchEvent(
      new CustomEvent('dotify:host-audio-startup', {
        detail: { phase: 'playback-intent', accessClass: 'free', attemptId: 'evidence-a', source: 'private-track-id', elapsedMs: 0, timestamp }
      })
    );
    window.dispatchEvent(
      new CustomEvent('dotify:streaming-startup', {
        detail: {
          phase: 'first-object-ready',
          audioRef: 'dotify:enc:v3:key-v2:ipfs://QmD6sw5ZNci1GorvBeQV3W8B6fD8GbCLyVVzEe27hV4dvc',
          cid: 'private-cid',
          elapsedMs: 300,
          timestamp,
          gatewayUrl: 'https://private-gateway.example/ipfs/private-cid',
          objectBytes: 300
        }
      })
    );
    window.dispatchEvent(
      new CustomEvent('dotify:host-audio-startup', {
        detail: { phase: 'source-selected', attemptId: 'evidence-a', source: 'blob:private-source', elapsedMs: 0, timestamp }
      })
    );
    window.dispatchEvent(
      new CustomEvent('dotify:host-audio-startup', {
        detail: {
          phase: 'media-playing',
          attemptId: 'evidence-a',
          source: 'blob:private-source',
          elapsedMs: 312,
          timestamp,
          durationSeconds: 10
        }
      })
    );
  });

  await panel.getByRole('button', { name: 'I hear the music / capture error' }).click();
  await expect(panel.getByText('1 sanitized sample')).toBeVisible();

  const stored = await page.evaluate(() => localStorage.getItem('dotify:first-sound-evidence:v6'));
  const firstSoundMs = JSON.parse(stored ?? '{}').samples?.[0]?.firstSoundMs;
  expect(firstSoundMs).toBeGreaterThanOrEqual(0);
  expect(firstSoundMs).toBeLessThan(2_000);
  expect(stored).toContain('"cacheState":"cold"');
  expect(stored).toContain('"scenario":"ordinary-playback"');
  expect(stored).toContain('"expectedOutcome":"first-audio"');
  expect(stored).toContain('"measurement":"human-confirmed"');
  expect(stored).toContain('"device":"desktop"');
  expect(stored).toContain('"connection":"ethernet"');
  expect(stored).not.toContain('private-audio-ref');
  expect(stored).not.toContain('private-gateway');
  expect(stored).not.toContain('private-source');
});

test('a QA listener can mark a real media start from Music and the exported v6 file passes the CLI parser', async ({ page }, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/?e2eRoom=public&e2eCatalog=artist&e2eReadiness=true&e2eSync=on&e2eAutoplay=on');
  const marker = page.getByRole('complementary', { name: 'First sound test' });
  const panel = page.locator('[aria-labelledby="first-sound-evidence-title"]');
  await expect(marker).toHaveCount(0);
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await panel.getByRole('button', { name: 'Use this candidate' }).click();
  await panel.getByLabel('Tested surface').selectOption('product-ios');
  await expect(panel.getByLabel('Operating system')).toHaveValue('ios');
  await expect(panel.getByLabel('Device class')).toHaveValue('phone');
  await expect(panel.getByLabel('Browser family')).toHaveValue('product-webview');
  await panel.getByLabel('Tested surface').selectOption('standalone-chrome');
  await panel.getByLabel('Device class').selectOption('desktop');
  await panel.getByLabel('Operating system').selectOption('linux');
  await panel.getByRole('button', { name: 'Use this test profile' }).click();
  await panel.getByRole('button', { name: 'Start sample' }).click();
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await expect(marker).toBeVisible();
  await marker.getByRole('button', { name: 'I hear it' }).click();
  await expect(marker.getByRole('status')).toBeVisible();
  await page.getByRole('button', { name: /^Play Le quai des départs by Dotify Room Host,/ }).click();
  await expect.poll(async () => (await readStartupSnapshot(page))?.host.map(m => m.phase)).toContain('media-playing');
  await marker.getByRole('button', { name: 'I hear it' }).click();
  await expect(marker).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to Music' }).click();
  await page.getByRole('button', { name: 'Close mini-player', exact: true }).click();
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await expect(panel.getByText('1 sanitized sample')).toBeVisible();

  // An audible Free track cannot qualify a protected sample. The armed
  // controls must still show the same flow when the listener returns to You.
  await panel.getByLabel('Test scenario').selectOption('denied-protected');
  await expect(panel.getByLabel('Listening flow')).toHaveValue('authorized-protected');
  await panel.getByLabel('Test scenario').selectOption('ordinary-playback');
  await panel.getByLabel('Cache condition').selectOption('warm');
  await panel.getByRole('button', { name: 'Start sample' }).click();
  await page.getByRole('button', { name: 'Music', exact: true }).click();
  await page.getByRole('button', { name: /^Play Le quai des départs by Dotify Room Host,/ }).click();
  await expect.poll(async () => (await readStartupSnapshot(page))?.host.map(m => m.phase)).toContain('media-playing');
  await marker.getByRole('button', { name: 'I hear it' }).click();
  await expect(marker.getByRole('status')).toBeVisible();
  await page.getByRole('button', { name: 'Back to Music' }).click();
  await page.getByRole('button', { name: 'You', exact: true }).click();
  await expect(panel.getByLabel('Listening flow')).toHaveValue('authorized-protected');
  await expect(panel.getByLabel('Cache condition')).toHaveValue('warm');
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(panel.getByText('1 sanitized sample')).toBeVisible();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download', exact: true }).click();
  const input = info.outputPath('generated-sample.json'),
    output = info.outputPath('generated-report.json');
  await (await download).saveAs(input);
  const raw = readFileSync(input, 'utf8');
  expect(raw).not.toMatch(/Le quai des départs|blob:|fixture|"gatewayUrl"|"walletAddress"|"accessClass"|data:audio/i);
  const data = JSON.parse(raw);
  expect(data.continuity).toBeDefined();
  expect(data.samples).toMatchObject([{ flow: 'free', outcome: 'first-audio', measurement: 'human-confirmed' }]);
  execFileSync(process.execPath, [
    'scripts/first-sound-readiness.mjs',
    '--evidence-json',
    input,
    '--expected-commit',
    data.candidate.gitSha,
    '--json-out',
    output
  ]);
  const report = JSON.parse(readFileSync(output, 'utf8'));
  expect(report.counts.fail).toBe(0);
  expect(report.counts.notRun).toBeGreaterThan(0);
  expect(report.continuity).toHaveLength(1);
  expect(report.matrix.find((r: { surface: string }) => r.surface === 'product-ios').status).toBe('not-run');
});

test('track intent warms encrypted streaming bytes without requesting a content key', async ({ page }) => {
  const objects: string[] = [];
  await page.route('**/ipfs/QmBptPVvSfjAZdLedjaQUqTfpaJ39rX8uUZkfVZwf4yec8/**', route => {
    objects.push(new URL(route.request().url()).pathname.split('/').at(-1)!);
    expect(route.request().headers().range).toBeUndefined();
    return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: 'encrypted-public-fixture' });
  });
  await page.goto('/?e2eRoom=protected-authorized&e2eStreamingIntent=on');
  const protectedCover = page.getByTestId('track-card').filter({ hasText: 'E2E Protected Room Track' }).getByTestId('track-artwork-action');
  await protectedCover.hover();

  await expect.poll(() => objects.length).toBe(2);
  expect(objects).toEqual(['manifest.json', 'init.bin']);
  expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
});

for (const saveData of [false, true]) {
  test(`transport prepares an encrypted neighbor only after playback (saveData=${saveData})`, async ({ page }) => {
    if (saveData) {
      await page.addInitScript(() => {
        const connection = new EventTarget();
        Object.assign(connection, { saveData: true, effectiveType: '4g' });
        Object.defineProperty(navigator, 'connection', { configurable: true, value: connection });
      });
    }
    const objects: string[] = [];
    await page.route('**/ipfs/QmBptPVvSfjAZdLedjaQUqTfpaJ39rX8uUZkfVZwf4yec8/**', route => {
      objects.push(new URL(route.request().url()).pathname.split('/').at(-1)!);
      return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: 'encrypted-public-fixture' });
    });
    await page.goto('/?e2eRoom=protected-unauthorized&e2eStreamingIntent=on&e2eSync=on');
    await page.getByRole('button', { name: /^Play E2E Public Room Track by Dotify Room Host,/ }).click();
    await page.mouse.move(0, 0);
    const audio = page.locator('audio.native-player-source').first();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
    await page.waitForTimeout(800);
    expect(objects).toHaveLength(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(audio).toHaveJSProperty('paused', false);
    if (saveData) {
      await page.waitForTimeout(1000);
      expect(objects).toHaveLength(0);
    } else {
      await expect.poll(() => objects.length).toBe(2);
      expect(objects).toEqual(['manifest.json', 'init.bin']);
      // Hover/focus reuses the cached ciphertext, without asking for a key.
      await page.getByRole('button', { name: 'Previous track', exact: true }).hover();
      await page.waitForTimeout(200);
      expect(objects).toHaveLength(2);
      // Previous restarts the current track after three seconds. Exercise the
      // actual previous-track branch here, after verifying its bytes are warm.
      await audio.evaluate(element => {
        element.currentTime = 1;
        element.dispatchEvent(new Event('timeupdate'));
      });
      await page.getByRole('button', { name: 'Previous track', exact: true }).click();
      // The initial catalog default never became a media source, so it is not
      // playback history. With no prior played title, Previous follows catalog
      // order to the protected neighbor and fails closed without a source.
      // Solo browsing deliberately keeps the payment sheet closed until an
      // explicit artwork CTA, so the transport state is the assertion here.
      await expect(page.locator('.track-copy h2')).toHaveText('E2E Protected Room Track');
      await expect(audio).toHaveJSProperty('paused', true);
    }
    expect(await page.evaluate(() => window.__DOTIFY_E2E_ROOM_JOIN__?.keyRequests ?? 0)).toBe(0);
  });
}
