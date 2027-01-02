// The only audio is the encoder's public test tone. A new page and cold API
// caches per sample, no wallet, no external transports and no real provider.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect } from '@playwright/test';
import { test } from './fixtures/loopback-ice';
import type { BulletinCodecFixture, Store, Fault } from '../../services/api/src/scripts/bulletinCodecTypes.test';
type Harness = typeof import('./fixtures/compact-audio').harness;
const api = 'http://127.0.0.1:5294';
const fixture: BulletinCodecFixture = JSON.parse(readFileSync('.data/compact-streaming-fixture.json', 'utf8'));
if (fixture.schema !== 'dotify.synthetic-bulletin-codec.v1' || fixture.keyHex !== '47'.repeat(32)) throw Error('Generate the public test fixture first');
const trials: [Store, Fault][] = [
  ['standard', 'none'],
  ['standard', 'recovered'],
  ['standard', 'retained'],
  ['compact', 'none'],
  ['capacity', 'none'],
  ['capacity', 'offline'],
  ['capacity', 'corrupt'],
  ['capacity', 'recovered'],
  ['capacity', 'expired'],
  ['capacity', 'both']
];

// Failed comparisons never produce a storage-sample. Preserve only
// synthetic meter readings and lifecycle events before retiring the graph.
test.afterEach(async ({ page }, info) => {
  if (page.isClosed()) return;
  try {
    if (info.status !== 'passed') {
      const evidence = await page.evaluate(async () => {
        const reader = Reflect.get(window, '__compactAudio') as Harness | undefined;
        if (!reader) return null;
        const { sourceOutput, errors, mediaError, paused, ended, guestState, guestPlaying } = reader.snapshot();
        return {
          ...reader.firstPlayEvidence(),
          sourceOutput,
          errors: errors.length,
          mediaError: mediaError !== null,
          paused,
          ended,
          afterResume: reader.sampleCapture(),
          guestState,
          guestPlaying,
          receiver: reader.guestEvidence(),
          rtc: await reader.rtcStats().catch(() => null)
        };
      });
      if (evidence) writeFileSync(info.outputPath('storage-first-play.json'), JSON.stringify(evidence));
    }
  } finally {
    await page.evaluate(() => (Reflect.get(window, '__compactAudio') as Harness | undefined)?.dispose());
  }
});

for (const [layout, fault] of trials) {
  test(layout + ' · ' + fault, async ({ page, request, browserName, iceServers }, info) => {
    const readback = layout === 'standard' && fault === 'recovered';
    const retained = layout === 'standard' && fault === 'retained';
    const mode = info.project.metadata.mode;
    const source = layout === 'standard' ? 'standard' : 'compact';
    const reset = await request.post(api + '/reset', { data: { layout, fault } });
    expect(reset.ok()).toBe(true);
    const external: string[] = [];
    const accessRequests: string[] = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (retained && (url.pathname.startsWith('/api/auth/') || url.pathname.startsWith('/api/tracks/'))) {
        const request = route.request();
        const headers = await request.allHeaders();
        const anonymous = headers.authorization === undefined && headers.cookie === undefined;
        accessRequests.push(
          request.method() === 'POST' && url.pathname === '/api/tracks/' + fixture.scope.contentHash + '/free-key' && anonymous
            ? 'anonymous Free'
            : 'unexpected'
        );
      }
      if (url.protocol === 'blob:' && url.origin === new URL(page.url()).origin) return route.continue();
      if (url.protocol === 'http:' && url.hostname === '127.0.0.1' && ['5293', '5294', '5295'].includes(url.port)) return route.continue();
      external.push(url.origin);
      return route.abort();
    });
    await page.addInitScript(input => Reflect.set(window, '__codecFixture', input), {
      mode,
      ...(retained ? {} : { keyHex: fixture.keyHex }),
      scope: fixture.scope,
      storageComparison: true,
      blocks: {},
      graphs: Object.fromEntries(Object.entries(fixture.graphs).map(([k, g]) => [k, { root: g.root, ref: g.ref }]))
    });
    await page.goto('/e2e/fixtures/compact-audio.html');
    await page.waitForFunction(() => Reflect.has(window, '__compactAudio'));
    const started = performance.now();
    // Same portable full-rendition path on every browser for Room capture.
    const ready = await page.evaluate(async selection => {
      const reader = Reflect.get(window, '__compactAudio') as Harness;
      try {
        return await reader.start(selection === 'standard' ? 'standard' : 'compact', true);
      } catch {
        return null;
      }
    }, source);
    const denied = fault === 'both' || fault === 'expired';
    let guestMs: number | null = null;
    if (denied) {
      expect(ready).toBeNull();
      expect(await page.locator('audio').evaluate(audio => (audio as HTMLAudioElement).currentSrc)).toBe('');
    } else {
      expect(ready).toEqual({ progressive: false });
      await page.getByRole('button', { name: 'Play synthetic audio' }).click();
      await page.waitForFunction(() => (Reflect.get(window, '__compactAudio') as Harness).pollFirstTone(), undefined, { timeout: 10_000 });
      await page.evaluate(() => (Reflect.get(window, '__compactAudio') as Harness).pause());
      await page.evaluate(servers => (Reflect.get(window, '__compactAudio') as Harness).connectGuest(servers), iceServers);
      await page.getByRole('button', { name: 'Play synthetic audio' }).click();
      await page.waitForFunction(
        recovery => {
          const reader = Reflect.get(window, '__compactAudio') as Harness;
          return recovery ? reader.guestTone() : reader.guestPower() > 0.01;
        },
        readback || retained,
        { timeout: 10_000 }
      );
      guestMs = performance.now() - started;
    }
    const state = await page.evaluate(() => (Reflect.get(window, '__compactAudio') as Harness).snapshot());
    const receiver = readback || retained ? await page.evaluate(() => (Reflect.get(window, '__compactAudio') as Harness).guestEvidence()) : undefined;
    const { calls, objects, comparison } = await (await request.get(api + '/stats')).json();
    const allowed = new Set(fixture.graphs[source].playbackBlockCids);
    expect([...calls, ...state.nativeCalls].every(cid => allowed.has(cid))).toBe(true);
    expect(
      objects.every((url: string) => url.startsWith('/api/media/' + fixture.graphs[source].root + '/') && !/archive|layout\.json|pack\.bin/.test(url))
    ).toBe(true);
    expect(external).toEqual([]);
    expect(comparison).toMatchObject({ layout, fault });
    expect(state.nativeCalls.length > 0).toBe(mode === 'host');
    if (denied) {
      expect(state.firstSignalMs).toBeNull();
      expect(comparison.counts.payload).toBe(0);
    } else {
      expect(state.firstSignalMs).toBeGreaterThan(0);
      expect(state).toMatchObject({ errors: [], mediaError: null, paused: false });
      expect(comparison.counts.payload).toBeGreaterThan(0);
      expect(comparison.counts.replicaReads > 0).toBe(fault === 'offline' || fault === 'corrupt');
      expect(comparison.counts.rejected > 0).toBe(fault === 'corrupt');
    }
    if (retained) {
      expect(accessRequests).toEqual(['anonymous Free']);
      expect(comparison.retained).toEqual({
        writerBefore: 'allowed',
        writerAfter: 'expired',
        playbackBlocks: allowed.size,
        retainedBlocks: allowed.size,
        writes: 0,
        freeKeyRequests: 1
      });
    }
    if (readback || retained) {
      if (readback) expect(comparison.archiveVerified).toBe(true);
      expect(comparison).toMatchObject({
        blocks: allowed.size + fixture.graphs.standard.archiveBlockCids.length,
        primaryNodeWrites: 0,
        counts: { failed: 0, rejected: 0, replicaReads: 0 }
      });
      // A dispatch attempt alone could have failed over to the Web API.
      const manifest = state.metrics.find(m => m.phase === 'gateway-selected' && m.objectPath === 'manifest.json');
      expect(manifest).toMatchObject({
        gatewayUrl: mode === 'host' ? 'polkadot:bulletin' : expect.stringContaining(api),
        gatewayRecovered: false,
        fromCache: false
      });
      expect(guestMs).toBeGreaterThan(0);
      expect(receiver?.last?.detected).toBe(true);
      expect(receiver!.last!.rms).toBeGreaterThan(0.01);
    }
    await info.attach(readback ? 'bulletin-restored-listening' : retained ? 'bulletin-retained-free' : 'storage-sample', {
      contentType: 'application/json',
      body: JSON.stringify({
        browserName,
        mode,
        denied,
        firstToneMs: state.firstSignalMs,
        guestMs,
        receiver,
        nativeReads: state.nativeCalls.length,
        apiReads: calls.length,
        ...comparison
      })
    });
  });
}
