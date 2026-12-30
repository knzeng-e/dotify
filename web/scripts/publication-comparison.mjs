import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import { validateCandidate, validateFirstSoundEvidence, validateProfile } from './first-sound-readiness.mjs';

const durations = ['prepare', 'audio', 'transfer', 'cover', 'assets', 'details', 'service', 'approval', 'confirmation', 'catalog', 'total'];
const positive = n => Number.isSafeInteger(n) && n > 0;
const bounded = n => Number.isSafeInteger(n) && n >= 0 && n <= 24 * 60 * 60 * 1000;
const record = o => Boolean(o && typeof o === 'object' && !Array.isArray(o));
const keys = (o, list) => record(o) && Object.keys(o).length === list.length && list.every(k => Object.hasOwn(o, k));

class ComparisonError extends Error {}
function requireObservation(ok, reason) {
  if (!ok) throw new ComparisonError(reason);
}

function checkPublication(sample, layout) {
  requireObservation(
    keys(sample, ['schema', 'source', 'build', 'layout', 'audio', 'cover', 'serial', 'checks', 'ms']) &&
      sample.schema === 'dotify-publication-v1' &&
      sample.source === 'studio' &&
      sample.layout === layout,
    'Use one Studio timing of the expected layout per side.'
  );
  requireObservation(
    sample.serial === true && sample.audio === 'posted' && sample.cover === 'posted' && bounded(sample.checks),
    'Both attempts must upload new audio and a cover in sequence.'
  );
  const { ms, build } = sample;
  requireObservation(
    keys(build, ['sha', 'config', 'product']) &&
      typeof build.sha === 'string' &&
      typeof build.config === 'string' &&
      /^[a-f0-9]{40}$/.test(build.sha) &&
      /^[a-f0-9]{64}$/.test(build.config) &&
      (build.product === null || (typeof build.product === 'string' && /^\[\d+,\s*\d+,\s*\d+\]$/.test(build.product))),
    'A clean embedded build identity is required.'
  );
  requireObservation(
    keys(ms, durations) &&
      durations.every(k => bounded(ms[k])) &&
      ms.transfer <= ms.audio &&
      ms.transfer > 0 &&
      ms.assets === ms.audio + ms.cover &&
      ms.total === ms.prepare + ms.assets + ms.details + ms.service + ms.approval + ms.confirmation + ms.catalog,
    'Publication timings are incomplete or inconsistent.'
  );
}

function checkDevice({ profile, candidate }, build) {
  requireObservation(
    keys(candidate, ['gitSha', 'buildConfigDigest', 'productAppVersion', 'deployedCid']) &&
      keys(profile, ['surface', 'device', 'os', 'browser', 'productHostVersion', 'connection']) &&
      !validateCandidate(candidate) &&
      !validateProfile(profile) &&
      typeof profile.surface === 'string' &&
      candidate.gitSha === build.sha &&
      candidate.buildConfigDigest === build.config &&
      candidate.productAppVersion === build.product,
    'The device capture and publication must match the clean build and configuration.'
  );
  const product = profile.surface.startsWith('product-');
  requireObservation(
    product
      ? Boolean(candidate.productAppVersion && typeof candidate.deployedCid === 'string' && typeof profile.productHostVersion === 'string')
      : candidate.productAppVersion === null && candidate.deployedCid === null,
    'Use the matching Web or Product deployment profile.'
  );
}

function validatedRun(run, layout) {
  requireObservation(keys(run, ['input', 'publication', 'solo', 'room']), 'A run must contain input, publication, solo and room.');
  const { input, publication, solo, room } = run;
  requireObservation(
    keys(input, ['durationSeconds', 'audioKiB', 'coverKiB', 'format', 'newPublication', 'coldGuest', 'sameTrackChecked']) &&
      ['wav', 'mp3', 'm4a', 'aac', 'flac', 'ogg'].includes(input.format) &&
      [input.durationSeconds, input.audioKiB, input.coverKiB].every(positive) &&
      input.newPublication === true &&
      input.coldGuest === true &&
      input.sameTrackChecked === true,
    'Record comparable input sizes and confirm fresh material, a cold guest and same-track playback.'
  );
  checkPublication(publication, layout);
  requireObservation(validateFirstSoundEvidence(solo).length === 0 && solo.samples.length === 1, 'Use a fresh single-sample first-sound export.');
  checkDevice(solo, publication.build);
  const [sample] = solo.samples;
  requireObservation(
    sample.cacheState === 'cold' &&
      sample.scenario === 'ordinary-playback' &&
      sample.outcome === 'first-audio' &&
      sample.measurement === 'human-confirmed' &&
      positive(sample.firstSoundMs) &&
      sample.firstSoundMs <= 120000 &&
      sample.streaming.observed &&
      !sample.streaming.authenticationFailed &&
      Date.parse(sample.capturedAt) <= Date.parse(solo.capturedAt),
    'Confirm one successful cold streaming sample on the selected device.'
  );
  requireObservation(
    keys(room, ['schema', 'source', 'id', 'measurement', 'candidate', 'profile', 'ms']) &&
      room.schema === 'dotify-room-sound-v1' &&
      room.source === 'guest' &&
      room.measurement === 'human-confirmed' &&
      typeof room.id === 'string' &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(room.id) &&
      keys(room.ms, ['joined', 'playing', 'heard']) &&
      Object.values(room.ms).every(bounded) &&
      room.ms.joined <= room.ms.playing &&
      room.ms.playing <= room.ms.heard &&
      room.ms.heard > 0 &&
      room.ms.heard <= 120_000,
    'Confirm a fresh guest sample on a live remote stream.'
  );
  checkDevice(room, publication.build);
  requireObservation(isDeepStrictEqual(room.candidate, solo.candidate), 'The solo and guest readers must use the same release.');
  return { ...publication.ms, solo: sample.firstSoundMs, roomJoined: room.ms.joined, roomPlaying: room.ms.playing, roomHeard: room.ms.heard };
}

// Two operator-observed runs are directional. A submitted JSON file cannot
// authenticate a publication, the chosen content, or a person's statement.
export function comparePublications(pair) {
  requireObservation(keys(pair, ['standard', 'compact']), 'Provide exactly one standard and one compact run.');
  const { standard, compact } = pair;
  const before = validatedRun(standard, 'unixfs-files-v1');
  const after = validatedRun(compact, 'rendition-pack-v1');
  requireObservation(
    isDeepStrictEqual(standard.solo.candidate, compact.solo.candidate) &&
      isDeepStrictEqual(standard.solo.profile, compact.solo.profile) &&
      isDeepStrictEqual(standard.room.profile, compact.room.profile) &&
      standard.solo.samples[0].flow === compact.solo.samples[0].flow &&
      standard.solo.samples[0].streaming.compatibilityReader === compact.solo.samples[0].streaming.compatibilityReader,
    'Use the same candidate, device profiles, access path and reader on both sides.'
  );
  requireObservation(
    standard.solo.samples[0].id !== compact.solo.samples[0].id && standard.room.id !== compact.room.id,
    'Do not reuse solo or guest observations.'
  );
  requireObservation(
    standard.input.format === compact.input.format &&
      ['durationSeconds', 'audioKiB', 'coverKiB'].every(k => {
        const a = standard.input[k],
          b = compact.input[k];
        return Math.max(a, b) <= Math.min(a, b) * 1.1;
      }),
    'Use the same format and keep duration, audio size and cover size within ten percent.'
  );
  return {
    status: 'paired-observations',
    unit: 'ms',
    pairs: 1,
    measurements: Object.fromEntries(Object.keys(before).map(k => [k, { standard: before[k], compact: after[k], compactMinusStandard: after[k] - before[k] }]))
  };
}

function privateInput(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    requireObservation(
      stat.isFile() && stat.size <= 256 * 1024 && (stat.mode & 0o077) === 0 && stat.uid === process.getuid(),
      'Use a private regular JSON file up to 256 KiB owned by this user.'
    );
    return JSON.parse(readFileSync(fd, 'utf8'));
  } finally {
    closeSync(fd);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    requireObservation(process.argv.length === 3, 'Usage: npm run compare:publication -- /private/path/pair.json');
    process.stdout.write(JSON.stringify(comparePublications(privateInput(process.argv[2])), null, 2) + '\n');
  } catch (error) {
    process.stderr.write((error instanceof ComparisonError ? error.message : 'Cannot read the private comparison file.') + '\n');
    process.exitCode = 1;
  }
}
