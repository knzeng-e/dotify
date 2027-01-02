import { beforeEach, describe, expect, it, vi } from 'vitest';

import { serializeAudioDiagnostics, type AudioStartupTelemetrySnapshot } from './audioStartupTelemetry';
import {
  FIRST_SOUND_EVIDENCE_STORAGE_KEY,
  beginFirstSoundAttempt,
  bindFirstSoundCandidate,
  bindFirstSoundTestProfile,
  buildFirstSoundEvidence,
  cancelFirstSoundAttempt,
  currentFirstSoundAttempt,
  finishFirstSoundAttempt,
  percentile,
  readFirstSoundEvidenceDraft,
  serializeFirstSoundEvidence
} from './firstSoundEvidence';

const SHA = '1234567890abcdef1234567890abcdef12345678';
const CONFIG_DIGEST = 'ab'.repeat(32);
const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';

function bindCandidate(productAppVersion: string | null = null, deployedCid = '') {
  return bindFirstSoundCandidate({ buildSha: SHA, buildConfigDigest: CONFIG_DIGEST, buildClean: true, productAppVersion }, deployedCid);
}

function bindProfile(surface: 'standalone-chrome' | 'standalone-safari' | 'ios-safari' | 'product-desktop') {
  return bindFirstSoundTestProfile({
    surface,
    device: surface === 'ios-safari' ? 'phone' : 'laptop',
    os: surface === 'ios-safari' ? 'ios' : 'macos',
    browser: surface === 'standalone-chrome' ? 'chrome' : 'safari',
    productHostVersion: surface === 'product-desktop' ? '0.1.0' : null,
    connection: surface === 'ios-safari' ? 'mobile' : 'wifi'
  });
}

function snapshot(startedAt: number, accessClass: 'free' | 'protected' = 'free'): AudioStartupTelemetrySnapshot {
  return {
    streaming: [
      {
        phase: 'key-authorized',
        audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm5yTwg1vtqRsKxG3MGvwqYfb2KgY9vNbqA3BRGnMkzR2g',
        cid: 'private-cid-not-exported',
        elapsedMs: 240,
        timestamp: startedAt + 5
      },
      {
        phase: 'first-object-ready',
        audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm5yTwg1vtqRsKxG3MGvwqYfb2KgY9vNbqA3BRGnMkzR2g',
        cid: 'private-cid-not-exported',
        elapsedMs: 310,
        timestamp: startedAt + 10,
        gatewayUrl: 'https://private-gateway.example/ipfs/cid',
        objectBytes: 392,
        gatewayRecovered: true
      },
      {
        phase: 'first-segment-decrypted',
        audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm5yTwg1vtqRsKxG3MGvwqYfb2KgY9vNbqA3BRGnMkzR2g',
        cid: 'private-cid-not-exported',
        elapsedMs: 420,
        timestamp: startedAt + 20
      }
    ],
    host: [
      { phase: 'playback-intent', accessClass, attemptId: 'attempt-a', source: 'private-track-id', elapsedMs: 0, timestamp: startedAt + 1 },
      { phase: 'source-selected', attemptId: 'attempt-a', source: 'blob:private-source', elapsedMs: 0, timestamp: startedAt + 500 },
      { phase: 'media-playing', attemptId: 'attempt-a', source: 'blob:private-source', elapsedMs: 312.4, timestamp: startedAt + 813, durationSeconds: 120 }
    ],
    latestMediaPlayingMs: 312.4
  };
}

describe('first-sound evidence capture', () => {
  beforeEach(() => {
    const values = new Map<string, string>();
    const localStorage: Storage = {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: key => values.get(key) ?? null,
      key: index => [...values.keys()][index] ?? null,
      removeItem: key => void values.delete(key),
      setItem: (key, value) => void values.set(key, value)
    };
    vi.stubGlobal('window', { localStorage });
  });

  it('binds samples to an exact candidate and clears data when the candidate changes', () => {
    const first = bindCandidate('[0, 1, 25]', CID);
    expect(first?.candidate).toEqual({ gitSha: SHA, buildConfigDigest: CONFIG_DIGEST, productAppVersion: '[0, 1, 25]', deployedCid: CID });

    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);
    finishFirstSoundAttempt(snapshot(1_000), 1_813, true);
    expect(readFirstSoundEvidenceDraft()?.samples).toHaveLength(1);

    const next = bindFirstSoundCandidate(
      { buildSha: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd', buildConfigDigest: CONFIG_DIGEST, buildClean: true, productAppVersion: '[0, 1, 26]' },
      CID
    );
    expect(next?.samples).toEqual([]);
    expect(next?.activeAttempt).toBeNull();
  });

  it('requires complete Product deployment identity only for Product surfaces', () => {
    expect(
      bindFirstSoundCandidate({ buildSha: SHA, buildConfigDigest: CONFIG_DIGEST, buildClean: true, productAppVersion: '[0, 1, 25]' }, 'not-a-cid')
    ).toBeNull();
    bindCandidate();
    bindProfile('standalone-safari');

    expect(beginFirstSoundAttempt('standalone-safari', 'free', 'cold', 'ordinary-playback', 1_000)?.activeAttempt?.surface).toBe('standalone-safari');
    expect(beginFirstSoundAttempt('standalone-safari', 'warm-next-track', 'cold', 'ordinary-playback', 1_500)).toBeNull();
    expect(beginFirstSoundAttempt('product-desktop', 'free', 'cold', 'ordinary-playback', 2_000)).toBeNull();
  });

  it('captures sanitized timing and streaming path facts after an audible result', () => {
    bindCandidate('[0, 1, 25]', CID);
    bindProfile('product-desktop');
    beginFirstSoundAttempt('product-desktop', 'authorized-protected', 'warm', 'ordinary-playback', 1_000);
    const draft = finishFirstSoundAttempt(snapshot(1_000, 'protected'), 1_813, true);

    expect(draft?.activeAttempt).toBeNull();
    expect(draft?.samples).toEqual([
      expect.objectContaining({
        surface: 'product-desktop',
        flow: 'authorized-protected',
        cacheState: 'warm',
        outcome: 'first-audio',
        measurement: 'human-confirmed',
        firstSoundMs: 812,
        streaming: {
          observed: true,
          compatibilityReader: false,
          gatewayRecovered: true,
          firstObjectBytes: 392,
          keyAuthorizationMs: 240,
          authenticationFailed: false
        },
        hostTerminalReason: null
      })
    ]);

    const serialized = serializeFirstSoundEvidence(buildFirstSoundEvidence(draft!, 3_000)!);
    expect(JSON.parse(serialized).profile).toEqual({
      surface: 'product-desktop',
      device: 'laptop',
      os: 'macos',
      browser: 'safari',
      productHostVersion: '0.1.0',
      connection: 'wifi'
    });
    expect(serialized).not.toContain('private-ref');
    expect(serialized).not.toContain('private-cid');
    expect(serialized).not.toContain('private-gateway');
    expect(serialized).not.toContain('blob:private-source');
    expect(JSON.parse(serialized).privacy).toEqual({
      walletAddressesCollected: false,
      mediaReferencesCollected: false,
      gatewayUrlsCollected: false,
      perListenerHistoryCollected: false
    });
  });

  it.each([
    ['authorized-protected', 'free'],
    ['free', 'protected'],
    ['authorized-protected', undefined],
    ['free', undefined],
    ['warm-next-track', undefined]
  ] as const)('leaves %s unrecorded when the first intent is %s, even with a key and audible confirmation', (flow, accessClass) => {
    bindCandidate();
    bindProfile('standalone-chrome');
    const armed = beginFirstSoundAttempt('standalone-chrome', flow, 'warm', 'ordinary-playback', 1_000);
    const events = snapshot(1_000);
    events.host[0].accessClass = accessClass;
    expect(finishFirstSoundAttempt(events, 1_813, true)).toBeNull();
    expect(readFirstSoundEvidenceDraft()).toEqual(armed);
    expect(buildFirstSoundEvidence(armed!)?.samples).toEqual([]);
  });

  it('rejects Room playback and never borrows a later selection to qualify a mismatched first intent', () => {
    bindCandidate();
    bindProfile('ios-safari');
    beginFirstSoundAttempt('ios-safari', 'authorized-protected', 'cold', 'ordinary-playback', 1_000);
    const events = snapshot(1_000, 'protected');
    events.host[0].forRoomCapture = true;
    expect(finishFirstSoundAttempt(events, 1_813, true)).toBeNull();
    events.host.unshift({ ...events.host[0], forRoomCapture: false, accessClass: 'free', attemptId: 'older', timestamp: 1_000 });
    events.host[1].forRoomCapture = false;
    events.host.splice(1, 0, { ...events.host[0], phase: 'error', terminalReason: 'selection-interrupted' });
    expect(finishFirstSoundAttempt(events, 1_900, true)).toBeNull();
    expect(cancelFirstSoundAttempt()?.samples).toEqual([]);
  });

  it.each(['authorized-protected', 'warm-next-track'] as const)('accepts a prepared Classic source for %s without another key request', flow => {
    bindCandidate();
    bindProfile('ios-safari');
    beginFirstSoundAttempt('ios-safari', flow, 'warm', 'ordinary-playback', 1_000);
    const events = snapshot(1_000, 'protected');
    events.streaming = [{ ...events.streaming[0], phase: 'prepared-source-adopted', attemptId: 'attempt-a' }];
    const draft = finishFirstSoundAttempt(events, 1_813, true)!;
    expect(draft.samples).toMatchObject([{ flow, outcome: 'first-audio', streaming: { keyAuthorizationMs: null } }]);
    for (const json of [JSON.stringify(draft), serializeFirstSoundEvidence(buildFirstSoundEvidence(draft)!), serializeAudioDiagnostics(events)]) {
      expect(json).not.toMatch(/accessClass|private-track-id|private-source|private-cid/);
    }
  });

  it('binds a controlled denial to the protected selection even when no key or media was delivered', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    expect(beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'denied-protected', 1_000)).toBeNull();
    beginFirstSoundAttempt('standalone-chrome', 'authorized-protected', 'cold', 'denied-protected', 1_000);
    const events = snapshot(1_000);
    events.streaming = [];
    events.host = [events.host[0], { ...events.host[1], phase: 'error', terminalReason: 'access-denied' }];
    expect(finishFirstSoundAttempt(events, 1_510)).toBeNull();
    cancelFirstSoundAttempt();
    beginFirstSoundAttempt('standalone-chrome', 'authorized-protected', 'cold', 'denied-protected', 2_000);
    const retry = snapshot(2_000, 'protected');
    retry.streaming = [];
    retry.host = [retry.host[0], { ...retry.host[1], phase: 'error', terminalReason: 'access-denied' }];
    const done = finishFirstSoundAttempt(retry, 2_510);
    expect(done?.samples).toMatchObject([{ scenario: 'denied-protected', outcome: 'error', hostTerminalReason: 'access-denied' }]);
  });

  it('does not capture before playback intent and a terminal audio event are both observed', () => {
    bindCandidate();
    bindProfile('ios-safari');
    beginFirstSoundAttempt('ios-safari', 'free', 'cold', 'ordinary-playback', 1_000);

    expect(finishFirstSoundAttempt({ streaming: [], host: [], latestMediaPlayingMs: null }, 2_000, true)).toBeNull();
    expect(readFirstSoundEvidenceDraft()?.activeAttempt).not.toBeNull();
  });

  it('captures a streaming failure that happens before an audio source exists', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'authorized-protected', 'cold', 'ordinary-playback', 1_000);

    const draft = finishFirstSoundAttempt(
      {
        host: [{ phase: 'playback-intent', accessClass: 'protected', attemptId: 'attempt-a', source: 'private-track-id', elapsedMs: 0, timestamp: 1_100 }],
        streaming: [
          {
            phase: 'error',
            audioRef: 'dotify:enc:v3:key-v2:ipfs://Qm3ixzpM2wEYFMWNpn48UgYiNavy5p5FGdfduggdEe6NEY',
            cid: 'private-cid',
            elapsedMs: 600,
            timestamp: 1_700,
            detail: 'private gateway failure'
          }
        ],
        latestMediaPlayingMs: null
      },
      2_000
    );

    expect(draft?.activeAttempt).toBeNull();
    expect(draft?.samples).toEqual([expect.objectContaining({ outcome: 'error', firstSoundMs: null, streaming: expect.objectContaining({ observed: true }) })]);
    expect(serializeFirstSoundEvidence(buildFirstSoundEvidence(draft!, 3_000)!)).not.toContain('private gateway failure');
  });

  it('keeps an autoplay failure terminal when a later Play starts another intent', () => {
    bindCandidate();
    bindProfile('ios-safari');
    beginFirstSoundAttempt('ios-safari', 'free', 'cold', 'ordinary-playback', 1_000);

    const draft = finishFirstSoundAttempt(
      {
        streaming: [],
        host: [
          { phase: 'playback-intent', accessClass: 'free', attemptId: 'attempt-a', source: 'track-id', elapsedMs: 0, timestamp: 1_100 },
          { phase: 'metadata-ready', attemptId: 'attempt-a', source: 'blob:first', elapsedMs: 50, timestamp: 1_150 },
          { phase: 'error', attemptId: 'attempt-a', source: 'blob:first', elapsedMs: 100, timestamp: 1_200 },
          { phase: 'playback-intent', attemptId: 'attempt-b', source: 'track-id', elapsedMs: 0, timestamp: 1_500 },
          { phase: 'media-playing', attemptId: 'attempt-b', source: 'blob:first', elapsedMs: 100, timestamp: 1_600 }
        ],
        latestMediaPlayingMs: 100
      },
      2_000
    );

    expect(draft?.samples).toEqual([expect.objectContaining({ outcome: 'error', firstSoundMs: null })]);
  });

  it('captures an interrupted selection before the replacement playback intent', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'interrupted-navigation', 1_000);

    const draft = finishFirstSoundAttempt(
      {
        streaming: [],
        host: [
          { phase: 'playback-intent', accessClass: 'free', attemptId: 'attempt-a', source: 'first-private-track-id', elapsedMs: 0, timestamp: 1_100 },
          {
            phase: 'error',
            attemptId: 'attempt-a',
            source: 'first-private-track-id',
            elapsedMs: 75,
            timestamp: 1_175,
            terminalReason: 'selection-interrupted'
          },
          { phase: 'playback-intent', attemptId: 'attempt-b', source: 'replacement-private-track-id', elapsedMs: 0, timestamp: 1_200 },
          { phase: 'media-playing', attemptId: 'attempt-b', source: 'blob:replacement-private-source', elapsedMs: 90, timestamp: 1_290 }
        ],
        latestMediaPlayingMs: 90
      },
      2_000
    );

    expect(draft?.activeAttempt).toBeNull();
    expect(draft?.samples).toEqual([
      expect.objectContaining({ scenario: 'interrupted-navigation', expectedOutcome: 'error', outcome: 'error', firstSoundMs: null })
    ]);
  });

  it('requires human confirmation after media starts before recording audible first sound', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);

    expect(finishFirstSoundAttempt(snapshot(1_000), 1_813)).toBeNull();
    const draft = finishFirstSoundAttempt(snapshot(1_000), 1_900, true);
    expect(draft?.samples).toEqual([expect.objectContaining({ outcome: 'first-audio', measurement: 'human-confirmed', firstSoundMs: 899 })]);
  });

  it('ignores a stale outgoing-source terminal event from another attempt', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);

    const draft = finishFirstSoundAttempt(
      {
        streaming: [],
        host: [
          { phase: 'playback-intent', accessClass: 'free', attemptId: 'new-selection', source: 'new-track', elapsedMs: 0, timestamp: 1_100 },
          { phase: 'error', attemptId: 'outgoing-source', source: 'blob:old-track', elapsedMs: 20, timestamp: 1_120 },
          { phase: 'source-selected', attemptId: 'new-selection', source: 'blob:new-track', elapsedMs: 200, timestamp: 1_300 },
          { phase: 'media-playing', attemptId: 'new-selection', source: 'blob:new-track', elapsedMs: 300, timestamp: 1_400 }
        ],
        latestMediaPlayingMs: 300
      },
      1_450,
      true
    );

    expect(draft?.samples).toEqual([expect.objectContaining({ outcome: 'first-audio', measurement: 'human-confirmed', firstSoundMs: 350 })]);
  });

  it('fails closed when persisted evidence is malformed', () => {
    window.localStorage.setItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, candidate: { gitSha: 'wrong' }, samples: [] }));
    expect(readFirstSoundEvidenceDraft()).toBeNull();
  });

  it('refuses dirty builds and personal identifiers in bounded profiles', () => {
    expect(bindFirstSoundCandidate({ buildSha: SHA, buildConfigDigest: CONFIG_DIGEST, buildClean: false, productAppVersion: null }, '')).toBeNull();

    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);
    finishFirstSoundAttempt(snapshot(1_000), 1_813, true);
    expect(readFirstSoundEvidenceDraft()?.samples).toHaveLength(1);

    const changed = bindFirstSoundTestProfile({
      surface: 'standalone-chrome',
      device: 'desktop',
      os: 'macos',
      browser: 'chrome',
      productHostVersion: null,
      connection: 'ethernet'
    });
    expect(changed?.samples).toEqual([]);

    expect(
      bindFirstSoundTestProfile({
        surface: 'standalone-chrome',
        device: 'alice-macbook.local' as never,
        os: 'macos',
        browser: 'chrome',
        productHostVersion: null,
        connection: 'wifi'
      })
    ).toBeNull();
  });

  it('takes the first rendition from this attempt and ignores failures from an outgoing track', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);
    const events = snapshot(1_000);
    events.streaming.unshift({ ...events.streaming[0], phase: 'error', attemptId: 'another', errorKind: 'authentication' });
    events.streaming.push({ ...events.streaming[0], phase: 'rendition-selected', attemptId: 'attempt-a', segmentIndex: 0, bitrateKbps: 160 });
    const done = finishFirstSoundAttempt(events, 2_000, true);
    expect(done?.samples[0].streaming.firstBitrateKbps).toBe(160);
    expect(done?.samples[0].outcome).toBe('first-audio');
  });

  it('does not arm a timing when the Host blocks persistence', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    window.localStorage.setItem = () => {
      throw new Error('Storage disabled');
    };
    expect(beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000)).toBeNull();
    expect(currentFirstSoundAttempt()).toBeNull();
  });

  it('uses nearest-rank percentiles for release budgets', () => {
    expect(percentile([400, 100, 300, 200], 0.75)).toBe(300);
    expect(percentile([], 0.75)).toBeNull();
  });

  it.each(['ios', 'android'] as const)('binds a native %s phone to its Product version, executable and matching OS', os => {
    const surface = os === 'ios' ? 'product-ios' : 'product-android';
    const mobile = { surface, device: 'phone', os, browser: 'product-webview', productHostVersion: '0.10.0', connection: 'wifi' } as const;
    bindCandidate();
    expect(bindFirstSoundTestProfile(mobile)).not.toBeNull();
    expect(beginFirstSoundAttempt(surface, 'free', 'cold', 'ordinary-playback', 1_000)).toBeNull();
    bindCandidate('[0, 1, 25]', CID);
    for (const mismatch of [
      { os: 'macos' },
      { browser: 'chrome' },
      { device: 'laptop' },
      { productHostVersion: null },
      { surface: 'product-desktop' }
    ] as const) {
      expect(bindFirstSoundTestProfile({ ...mobile, ...mismatch })).toBeNull();
    }
    expect(bindFirstSoundTestProfile(mobile)?.profile).toEqual(mobile);
    const active = beginFirstSoundAttempt(surface, 'free', 'cold', 'ordinary-playback', 1_000);
    expect(currentFirstSoundAttempt()?.id).toBe(active?.activeAttempt?.id);
    expect(beginFirstSoundAttempt(surface, 'free', 'cold', 'ordinary-playback', 1_000)).toBeNull();
    expect(finishFirstSoundAttempt(snapshot(1_000), 1_812, true)).toBeNull();
    const done = finishFirstSoundAttempt(snapshot(1_000), 1_830, true);
    expect(done?.samples[0].firstSoundMs).toBe(829);
    expect(currentFirstSoundAttempt()).toBeNull();
    expect(finishFirstSoundAttempt(snapshot(1_000), 1_860, true)).toBeNull();
    expect(buildFirstSoundEvidence(done!)?.profile).toEqual(mobile);
  });

  it('refuses to assign a later audible confirmation to an earlier song or a sample armed elsewhere', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    const armed = beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000)!;
    const events = snapshot(1_000);
    events.host.push({ ...events.host[0], attemptId: 'second', timestamp: 1_900 });
    expect(finishFirstSoundAttempt(events, 2_000, true)).toBeNull();
    window.localStorage.setItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY, JSON.stringify({ ...armed, activeAttempt: { ...armed.activeAttempt, id: '1999-other' } }));
    expect(currentFirstSoundAttempt()).toBeNull();
    expect(finishFirstSoundAttempt(snapshot(1_000), 2_000, true)).toBeNull();
  });

  it('will not re-export extra fields, identifiers or inconsistent streaming facts from stored samples', () => {
    bindCandidate();
    bindProfile('standalone-chrome');
    beginFirstSoundAttempt('standalone-chrome', 'free', 'cold', 'ordinary-playback', 1_000);
    const draft = finishFirstSoundAttempt(snapshot(1_000), 1_813, true)!;
    const s = draft.samples[0];
    for (const bad of [
      { ...s, wallet: 'private' },
      { ...s, id: '0x' + '3'.repeat(40) },
      { ...s, streaming: { ...s.streaming, ref: 'private' } },
      { ...s, streaming: { ...s.streaming, authenticationFailed: true } }
    ]) {
      const dirty = { ...draft, samples: [bad] };
      window.localStorage.setItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY, JSON.stringify(dirty));
      expect(readFirstSoundEvidenceDraft()).toBeNull();
      expect(buildFirstSoundEvidence(dirty)).toBeNull();
    }
  });
});
