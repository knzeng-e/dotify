import { playbackContinuity } from '../player/playbackContinuity';
import type { AudioStartupTelemetrySnapshot, HostAudioTerminalReason } from './audioStartupTelemetry';
import { normalizeIpfsCid } from '../../shared/utils/ipfsCid';

export const FIRST_SOUND_EVIDENCE_STORAGE_KEY = 'dotify:first-sound-evidence:v6';
export const MAX_FIRST_SOUND_SAMPLES = 120;

export const FIRST_SOUND_SURFACES = [
  'standalone-chrome',
  'standalone-firefox',
  'standalone-safari',
  'ios-safari',
  'android-chrome',
  'product-desktop',
  'product-ios',
  'product-android',
  'product-web-gateway'
] as const;

export const FIRST_SOUND_FLOWS = ['free', 'authorized-protected', 'warm-next-track'] as const;
export const FIRST_SOUND_CACHE_STATES = ['cold', 'warm'] as const;
export const FIRST_SOUND_CONNECTIONS = ['wifi', 'mobile', 'ethernet', 'other'] as const;
export const FIRST_SOUND_DEVICE_CLASSES = ['desktop', 'laptop', 'phone', 'tablet', 'product-host', 'other'] as const;
export const FIRST_SOUND_OS_FAMILIES = ['windows', 'macos', 'linux', 'ios', 'android', 'product-host', 'other'] as const;
export const FIRST_SOUND_BROWSER_FAMILIES = ['chrome', 'firefox', 'safari', 'edge', 'product-webview', 'other'] as const;
export const FIRST_SOUND_SCENARIOS = [
  'ordinary-playback',
  'denied-protected',
  'broken-gateway',
  'slow-key-service',
  'interrupted-navigation',
  'corrupted-streaming'
] as const;

export type FirstSoundSurface = (typeof FIRST_SOUND_SURFACES)[number];
export type FirstSoundFlow = (typeof FIRST_SOUND_FLOWS)[number];
export type FirstSoundCacheState = (typeof FIRST_SOUND_CACHE_STATES)[number];
export type FirstSoundConnection = (typeof FIRST_SOUND_CONNECTIONS)[number];
export type FirstSoundDeviceClass = (typeof FIRST_SOUND_DEVICE_CLASSES)[number];
export type FirstSoundOsFamily = (typeof FIRST_SOUND_OS_FAMILIES)[number];
export type FirstSoundBrowserFamily = (typeof FIRST_SOUND_BROWSER_FAMILIES)[number];
export type FirstSoundScenario = (typeof FIRST_SOUND_SCENARIOS)[number];
export type FirstSoundExpectedOutcome = 'first-audio' | 'error';

export const FIRST_SOUND_SCENARIO_EXPECTATIONS: Record<FirstSoundScenario, FirstSoundExpectedOutcome> = {
  'ordinary-playback': 'first-audio',
  'denied-protected': 'error',
  'broken-gateway': 'first-audio',
  'slow-key-service': 'first-audio',
  'interrupted-navigation': 'error',
  'corrupted-streaming': 'error'
};

export type FirstSoundCandidate = {
  gitSha: string;
  buildConfigDigest: string;
  productAppVersion: string | null;
  deployedCid: string | null;
};

export type FirstSoundTestProfile = {
  surface: FirstSoundSurface;
  device: FirstSoundDeviceClass;
  os: FirstSoundOsFamily;
  browser: FirstSoundBrowserFamily;
  productHostVersion: string | null;
  connection: FirstSoundConnection;
};

export type FirstSoundAttempt = {
  id: string;
  surface: FirstSoundSurface;
  flow: FirstSoundFlow;
  cacheState: FirstSoundCacheState;
  scenario: FirstSoundScenario;
  expectedOutcome: FirstSoundExpectedOutcome;
  startedAt: number;
};

export type FirstSoundSample = {
  id: string;
  surface: FirstSoundSurface;
  flow: FirstSoundFlow;
  cacheState: FirstSoundCacheState;
  scenario: FirstSoundScenario;
  expectedOutcome: FirstSoundExpectedOutcome;
  outcome: 'first-audio' | 'error';
  measurement: 'human-confirmed' | 'automatic-error';
  firstSoundMs: number | null;
  capturedAt: string;
  streaming: {
    observed: boolean;
    compatibilityReader: boolean;
    gatewayRecovered: boolean;
    firstObjectBytes: number | null;
    firstBitrateKbps?: number;
    keyAuthorizationMs: number | null;
    authenticationFailed: boolean;
  };
  hostTerminalReason: HostAudioTerminalReason | null;
};

export type FirstSoundEvidenceDraft = {
  schemaVersion: 6;
  candidate: FirstSoundCandidate;
  profile: FirstSoundTestProfile | null;
  activeAttempt: FirstSoundAttempt | null;
  samples: FirstSoundSample[];
};

export type FirstSoundEvidence = {
  continuity?: ReturnType<typeof playbackContinuity.snapshot>;
  schemaVersion: 6;
  candidate: FirstSoundCandidate;
  profile: FirstSoundTestProfile;
  capturedAt: string;
  samples: FirstSoundSample[];
  privacy: {
    walletAddressesCollected: false;
    mediaReferencesCollected: false;
    gatewayUrlsCollected: false;
    perListenerHistoryCollected: false;
  };
};

export type FirstSoundEvidenceContext = {
  buildSha: string | null;
  buildConfigDigest: string | null;
  buildClean: boolean;
  productAppVersion: string | null;
};

const FULL_SHA = /^[0-9a-f]{40}$/i;
const CONFIG_DIGEST = /^[0-9a-f]{64}$/i;
const PRODUCT_VERSION = /^\[\d+,\s*\d+,\s*\d+\]$/;
const PRODUCT_HOST_VERSION = /^\d{1,4}(?:\.\d{1,4}){1,3}$/;

function storage(): Storage | null {
  return typeof window === 'undefined' ? null : window.localStorage;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object');
}

function isSurface(value: unknown): value is FirstSoundSurface {
  return typeof value === 'string' && (FIRST_SOUND_SURFACES as readonly string[]).includes(value);
}

function isFlow(value: unknown): value is FirstSoundFlow {
  return typeof value === 'string' && (FIRST_SOUND_FLOWS as readonly string[]).includes(value);
}

function isCacheState(value: unknown): value is FirstSoundCacheState {
  return typeof value === 'string' && (FIRST_SOUND_CACHE_STATES as readonly string[]).includes(value);
}

function isConnection(value: unknown): value is FirstSoundConnection {
  return typeof value === 'string' && (FIRST_SOUND_CONNECTIONS as readonly string[]).includes(value);
}

function isDeviceClass(value: unknown): value is FirstSoundDeviceClass {
  return typeof value === 'string' && (FIRST_SOUND_DEVICE_CLASSES as readonly string[]).includes(value);
}

function isOsFamily(value: unknown): value is FirstSoundOsFamily {
  return typeof value === 'string' && (FIRST_SOUND_OS_FAMILIES as readonly string[]).includes(value);
}

function isBrowserFamily(value: unknown): value is FirstSoundBrowserFamily {
  return typeof value === 'string' && (FIRST_SOUND_BROWSER_FAMILIES as readonly string[]).includes(value);
}

function isScenario(value: unknown): value is FirstSoundScenario {
  return typeof value === 'string' && (FIRST_SOUND_SCENARIOS as readonly string[]).includes(value);
}

function normalizeProfile(value: unknown): FirstSoundTestProfile | null {
  if (
    !isRecord(value) ||
    !isSurface(value.surface) ||
    !isConnection(value.connection) ||
    !isDeviceClass(value.device) ||
    !isOsFamily(value.os) ||
    !isBrowserFamily(value.browser)
  )
    return null;
  const productHostVersion =
    typeof value.productHostVersion === 'string' && PRODUCT_HOST_VERSION.test(value.productHostVersion) ? value.productHostVersion : null;
  if (surfaceNeedsProductCandidate(value.surface) && !productHostVersion) return null;
  if (value.surface === 'product-ios' || value.surface === 'product-android') {
    if (value.os !== value.surface.slice(8) || value.browser !== 'product-webview' || !['phone', 'tablet'].includes(value.device)) return null;
  }
  if (value.surface === 'product-desktop' && (['phone', 'tablet'].includes(value.device) || ['android', 'ios'].includes(value.os))) return null;
  return {
    surface: value.surface,
    device: value.device,
    os: value.os,
    browser: value.browser,
    productHostVersion: surfaceNeedsProductCandidate(value.surface) ? productHostVersion : null,
    connection: value.connection
  };
}

function normalizeCandidate(candidate: FirstSoundCandidate): FirstSoundCandidate | null {
  const gitSha = candidate.gitSha.trim().toLowerCase();
  const buildConfigDigest = candidate.buildConfigDigest.trim().toLowerCase();
  const productAppVersion = candidate.productAppVersion?.trim() || null;
  const rawCid = candidate.deployedCid?.trim() ?? '';
  const deployedCid = normalizeIpfsCid(rawCid) || null;
  if (!FULL_SHA.test(gitSha) || !CONFIG_DIGEST.test(buildConfigDigest)) return null;
  if (productAppVersion && !PRODUCT_VERSION.test(productAppVersion)) return null;
  if (rawCid && !deployedCid) return null;
  return { gitSha, buildConfigDigest, productAppVersion, deployedCid };
}

function validId(id: unknown) {
  return typeof id === 'string' && /^\d{1,16}-(?:[0-9a-z]{1,16}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.test(id);
}

function exactFields(value: Record<string, unknown>, fields: string[]) {
  return Object.keys(value).length === fields.length && fields.every(field => Object.prototype.hasOwnProperty.call(value, field));
}

function parseSample(value: unknown): FirstSoundSample | null {
  if (
    !isRecord(value) ||
    !exactFields(value, [
      'id',
      'surface',
      'flow',
      'cacheState',
      'scenario',
      'expectedOutcome',
      'outcome',
      'measurement',
      'firstSoundMs',
      'capturedAt',
      'streaming',
      'hostTerminalReason'
    ]) ||
    !validId(value.id) ||
    !isSurface(value.surface) ||
    !isFlow(value.flow) ||
    !isCacheState(value.cacheState) ||
    !isScenario(value.scenario) ||
    value.expectedOutcome !== FIRST_SOUND_SCENARIO_EXPECTATIONS[value.scenario]
  )
    return null;
  if (value.flow === 'warm-next-track' && value.cacheState !== 'warm') return null;
  if (value.outcome !== 'first-audio' && value.outcome !== 'error') return null;
  if (value.measurement !== (value.outcome === 'first-audio' ? 'human-confirmed' : 'automatic-error')) return null;
  if (value.firstSoundMs !== null && (typeof value.firstSoundMs !== 'number' || !Number.isFinite(value.firstSoundMs) || value.firstSoundMs < 0)) return null;
  if ((value.outcome === 'error') !== (value.firstSoundMs === null) || (value.outcome === 'first-audio' && value.hostTerminalReason !== null)) return null;
  if (typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt)) || new Date(value.capturedAt).toISOString() !== value.capturedAt)
    return null;
  if (
    !isRecord(value.streaming) ||
    !exactFields(value.streaming, [
      'observed',
      'compatibilityReader',
      'gatewayRecovered',
      'firstObjectBytes',
      'keyAuthorizationMs',
      'authenticationFailed',
      ...('firstBitrateKbps' in value.streaming ? ['firstBitrateKbps'] : [])
    ])
  )
    return null;
  const firstObjectBytes = value.streaming.firstObjectBytes;
  if ('firstBitrateKbps' in value.streaming && (!value.streaming.observed || ![96, 160, 320].includes(value.streaming.firstBitrateKbps as number))) return null;
  if (firstObjectBytes !== null && (!Number.isSafeInteger(firstObjectBytes) || (firstObjectBytes as number) <= 0)) return null;
  const keyAuthorizationMs = value.streaming.keyAuthorizationMs;
  if (keyAuthorizationMs !== null && (typeof keyAuthorizationMs !== 'number' || !Number.isFinite(keyAuthorizationMs) || keyAuthorizationMs < 0)) return null;
  for (const field of ['observed', 'compatibilityReader', 'gatewayRecovered', 'authenticationFailed'] as const) {
    if (typeof value.streaming[field] !== 'boolean') return null;
  }
  if (
    !value.streaming.observed &&
    (value.streaming.authenticationFailed ||
      value.streaming.gatewayRecovered ||
      value.streaming.compatibilityReader ||
      firstObjectBytes !== null ||
      keyAuthorizationMs !== null)
  )
    return null;
  if (value.outcome === 'first-audio' && value.streaming.authenticationFailed) return null;
  if (
    value.hostTerminalReason !== null &&
    !['access-denied', 'selection-failed', 'selection-interrupted', 'autoplay-blocked', 'media-error', 'muted-output'].includes(
      value.hostTerminalReason as string
    )
  )
    return null;
  return value as FirstSoundSample;
}

function parseAttempt(value: unknown): FirstSoundAttempt | null {
  if (
    !isRecord(value) ||
    !validId(value.id) ||
    !isSurface(value.surface) ||
    !isFlow(value.flow) ||
    !isCacheState(value.cacheState) ||
    !isScenario(value.scenario) ||
    value.expectedOutcome !== FIRST_SOUND_SCENARIO_EXPECTATIONS[value.scenario]
  )
    return null;
  if (value.flow === 'warm-next-track' && value.cacheState !== 'warm') return null;
  if (typeof value.startedAt !== 'number' || !Number.isFinite(value.startedAt) || value.startedAt <= 0) return null;
  return value as FirstSoundAttempt;
}

function parseDraft(value: unknown): FirstSoundEvidenceDraft | null {
  if (!isRecord(value) || value.schemaVersion !== 6 || !isRecord(value.candidate) || !Array.isArray(value.samples)) return null;
  const candidate = normalizeCandidate({
    gitSha: typeof value.candidate.gitSha === 'string' ? value.candidate.gitSha : '',
    buildConfigDigest: typeof value.candidate.buildConfigDigest === 'string' ? value.candidate.buildConfigDigest : '',
    productAppVersion: typeof value.candidate.productAppVersion === 'string' ? value.candidate.productAppVersion : null,
    deployedCid: typeof value.candidate.deployedCid === 'string' ? value.candidate.deployedCid : null
  });
  if (!candidate) return null;
  const samples = value.samples.map(parseSample);
  if (samples.some(sample => !sample)) return null;
  const profile = value.profile === null ? null : normalizeProfile(value.profile);
  if (value.profile !== null && !profile) return null;
  if (!profile && samples.length > 0) return null;
  if (profile && samples.some(sample => sample?.surface !== profile.surface)) return null;
  const activeAttempt = value.activeAttempt === null ? null : parseAttempt(value.activeAttempt);
  if (value.activeAttempt !== null && !activeAttempt) return null;
  if (!profile && activeAttempt) return null;
  if (profile && activeAttempt && activeAttempt.surface !== profile.surface) return null;
  return { schemaVersion: 6, candidate, profile, activeAttempt, samples: samples.slice(-MAX_FIRST_SOUND_SAMPLES) as FirstSoundSample[] };
}

function sameCandidate(left: FirstSoundCandidate, right: FirstSoundCandidate): boolean {
  return (
    left.gitSha === right.gitSha &&
    left.buildConfigDigest === right.buildConfigDigest &&
    left.productAppVersion === right.productAppVersion &&
    left.deployedCid === right.deployedCid
  );
}

function writeDraft(draft: FirstSoundEvidenceDraft | null): boolean {
  try {
    const target = storage();
    if (!target) return false;
    if (!draft) target.removeItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY);
    else target.setItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

function createAttemptId(now: number): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2);
  return `${now}-${random}`;
}

export function readFirstSoundEvidenceDraft(): FirstSoundEvidenceDraft | null {
  try {
    const raw = storage()?.getItem(FIRST_SOUND_EVIDENCE_STORAGE_KEY);
    if (!raw || raw.length > 200_000) return null;
    return parseDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function bindFirstSoundCandidate(context: FirstSoundEvidenceContext, deployedCid: string): FirstSoundEvidenceDraft | null {
  if (!context.buildClean) return null;
  const candidate = normalizeCandidate({
    gitSha: context.buildSha ?? '',
    buildConfigDigest: context.buildConfigDigest ?? '',
    productAppVersion: context.productAppVersion,
    deployedCid
  });
  if (!candidate) return null;
  const current = readFirstSoundEvidenceDraft();
  if (current && sameCandidate(current.candidate, candidate)) return current;
  const next: FirstSoundEvidenceDraft = { schemaVersion: 6, candidate, profile: null, activeAttempt: null, samples: [] };
  return writeDraft(next) ? next : null;
}

export function bindFirstSoundTestProfile(value: FirstSoundTestProfile): FirstSoundEvidenceDraft | null {
  const current = readFirstSoundEvidenceDraft();
  const profile = normalizeProfile(value);
  if (!current || current.activeAttempt || !profile) return null;
  const unchanged = current.profile && JSON.stringify(current.profile) === JSON.stringify(profile);
  const next: FirstSoundEvidenceDraft = {
    ...current,
    profile,
    activeAttempt: null,
    samples: unchanged ? current.samples : []
  };
  return writeDraft(next) ? next : null;
}

export function productCandidateComplete(candidate: FirstSoundCandidate): boolean {
  return Boolean(candidate.productAppVersion && candidate.deployedCid);
}

export function surfaceNeedsProductCandidate(surface: FirstSoundSurface): boolean {
  return surface.startsWith('product-');
}

// Playback observations are local to the current document. A persisted attempt
// from a different tab or an earlier launch must be cancelled and re-armed.
let armedId: string | null = null;
export function currentFirstSoundAttempt() {
  if (!armedId) return null;
  const active = readFirstSoundEvidenceDraft()?.activeAttempt;
  return active?.id === armedId ? active : null;
}

export function beginFirstSoundAttempt(
  surface: FirstSoundSurface,
  flow: FirstSoundFlow,
  cacheState: FirstSoundCacheState,
  scenario: FirstSoundScenario,
  now = Date.now()
): FirstSoundEvidenceDraft | null {
  const current = readFirstSoundEvidenceDraft();
  if (
    !Number.isFinite(now) ||
    now <= 0 ||
    !current ||
    current.activeAttempt ||
    !current.profile ||
    current.profile.surface !== surface ||
    !isScenario(scenario) ||
    (scenario === 'denied-protected' && flow === 'free') ||
    (flow === 'warm-next-track' && cacheState !== 'warm') ||
    (surfaceNeedsProductCandidate(surface) && !productCandidateComplete(current.candidate))
  )
    return null;
  const next = {
    ...current,
    activeAttempt: {
      id: createAttemptId(now),
      surface,
      flow,
      cacheState,
      scenario,
      expectedOutcome: FIRST_SOUND_SCENARIO_EXPECTATIONS[scenario],
      startedAt: now
    }
  };
  if (!writeDraft(next)) return null;
  armedId = next.activeAttempt.id;
  return next;
}

export function finishFirstSoundAttempt(snapshot: AudioStartupTelemetrySnapshot, now = Date.now(), audibleConfirmed = false): FirstSoundEvidenceDraft | null {
  const current = readFirstSoundEvidenceDraft();
  const attempt = current?.activeAttempt;
  if (!Number.isSafeInteger(now) || now <= 0 || !current || !attempt || attempt.id !== armedId || now < attempt.startedAt) return null;

  const hostEvents = snapshot.host.filter(metric => metric.timestamp >= attempt.startedAt && metric.timestamp <= now);
  const playbackIntentIndex = hostEvents.findIndex(metric => metric.phase === 'playback-intent');
  const playbackIntent = hostEvents[playbackIntentIndex];
  if (!playbackIntent || playbackIntent.forRoomCapture) return null;

  // Match the first selection even for failures. A later selection, a granted
  // key or a human confirmation cannot supply missing access context.
  const { accessClass } = playbackIntent;
  if (accessClass !== 'free' && accessClass !== 'protected') return null;
  if (attempt.flow === 'free' && accessClass !== 'free') return null;
  if ((attempt.flow === 'authorized-protected' || attempt.scenario === 'denied-protected') && accessClass !== 'protected') return null;

  const attemptId = playbackIntent.attemptId;
  const nextIntentOffset = hostEvents.slice(playbackIntentIndex + 1).findIndex(metric => metric.phase === 'playback-intent');
  const nextIntentIndex = nextIntentOffset < 0 ? hostEvents.length : playbackIntentIndex + 1 + nextIntentOffset;
  const nextIntent = hostEvents[nextIntentIndex];
  const correlatedHostEvents = hostEvents
    .slice(playbackIntentIndex, nextIntentIndex)
    .filter(metric => metric.attemptId === attemptId && metric.timestamp >= playbackIntent.timestamp);
  const streamingEvents = snapshot.streaming.filter(
    metric =>
      (!metric.attemptId || metric.attemptId === attemptId) &&
      metric.timestamp >= playbackIntent.timestamp &&
      metric.timestamp <= now &&
      (!nextIntent || metric.timestamp < nextIntent.timestamp)
  );
  const hostError = correlatedHostEvents.find(metric => metric.phase === 'error');
  const mediaPlaying = correlatedHostEvents.find(metric => metric.phase === 'media-playing');
  const streamingError = streamingEvents.find(metric => metric.phase === 'error');
  const terminalError = [hostError, streamingError].filter(metric => metric !== undefined).sort((left, right) => left.timestamp - right.timestamp)[0];
  const outcome = terminalError ? 'error' : audibleConfirmed && mediaPlaying && !nextIntent ? 'first-audio' : null;
  if (!outcome) return null;

  const firstObject = streamingEvents.find(metric => metric.phase === 'first-object-ready' && metric.objectBytes !== undefined);
  const firstBitrateKbps = streamingEvents.find(metric => metric.phase === 'rendition-selected' && metric.segmentIndex === 0)?.bitrateKbps;
  const keyAuthorization = streamingEvents.find(metric => metric.phase === 'key-authorized');
  const sample: FirstSoundSample = {
    id: attempt.id,
    surface: attempt.surface,
    flow: attempt.flow,
    cacheState: attempt.cacheState,
    scenario: attempt.scenario,
    expectedOutcome: attempt.expectedOutcome,
    outcome,
    measurement: outcome === 'first-audio' ? 'human-confirmed' : 'automatic-error',
    firstSoundMs: outcome === 'first-audio' ? Math.max(0, now - playbackIntent.timestamp) : null,
    capturedAt: new Date(now).toISOString(),
    streaming: {
      observed: streamingEvents.length > 0,
      compatibilityReader: streamingEvents.some(metric => metric.phase === 'compatibility-reader'),
      gatewayRecovered: streamingEvents.some(metric => metric.gatewayRecovered === true),
      firstObjectBytes: firstObject?.objectBytes ?? null,
      ...(firstBitrateKbps !== undefined && [96, 160, 320].includes(firstBitrateKbps) ? { firstBitrateKbps } : {}),
      keyAuthorizationMs: keyAuthorization?.elapsedMs ?? null,
      authenticationFailed: streamingEvents.some(metric => metric.phase === 'error' && metric.errorKind === 'authentication')
    },
    hostTerminalReason: hostError?.terminalReason ?? null
  };
  if (!parseSample(sample)) return null;
  const next: FirstSoundEvidenceDraft = {
    ...current,
    activeAttempt: null,
    samples: [...current.samples, sample].slice(-MAX_FIRST_SOUND_SAMPLES)
  };
  if (!writeDraft(next)) return null;
  armedId = null;
  return next;
}

export function cancelFirstSoundAttempt(): FirstSoundEvidenceDraft | null {
  const current = readFirstSoundEvidenceDraft();
  if (!current) return null;
  const next = { ...current, activeAttempt: null };
  if (!writeDraft(next)) return null;
  armedId = null;
  return next;
}

export function clearFirstSoundEvidence(): void {
  armedId = null;
  writeDraft(null);
}

export function buildFirstSoundEvidence(draft: FirstSoundEvidenceDraft, now = Date.now()): FirstSoundEvidence | null {
  const clean = parseDraft(draft);
  if (!clean?.profile) return null;
  return {
    schemaVersion: 6,
    candidate: clean.candidate,
    profile: clean.profile,
    capturedAt: new Date(now).toISOString(),
    continuity: playbackContinuity.snapshot(),
    samples: [...clean.samples],
    privacy: {
      walletAddressesCollected: false,
      mediaReferencesCollected: false,
      gatewayUrlsCollected: false,
      perListenerHistoryCollected: false
    }
  };
}

export function serializeFirstSoundEvidence(evidence: FirstSoundEvidence): string {
  return `${JSON.stringify(evidence, null, 2)}\n`;
}

export function percentile(values: number[], quantile: number): number | null {
  if (values.length === 0 || !Number.isFinite(quantile) || quantile <= 0 || quantile > 1) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * quantile) - 1] ?? null;
}
