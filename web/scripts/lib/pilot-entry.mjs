import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildFirstSoundReadinessReport, validateFirstSoundEvidence } from '../first-sound-readiness.mjs';
import { timestamp } from './evidence-time.mjs';
import { isPilotPlaybackProfile } from '../../shared/pilot-playback-profile.mjs';
export { timestamp } from './evidence-time.mjs';
import { normalizeIpfsCid } from './ipfs-cid.mjs';

export const ENTRY_VERSION = 1;
const sha = (v, size) => typeof v === 'string' && v.length === size && /^[a-f0-9]+$/.test(v) && /[1-9a-f]/.test(v);
export const count = v => Number.isSafeInteger(v) && v >= 0;
const digest = value => createHash('sha256').update(value).digest('hex');
export const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const fields = (record, keys) => object(record) && Object.keys(record).every(key => keys.includes(key));
const exact = (record, keys) => fields(record, keys) && keys.every(key => Object.hasOwn(record, key));
const version = v => (typeof v === 'string' && /^\[\s*\d+,\s*\d+,\s*\d+\s*\]$/.test(v) ? v.replace(/\s/g, '') : null);

export function readEntryBinding(root) {
  const read = path => readFileSync(resolve(root, path));
  const snapshot = read('web/fixtures/product-devnet-catalog.json');
  const { items, pagination } = JSON.parse(snapshot);
  const tracks = items.filter(item => item.active === true);
  // Only enumerate the startup snapshot. The operator also checks later live catalogue entries.
  return {
    deploymentsDigest: digest(read('deployments.json')),
    profileDigest: digest(read('web/.env.product-devnet')),
    catalogDigest: digest(snapshot),
    startupTracks: tracks.length,
    usable:
      tracks.length > 0 &&
      tracks.every(item => item.encrypted === true) &&
      tracks.some(item => item.accessMode === 'free') &&
      tracks.some(item => item.accessMode === 'classic') &&
      new Set(tracks.map(item => item.hash)).size === tracks.length &&
      pagination?.nextCursor === null &&
      pagination.total === items.length
  };
}

const proofs = ['turnAndOrigins', 'artistPublication', 'artistControl', 'recoveryAndKeyDenial', 'nativeSplitAndTip', 'coldSoloAndRoom', 'conservation'];
function gate(id, status, label, detail, source = 'entry JSON') {
  return { id, status, label, detail, source };
}
function receipt(entry, ctx) {
  const result = (status, detail) => gate('pilot-operations', status, 'Deployment and recovery review', detail);
  if (entry == null) return result('blocked', 'Awaiting an independent, dated review of the running services, recovery and catalogue.');
  const binding = ctx.binding;
  if (
    !exact(entry, [
      'schemaVersion',
      'candidateSha',
      'releaseCid',
      'capturedAt',
      'deploymentsDigest',
      'profileDigest',
      'catalogDigest',
      'webBuildDigest',
      'productBuildDigest',
      'services',
      'coverage',
      'reviews'
    ]) ||
    entry.schemaVersion !== ENTRY_VERSION ||
    !sha(entry.candidateSha, 40) ||
    entry.candidateSha !== ctx.commit ||
    !normalizeIpfsCid(entry.releaseCid) ||
    normalizeIpfsCid(entry.releaseCid) !== normalizeIpfsCid(ctx.pilotReleaseCid) ||
    timestamp(entry.capturedAt) === null ||
    timestamp(entry.capturedAt) > Date.parse(ctx.generatedAt) ||
    !['deploymentsDigest', 'profileDigest', 'catalogDigest'].every(key => sha(entry[key], 64) && entry[key] === binding[key]) ||
    !sha(entry.productBuildDigest, 64) ||
    !sha(entry.webBuildDigest, 64) ||
    entry.productBuildDigest === entry.webBuildDigest
  )
    return result('fail', 'The review must match this commit, executable, deployment, profile and catalogue. Supply both client build digests.');
  if (
    !exact(entry.services, ['apiSha', 'signalSha', 'custodySha', 'signalProtocol']) ||
    !['apiSha', 'signalSha', 'custodySha'].every(key => sha(entry.services[key], 40)) ||
    entry.services.signalProtocol !== 5
  )
    return result('fail', 'Record the deployed API, custody and signaling commits with the supported room protocol.');
  const c = entry.coverage;
  if (
    !exact(c, ['activeTracks', 'retainedTracks', 'scheduledTracks', 'recoveredTracks', 'nativeArtists', 'unresolvedIncidents']) ||
    !Object.values(c).every(count) ||
    !binding.usable ||
    c.activeTracks < binding.startupTracks ||
    c.retainedTracks !== c.activeTracks ||
    c.scheduledTracks !== c.activeTracks ||
    c.recoveredTracks < 1 ||
    c.recoveredTracks > c.activeTracks ||
    c.nativeArtists < 2 ||
    c.unresolvedIncidents !== 0
  )
    return result('fail', 'Review every active title, retention and renewal, two artist accounts, independent recovery and any unresolved incidents.');
  // A digest keeps the review tied to a private, independently inspected report.
  // It cannot authenticate the contents of that report.
  if (!exact(entry.reviews, proofs) || !proofs.every(key => sha(entry.reviews[key], 64)) || new Set(Object.values(entry.reviews)).size !== proofs.length)
    return result('fail', 'Each required private review needs its own report digest.');
  return result(
    'pass',
    `Operator recorded ${c.activeTracks} active titles, ${c.recoveredTracks} recovered and ${c.nativeArtists} artists. Private findings need human review.`
  );
}

function playback(files, entry, ctx) {
  const result = (status, detail) => gate('pilot-device-evidence', status, 'First sound on supported devices', detail, 'first-sound JSON');
  if (!files?.length) return result('blocked', 'Collect the Web and Product first-sound exports on the release hardware.');
  if (!Array.isArray(files) || files.some(data => validateFirstSoundEvidence(data).length > 0 || data.samples.length === 0))
    return result('fail', 'Invalid, empty or incompatible first-sound export.');
  for (const item of files) {
    const { candidate, profile } = item;
    if (!isPilotPlaybackProfile(profile))
      return result('fail', 'A first-sound surface conflicts with its recorded device, OS or browser. Check the original profile.');
    const product = profile.surface.startsWith('product-');
    const capture = timestamp(item.capturedAt);
    if (
      candidate.gitSha !== ctx.commit ||
      capture === null ||
      capture > Date.parse(ctx.generatedAt) ||
      item.samples.some(sample => timestamp(sample.capturedAt) === null || timestamp(sample.capturedAt) > capture) ||
      (product &&
        (!version(candidate.productAppVersion) ||
          version(candidate.productAppVersion) !== version(ctx.productAppVersion) ||
          !normalizeIpfsCid(candidate.deployedCid) ||
          normalizeIpfsCid(candidate.deployedCid) !== normalizeIpfsCid(ctx.pilotReleaseCid))) ||
      (!product && (candidate.productAppVersion !== null || candidate.deployedCid !== null)) ||
      (entry && candidate.buildConfigDigest !== (product ? entry.productBuildDigest : entry.webBuildDigest))
    )
      return result('fail', 'Playback observations have incompatible builds, client families, executable or capture times.');
  }
  const report = buildFirstSoundReadinessReport(
    files.map((data, index) => ({ path: String(index), data })),
    { expectedCommit: ctx.commit }
  );
  if (report.counts.fail) return result('fail', `${report.counts.fail} device, budget, identity or controlled playback checks failed.`);
  const heard = files.every(file =>
    file.samples.every(s => s.scenario !== 'ordinary-playback' || (s.measurement === 'human-confirmed' && s.streaming.observed === true))
  );
  if (!heard) return result('fail', 'Ordinary playback needs human confirmation and current reader observations.');
  if (report.counts.notRun || !entry) return result('not-run', `Waiting for deployment binding or ${report.counts.notRun} missing playback checks.`);
  return result('pass', `${report.profiles.length} profiles and ${report.readers.samples} ordinary reader samples checked against the selected builds.`);
}
export function entryGates(input, ctx) {
  return [receipt(input.entryEvidence, ctx), playback(input.firstSoundEvidence, input.entryEvidence, ctx)];
}

export function eligibility(required, pilot, evidence) {
  const blockers = required.filter(item => item.status !== 'pass').map(item => item.id);
  const review = pilot.filter(item => item.status !== 'pass').map(item => item.id);
  const decision = evidence?.goNoGo?.decision;
  const stop = pilot.some(item => item.id === 'pilot-stop-rule' && item.status === 'fail');
  const entryReady =
    required.length > 0 && blockers.length === 0 && !stop && !pilot.some(item => item.status === 'fail') && decision !== 'no-go' && decision !== 'hold';
  const go = entryReady && !!evidence && decision === 'go' && review.length === 0 && pilot.length > 0;
  return {
    entryReady,
    go,
    action: stop ? 'pause' : decision === 'no-go' ? 'no-go' : go ? 'go' : entryReady && !evidence ? 'owner-review' : 'hold',
    entryBlockers: blockers,
    assessmentBlockers: review
  };
}

export function reportExit(report, { requireGo, requireEntry }) {
  if (report.summary.failCount > 0) return 1;
  if ((requireGo && !report.eligibility.go) || (requireEntry && !report.eligibility.entryReady)) return 2;
  return 0;
}
