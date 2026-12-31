import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildFirstSoundReadinessReport, renderFirstSoundReadinessMarkdown, validateFirstSoundEvidence } from './first-sound-readiness.mjs';

const SHA = '1234567890abcdef1234567890abcdef12345678';
const CONFIG_DIGEST = 'ab'.repeat(32);
const PRODUCT_CONFIG_DIGEST = 'ef'.repeat(32);
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';

function sample(id, overrides = {}) {
  return {
    id,
    surface: 'standalone-chrome',
    flow: 'free',
    cacheState: 'cold',
    scenario: 'ordinary-playback',
    expectedOutcome: 'first-audio',
    outcome: 'first-audio',
    measurement: 'human-confirmed',
    firstSoundMs: 800,
    capturedAt: '2026-09-19T12:00:00.000Z',
    streaming: {
      observed: true,
      compatibilityReader: false,
      gatewayRecovered: false,
      firstObjectBytes: 262_160,
      keyAuthorizationMs: 240,
      authenticationFailed: false
    },
    hostTerminalReason: null,
    ...overrides
  };
}

function profile(surface = 'standalone-chrome', overrides = {}) {
  return {
    surface,
    device: surface === 'ios-safari' ? 'phone' : 'laptop',
    os: surface === 'ios-safari' ? 'ios' : 'macos',
    browser: surface === 'ios-safari' ? 'safari' : 'chrome',
    productHostVersion: surface.startsWith('product-') ? '0.1.0' : null,
    connection: surface === 'ios-safari' ? 'mobile' : 'wifi',
    ...overrides
  };
}

function evidence(
  samples,
  candidate = { gitSha: SHA, buildConfigDigest: CONFIG_DIGEST, productAppVersion: '[0, 1, 25]', deployedCid: CID },
  profileOverrides = {}
) {
  const surface = samples[0]?.surface ?? 'standalone-chrome';
  return {
    schemaVersion: 6,
    candidate,
    profile: profile(surface, profileOverrides),
    capturedAt: '2026-09-19T12:05:00.000Z',
    samples,
    privacy: {
      walletAddressesCollected: false,
      mediaReferencesCollected: false,
      gatewayUrlsCollected: false,
      perListenerHistoryCollected: false
    }
  };
}

describe('first-sound readiness evidence', () => {
  it('accepts current browser continuity and legacy v6 while keeping overlapping exports separate', () => {
    const continuity = { playingMs: 1800, waitingMs: 200, rebufferRatio: 0.1, nextLatencyMs: [20, 45.3, 25, 100] };
    const current = { ...evidence([sample('first')]), continuity };
    assert.deepEqual(validateFirstSoundEvidence(current), []);
    const report = buildFirstSoundReadinessReport([
      { path: 'one', data: current },
      { path: 'two', data: { ...current, samples: [sample('second')] } },
      { path: 'earlier', data: evidence([sample('legacy')]) }
    ]);
    assert.equal(report.counts.fail, 0);
    assert.equal(report.continuity.length, 2);
    assert.equal(report.continuity[0].nextP75Ms, 45.3);
    assert.equal(report.continuity[1].playingMs, 1800);
    assert.match(renderFirstSoundReadinessMarkdown(report), /10\.00%/);
    for (const invalid of [
      null,
      { wallet: 'private' },
      { playingMs: -1 },
      { waitingMs: null },
      { rebufferRatio: 0.12 },
      { nextLatencyMs: Array(41).fill(2) },
      { nextLatencyMs: ['12'] }
    ]) {
      assert.match(validateFirstSoundEvidence({ ...current, continuity: invalid && { ...continuity, ...invalid } }).join(' '), /continuity/);
    }
  });

  it('does not pool Product on phones with Desktop, the gateway or another phone OS', () => {
    const rows = ['ios', 'android'].map(os => {
      const surface = 'product-' + os;
      const data = evidence(
        [0, 1].map(n => sample(os + '-' + n, { surface })),
        undefined,
        { device: 'phone', os, browser: 'product-webview' }
      );
      assert.deepEqual(validateFirstSoundEvidence(data), []);
      for (const change of [{ device: 'desktop' }, { os: 'macos' }, { browser: 'safari' }, { productHostVersion: null }]) {
        assert.ok(validateFirstSoundEvidence({ ...data, profile: { ...data.profile, ...change } }).length);
      }
      return { path: os, data };
    });
    const report = buildFirstSoundReadinessReport(rows);
    assert.equal(report.counts.fail, 0);
    assert.equal(report.matrix.find(row => row.surface === 'product-desktop').status, 'not-run');
    assert.equal(report.matrix.find(row => row.surface === 'product-web-gateway').status, 'not-run');
    assert.equal(report.profileBudgets.filter(row => row.samples === 2 && row.status === 'not-run').length, 2);
    assert.match(validateFirstSoundEvidence(evidence([sample('phone', { surface: 'product-desktop' })], undefined, { device: 'phone' })).join(' '), /Desktop/);
  });

  it('reports measured budgets while keeping missing physical surfaces explicit', () => {
    const samples = [400, 700, 900, 1_200].map((firstSoundMs, index) => sample(`free-${index}`, { firstSoundMs }));
    const report = buildFirstSoundReadinessReport([{ path: 'chrome.json', data: evidence(samples) }], { expectedCommit: SHA });

    assert.equal(report.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.p75Ms, 900);
    assert.equal(report.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.status, 'pass');
    assert.equal(
      report.profileBudgets.find(
        row => row.profile.surface === 'standalone-chrome' && row.profile.device === 'laptop' && row.flow === 'free' && row.cacheState === 'cold'
      )?.status,
      'pass'
    );
    assert.equal(report.matrix.find(row => row.surface === 'standalone-chrome')?.status, 'pass');
    assert.equal(report.matrix.find(row => row.surface === 'ios-safari')?.status, 'not-run');
    assert.deepEqual(report.readers, { samples: 4, compatibility: 0 });
    assert.match(renderFirstSoundReadinessMarkdown(report), /standalone-chrome/);
  });

  it('does not let fast desktop samples hide a slow required surface', () => {
    const chromeSamples = Array.from({ length: 12 }, (_, index) => sample(`chrome-${index}`, { firstSoundMs: 400 + index * 10 }));
    const iosSamples = Array.from({ length: 4 }, (_, index) => sample(`ios-${index}`, { surface: 'ios-safari', firstSoundMs: 4_000 + index * 100 }));
    const report = buildFirstSoundReadinessReport(
      [
        { path: 'chrome.json', data: evidence(chromeSamples) },
        { path: 'ios.json', data: evidence(iosSamples) }
      ],
      { expectedCommit: SHA }
    );

    assert.equal(report.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.status, 'pass');
    assert.equal(
      report.profileBudgets.find(row => row.profile.surface === 'standalone-chrome' && row.flow === 'free' && row.cacheState === 'cold')?.status,
      'pass'
    );
    assert.equal(report.profileBudgets.find(row => row.profile.surface === 'ios-safari' && row.flow === 'free' && row.cacheState === 'cold')?.status, 'fail');
  });

  it('never pools different profiles on one surface to satisfy a budget', () => {
    const deviceClasses = ['desktop', 'laptop', 'phone', 'tablet'];
    const mixedProfiles = Array.from({ length: 4 }, (_, index) => ({
      path: `chrome-${index}.json`,
      data: evidence([sample(`chrome-${index}`)], undefined, { device: deviceClasses[index] })
    }));
    const mixedReport = buildFirstSoundReadinessReport(mixedProfiles, { expectedCommit: SHA });

    assert.equal(mixedReport.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.status, 'pass');
    const mixedProfileBudgets = mixedReport.profileBudgets.filter(
      row => row.profile.surface === 'standalone-chrome' && row.flow === 'free' && row.cacheState === 'cold'
    );
    assert.equal(mixedProfileBudgets.length, 4);
    assert.ok(mixedProfileBudgets.every(row => row.samples === 1 && row.status === 'not-run'));

    const sameProfileReport = buildFirstSoundReadinessReport(
      Array.from({ length: 4 }, (_, index) => ({ path: `same-${index}.json`, data: evidence([sample(`same-${index}`)]) })),
      { expectedCommit: SHA }
    );
    const sameProfileBudget = sameProfileReport.profileBudgets.find(
      row => row.profile.surface === 'standalone-chrome' && row.flow === 'free' && row.cacheState === 'cold'
    );
    assert.equal(sameProfileBudget?.samples, 4);
    assert.equal(sameProfileBudget?.status, 'pass');
  });

  it('fails a performance budget and does not hide playback errors from the surface gate', () => {
    const samples = [1_500, 1_700, 1_900, 2_100].map((firstSoundMs, index) => sample(`free-${index}`, { firstSoundMs }));
    samples.push(sample('failed', { outcome: 'error', measurement: 'automatic-error', firstSoundMs: null }));
    const report = buildFirstSoundReadinessReport([{ path: 'chrome.json', data: evidence(samples) }], { expectedCommit: SHA });

    assert.equal(report.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.status, 'fail');
    assert.equal(report.matrix.find(row => row.surface === 'standalone-chrome')?.status, 'fail');
  });

  it('keeps controlled fault evidence out of normal success budgets and requires its expected outcome', () => {
    const ordinary = Array.from({ length: 4 }, (_, index) => sample(`ordinary-${index}`));
    const controlled = [
      sample('denied', {
        scenario: 'denied-protected',
        expectedOutcome: 'error',
        outcome: 'error',
        measurement: 'automatic-error',
        firstSoundMs: null,
        hostTerminalReason: 'access-denied'
      }),
      sample('gateway', {
        scenario: 'broken-gateway',
        expectedOutcome: 'first-audio',
        outcome: 'first-audio',
        firstSoundMs: 1_100,
        streaming: { ...sample('base').streaming, gatewayRecovered: true }
      }),
      sample('slow-key', {
        scenario: 'slow-key-service',
        expectedOutcome: 'first-audio',
        outcome: 'first-audio',
        firstSoundMs: 2_800,
        streaming: { ...sample('base').streaming, keyAuthorizationMs: 1_400 }
      }),
      sample('navigation', {
        scenario: 'interrupted-navigation',
        expectedOutcome: 'error',
        outcome: 'error',
        measurement: 'automatic-error',
        firstSoundMs: null,
        hostTerminalReason: 'selection-interrupted'
      }),
      sample('corrupted', {
        scenario: 'corrupted-streaming',
        expectedOutcome: 'error',
        outcome: 'error',
        measurement: 'automatic-error',
        firstSoundMs: null,
        streaming: { ...sample('base').streaming, authenticationFailed: true }
      })
    ];
    const report = buildFirstSoundReadinessReport(
      [
        { path: 'ordinary.json', data: evidence(ordinary) },
        { path: 'controlled.json', data: evidence(controlled, undefined, { device: 'other', connection: 'other' }) }
      ],
      { expectedCommit: SHA }
    );

    assert.equal(report.matrix.find(row => row.surface === 'standalone-chrome')?.status, 'pass');
    assert.equal(report.matrix.find(row => row.surface === 'standalone-chrome')?.samples, 4);
    assert.equal(report.budgets.find(row => row.flow === 'free' && row.cacheState === 'cold')?.p75Ms, 800);
    assert.ok(report.scenarios.every(row => row.status === 'pass'));
    assert.equal(
      report.profileBudgets.some(row => row.profile.device === 'other'),
      false
    );

    const wrongOutcome = controlled.map(item =>
      item.scenario === 'interrupted-navigation'
        ? { ...item, outcome: 'first-audio', measurement: 'human-confirmed', firstSoundMs: 50, hostTerminalReason: null }
        : item
    );
    const failing = buildFirstSoundReadinessReport(
      [
        { path: 'ordinary.json', data: evidence(ordinary) },
        { path: 'controlled.json', data: evidence(wrongOutcome, undefined, { device: 'other', connection: 'other' }) }
      ],
      { expectedCommit: SHA }
    );
    assert.equal(failing.gates.find(row => row.id === 'scenario:interrupted-navigation')?.status, 'fail');
  });

  it('rejects controlled scenario labels without their telemetry proof', () => {
    const mislabeled = [
      sample('denied', { scenario: 'denied-protected', expectedOutcome: 'error', outcome: 'error', measurement: 'automatic-error', firstSoundMs: null }),
      sample('gateway', { scenario: 'broken-gateway', expectedOutcome: 'first-audio' }),
      sample('slow-key', { scenario: 'slow-key-service', expectedOutcome: 'first-audio' }),
      sample('navigation', {
        scenario: 'interrupted-navigation',
        expectedOutcome: 'error',
        outcome: 'error',
        measurement: 'automatic-error',
        firstSoundMs: null,
        hostTerminalReason: 'selection-failed'
      }),
      sample('corrupted', { scenario: 'corrupted-streaming', expectedOutcome: 'error', outcome: 'error', measurement: 'automatic-error', firstSoundMs: null })
    ];
    const report = buildFirstSoundReadinessReport([{ path: 'mislabeled.json', data: evidence(mislabeled) }], { expectedCommit: SHA });

    for (const scenario of ['denied-protected', 'broken-gateway', 'slow-key-service', 'interrupted-navigation', 'corrupted-streaming']) {
      assert.equal(report.gates.find(row => row.id === `scenario:${scenario}`)?.status, 'fail');
    }
  });

  it('rejects mixed candidates and duplicate samples', () => {
    const otherSha = 'abcdefabcdefabcdefabcdefabcdefabcdefabcd';
    const report = buildFirstSoundReadinessReport(
      [
        { path: 'one.json', data: evidence([sample('same')]) },
        {
          path: 'two.json',
          data: evidence([sample('same')], { gitSha: otherSha, buildConfigDigest: CONFIG_DIGEST, productAppVersion: '[0, 1, 25]', deployedCid: CID })
        }
      ],
      { expectedCommit: SHA }
    );

    assert.equal(report.gates.find(row => row.id === 'candidate')?.status, 'fail');

    const duplicates = buildFirstSoundReadinessReport(
      [
        { path: 'one.json', data: evidence([sample('same')]) },
        { path: 'two.json', data: evidence([sample('same')]) }
      ],
      { expectedCommit: SHA }
    );
    assert.equal(duplicates.gates.find(row => row.id === 'sample-identity')?.status, 'fail');

    const changedConfig = buildFirstSoundReadinessReport(
      [
        { path: 'one.json', data: evidence([sample('config-one')]) },
        {
          path: 'two.json',
          data: evidence([sample('config-two')], { gitSha: SHA, buildConfigDigest: 'cd'.repeat(32), productAppVersion: '[0, 1, 25]', deployedCid: CID })
        }
      ],
      { expectedCommit: SHA }
    );
    assert.equal(changedConfig.gates.find(row => row.id === 'candidate')?.status, 'fail');
  });

  it('combines standalone and Product exports for one commit while keeping Product identity strict', () => {
    const standalone = evidence([sample('standalone')], { gitSha: SHA, buildConfigDigest: CONFIG_DIGEST, productAppVersion: null, deployedCid: null });
    const product = evidence([sample('product', { surface: 'product-desktop' })], {
      gitSha: SHA,
      buildConfigDigest: PRODUCT_CONFIG_DIGEST,
      productAppVersion: '[0, 1, 25]',
      deployedCid: CID
    });
    const combined = buildFirstSoundReadinessReport(
      [
        { path: 'standalone.json', data: standalone },
        { path: 'product.json', data: product }
      ],
      { expectedCommit: SHA }
    );

    assert.equal(combined.gates.find(row => row.id === 'candidate')?.status, 'pass');
    assert.equal(combined.gates.find(row => row.id === 'product-identity')?.status, 'pass');
    assert.equal(combined.gates.find(row => row.id === 'sample-identity')?.detail, '2 unique samples.');

    const otherProduct = evidence([sample('other-product', { surface: 'product-web-gateway' })], {
      gitSha: SHA,
      buildConfigDigest: PRODUCT_CONFIG_DIGEST,
      productAppVersion: '[0, 1, 26]',
      deployedCid: CID
    });
    const mismatchedProduct = buildFirstSoundReadinessReport(
      [
        { path: 'product.json', data: product },
        { path: 'other-product.json', data: otherProduct }
      ],
      { expectedCommit: SHA }
    );
    assert.equal(mismatchedProduct.gates.find(row => row.id === 'product-identity')?.status, 'fail');
  });

  it('rejects privacy flags, extra sample fields, and Product samples without deployment identity', () => {
    const leaked = evidence([{ ...sample('leaked'), walletAddress: '0x1234' }]);
    leaked.privacy.walletAddressesCollected = true;
    assert.deepEqual(validateFirstSoundEvidence(leaked), [
      'samples[0]: sample contains unknown or missing fields',
      'privacy flags must explicitly confirm that no identifying or media-reference data was collected'
    ]);

    const product = evidence([sample('product', { surface: 'product-desktop' })], {
      gitSha: SHA,
      buildConfigDigest: CONFIG_DIGEST,
      productAppVersion: null,
      deployedCid: null
    });
    const report = buildFirstSoundReadinessReport([{ path: 'product.json', data: product }], { expectedCommit: SHA });
    assert.equal(report.gates.find(row => row.id === 'product-identity')?.status, 'fail');
  });

  it('requires a bounded device and network profile and renders it in the report', () => {
    const invalid = evidence([sample('invalid')], undefined, { device: 'line one\nline two' });
    assert.match(validateFirstSoundEvidence(invalid).join('; '), /profile.device/);

    const report = buildFirstSoundReadinessReport([{ path: 'ios.json', data: evidence([sample('ios', { surface: 'ios-safari' })]) }], { expectedCommit: SHA });
    assert.match(renderFirstSoundReadinessMarkdown(report), /phone/);
    assert.match(renderFirstSoundReadinessMarkdown(report), /ios/);
    assert.match(renderFirstSoundReadinessMarkdown(report), /mobile/);
  });

  it('counts only observed first-segment rates and does not invent a rate for a legacy export', () => {
    const data = evidence([sample('first'), sample('next', { streaming: { ...sample('base').streaming, firstBitrateKbps: 96 } })]);
    const report = buildFirstSoundReadinessReport([{ path: 'renditions', data }]);
    assert.deepEqual(
      report.startingRenditions.map(r => r.samples),
      [1, 0, 0, 1]
    );
    assert.match(renderFirstSoundReadinessMarkdown(report), /96 kb\/s × 1/);
    data.samples[1].streaming.firstBitrateKbps = 321;
    assert.match(validateFirstSoundEvidence(data).join(' '), /rendition/);
  });

  it('reports the current AAC compatibility reader without treating it as a legacy fallback failure', () => {
    const samples = [sample('mse'), sample('blob', { streaming: { ...sample('base').streaming, compatibilityReader: true } })];
    const report = buildFirstSoundReadinessReport([{ path: 'readers.json', data: evidence(samples) }], { expectedCommit: SHA });
    assert.deepEqual(report.readers, { samples: 2, compatibility: 1 });
    assert.equal(
      report.gates.some(row => row.id === 'fallback-rate'),
      false
    );
  });
});
