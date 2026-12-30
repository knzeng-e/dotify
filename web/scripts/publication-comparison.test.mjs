import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, chmodSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { comparePublications } from './publication-comparison.mjs';

function run(compact, product) {
  const sha = 'ab'.repeat(20);
  const config = 'cd'.repeat(32);
  const productAppVersion = product ? '[0, 1, 25]' : null;
  const candidate = {
    gitSha: sha,
    buildConfigDigest: config,
    productAppVersion,
    deployedCid: product ? 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e' : null
  };
  const profile = {
    surface: product ? 'product-desktop' : 'standalone-chrome',
    device: 'laptop',
    os: 'macos',
    browser: 'chrome',
    connection: 'wifi',
    productHostVersion: product ? '0.31.0' : null
  };
  const capturedAt = '2026-12-30T00:00:00.000Z';
  const audio = compact ? 750 : 1000;
  const input = { durationSeconds: 180, audioKiB: 6100, coverKiB: 120, format: 'mp3', newPublication: true, coldGuest: true, sameTrackChecked: true };
  const publication = {
    schema: 'dotify-publication-v1',
    source: 'studio',
    build: { sha, config, product: productAppVersion },
    layout: compact ? 'rendition-pack-v1' : 'unixfs-files-v1',
    audio: 'posted',
    cover: 'posted',
    serial: true,
    checks: 2,
    ms: {
      prepare: 20,
      transfer: 50,
      audio,
      cover: 70,
      assets: audio + 70,
      details: 30,
      service: 10,
      approval: 250,
      confirmation: 30,
      catalog: 5100,
      total: audio + 5510
    }
  };
  const solo = {
    schemaVersion: 6,
    candidate,
    profile,
    capturedAt,
    privacy: { walletAddressesCollected: false, mediaReferencesCollected: false, gatewayUrlsCollected: false, perListenerHistoryCollected: false },
    samples: [
      {
        id: randomUUID(),
        surface: profile.surface,
        flow: 'free',
        cacheState: 'cold',
        scenario: 'ordinary-playback',
        expectedOutcome: 'first-audio',
        outcome: 'first-audio',
        measurement: 'human-confirmed',
        firstSoundMs: compact ? 900 : 850,
        capturedAt,
        hostTerminalReason: null,
        streaming: {
          observed: true,
          compatibilityReader: false,
          gatewayRecovered: false,
          firstObjectBytes: 262160,
          keyAuthorizationMs: 240,
          authenticationFailed: false
        }
      }
    ]
  };
  const room = {
    schema: 'dotify-room-sound-v1',
    source: 'guest',
    id: randomUUID(),
    candidate: { ...candidate },
    profile: { ...profile },
    measurement: 'human-confirmed',
    ms: { joined: 180, playing: 601, heard: 800 }
  };
  return { input, publication, solo, room };
}
function pair(product = false) {
  return { standard: run(false, product), compact: run(true, product) };
}

for (const product of [false, true])
  test('reports stage deltas without adding transfer twice or including identifiers on ' + (product ? 'Product' : 'Web'), () => {
    const data = pair(product);
    const report = comparePublications(data);
    assert.equal(report.pairs, 1);
    assert.equal(report.measurements.total.compactMinusStandard, -250);
    assert.equal(report.measurements.solo.compactMinusStandard, 50);
    assert.equal(report.measurements.roomHeard.standard, 800);
    const serialized = JSON.stringify(report);
    for (const field of ['sha', 'gitSha', 'profile', 'deployedCid', 'host', 'track', 'id', data.standard.room.id, data.standard.solo.samples[0].id])
      assert.equal(serialized.includes(field), false);
  });
for (const [reason, breakRun] of Object.entries({
  cached: r => (r.publication.audio = 'prepared'),
  missing: r => (r.publication.cover = 'none'),
  synthetic: r => (r.publication.source = 'fixture'),
  dirty: r => (r.publication.build = null),
  mismatchedDuration: r => (r.input.durationSeconds = 200),
  mismatchedSize: r => (r.input.coverKiB = 134),
  unchecked: r => (r.input.sameTrackChecked = false),
  altered: r => r.publication.ms.total++,
  unsupportedLayout: r => (r.publication.layout = 'unixfs-files-v1'),
  doubleCount: r => (r.publication.ms.transfer = 1500),
  wrongFlow: r => (r.solo.samples[0].flow = 'authorized-protected'),
  stale: r => (r.solo.samples[0].cacheState = 'warm'),
  silent: r => (r.room.ms.heard = 300),
  simulatedRoom: r => (r.room.source = 'fixture'),
  leaked: r => (r.publication.address = 'private'),
  injected: r => (r.room.profile.listener = 'user'),
  duplicate: (r, s) => (r.room.id = s.room.id),
  copied: (r, s) => (r.solo.samples[0].id = s.solo.samples[0].id),
  otherBuild: r => (r.room.candidate.gitSha = 'ff'.repeat(20)),
  profile: r => (r.room.profile.connection = 'mobile'),
  noStream: r => (r.solo.samples[0].streaming.observed = false),
  multiple: r => r.solo.samples.push(r.solo.samples[0]),
  partial: r => delete r.publication.ms.audio,
  invalid: r => (r.room.ms.heard = NaN)
}))
  test('refuses unmatched pair — ' + reason, () => {
    const data = pair(true);
    breakRun(data.compact, data.standard);
    assert.throws(() => comparePublications(data));
  });

test('CLI only reads bounded owner-only files and never echoes a bad input or path', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dotify-evidence-'));
  const cli = fileURLToPath(new URL('./publication-comparison.mjs', import.meta.url));
  const path = join(dir, 'private.json');
  function invoke(file = path) {
    return spawnSync(process.execPath, [cli, file], { encoding: 'utf8' });
  }
  try {
    writeFileSync(path, JSON.stringify(pair()), { mode: 0o600 });
    const result = invoke();
    assert.equal(result.status, 0);
    assert.equal(JSON.parse(result.stdout).measurements.catalog.standard, 5100);
    symlinkSync(path, path + '.link');
    assert.equal(invoke(path + '.link').status, 1);
    chmodSync(path, 0o644);
    assert.equal(invoke().status, 1);
    chmodSync(path, 0o600);
    writeFileSync(path, 'private room');
    const invalid = invoke();
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    assert.doesNotMatch(invalid.stderr, /private room|private\.json/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
