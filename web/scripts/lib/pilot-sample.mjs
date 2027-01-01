import { count, fields, object } from './pilot-entry.mjs';

export const tasks = ['publish', 'startRoom', 'joinFromLinkOrQr', 'recoverAfterInterruption', 'inspectSplit', 'supportArtist'];
const continents = ['africa', 'asia', 'europe', 'northAmerica', 'southAmerica', 'oceania', 'antarctica'];
const failures = ['userCanceled', 'unavailable', 'timeout', 'refused', 'insufficientFunds', 'connection', 'other'];
const fixes = [
  'publication',
  'access',
  'first-sound',
  'room-join',
  'playback',
  'artwork',
  'recovery',
  'support',
  'value-flow',
  'accessibility',
  'privacy',
  'performance',
  'host',
  'instructions'
];
const optional = (o, k) => o === undefined || fields(o, k);
export function aggregateShape(pilot) {
  if (!fields(pilot, ['schemaVersion', 'candidate', 'participants', 'tasks', 'outcomeMetrics', 'joinAttempts', 'privacy', 'goNoGo', 'concurrentFailures']))
    return false;
  const { candidate, participants, outcomeMetrics: m, joinAttempts, privacy, goNoGo, concurrentFailures } = pilot;
  return (
    optional(candidate, ['gitSha', 'productAppVersion', 'runtimeAdapterKind', 'productChain', 'deployedCid', 'capturedAt']) &&
    optional(participants, ['unique', 'artists', 'hosts', 'listeners', 'regions']) &&
    optional(participants?.regions, continents) &&
    optional(pilot.tasks, tasks) &&
    Object.values(pilot.tasks ?? {}).every(v => typeof v === 'boolean') &&
    optional(m, ['timeToFirstSoundSeconds', 'recoveryTimeSeconds', 'supportCompletion', 'understanding']) &&
    optional(m?.timeToFirstSoundSeconds, ['median', 'p95', 'sampleSize']) &&
    optional(m?.recoveryTimeSeconds, ['median', 'sampleSize']) &&
    optional(m?.understanding, ['artistControlYes', 'artistControlNo', 'valueFlowYes', 'valueFlowNo']) &&
    optional(m?.supportCompletion, ['completed', 'failed', 'failureCategories']) &&
    optional(m?.supportCompletion?.failureCategories, failures) &&
    optional(joinAttempts, ['observed', 'successful', 'relayed', 'failureCategories']) &&
    optional(joinAttempts?.failureCategories, failures) &&
    optional(concurrentFailures, ['affected']) &&
    optional(privacy, [
      'consentCaptured',
      'aggregateOnly',
      'continuousLocationCollected',
      'walletLinkedListeningHistoryCollected',
      'rawInterviewResponsesStored'
    ]) &&
    optional(goNoGo, ['decision', 'prioritizedFixes']) &&
    (!goNoGo || (['go', 'no-go', 'hold'].includes(goNoGo.decision) && validFixes(goNoGo.prioritizedFixes)))
  );
}

export function validFixes(values) {
  return (
    Array.isArray(values) &&
    values.length === 3 &&
    new Set(values).size === 3 &&
    values.every(value => typeof value === 'string' && (fixes.includes(value) || /^#[1-9]\d{0,7}$/.test(value)))
  );
}

export function total(map, allowed) {
  if (!fields(map, allowed) || !Object.values(map).every(count)) return null;
  const n = Object.values(map).reduce((a, b) => a + b, 0);
  return count(n) ? n : null;
}
export function countedFailures(map, failed) {
  return count(failed) && total(map, failures) === failed;
}
function gate(id, status, label, detail) {
  return { id, status, label, detail, source: 'pilot JSON' };
}

export function sampleGates(evidence) {
  const { participants: p, concurrentFailures, joinAttempts: j } = evidence;
  const n = p?.unique;
  const roles = [p?.artists, p?.hosts, p?.listeners];
  const sample = (status, detail) => gate('pilot-sample', status, 'Pilot sample', detail);
  const gates = [];
  if (!object(p)) gates.push(sample('not-run', 'Supply consented participants and aggregate roles.'));
  else if (
    !count(n) ||
    n === 0 ||
    n > 42 ||
    !roles.every(value => count(value) && value > 0 && value <= n) ||
    roles.reduce((a, b) => a + b, 0) < n ||
    total(p.regions, continents) !== n
  )
    gates.push(
      sample('fail', 'Expected 1–42 distinct people. Include an artist, a host and a listener. Roles may overlap. Continent totals must match the sample.')
    );
  else if (Object.values(p.regions).filter(v => v > 0).length < 2)
    gates.push(sample('not-run', 'The multi-continent pilot needs observations from another region.'));
  else gates.push(sample('pass', `${n} participants. Overlapping roles include ${p.artists} artists, ${p.hosts} hosts and ${p.listeners} listeners.`));

  const affected = concurrentFailures?.affected;
  if (!count(affected) || !count(n) || affected > n)
    gates.push(gate('pilot-stop-rule', 'fail', 'Concurrent failures', 'Record the maximum concurrent count of people affected by key or join failures.'));
  else
    gates.push(
      gate(
        'pilot-stop-rule',
        affected >= 2 ? 'fail' : 'pass',
        'Concurrent failures',
        affected >= 2 ? 'Pause the pilot. Review the incident and the compatible rollback with the owner.' : 'No multi-participant interruption was reported.'
      )
    );

  const joins = (status, detail) => gate('pilot-join-target', status, 'Pilot join target', detail);
  if (!object(j)) gates.push(joins('not-run', 'Awaiting observed join attempts.'));
  else if (
    ![j.observed, j.successful, j.relayed].every(count) ||
    j.successful > j.observed ||
    j.relayed > j.observed ||
    !countedFailures(j.failureCategories, j.observed - j.successful)
  )
    gates.push(joins('fail', 'Join, relay and categorized failure counts must reconcile with observed attempts.'));
  else if (!j.observed) gates.push(joins('not-run', 'Awaiting at least 20 attempts.'));
  else {
    const { observed: N, successful: k } = j;
    const proportion = k / N;
    // Wilson score interval for the observed attempts, without a continuity correction.
    const z = 1.959963984540054;
    const denominator = 1 + (z * z) / N;
    const centre = (proportion + (z * z) / (2 * N)) / denominator;
    const radius = (z * Math.sqrt((proportion * (1 - proportion) + (z * z) / (4 * N)) / N)) / denominator;
    const pct = value => (100 * Math.min(1, Math.max(0, value))).toFixed(1) + '%';
    const status = N < 20 ? 'not-run' : BigInt(k) * 20n >= BigInt(N) * 19n ? 'pass' : 'fail';
    gates.push(
      joins(
        status,
        `${k}/${N} joined (${pct(proportion)}). 95% Wilson interval ${pct(centre - radius)}–${pct(centre + radius)}. ${j.relayed} relayed. Target ≥95% over ≥20 attempts. Repeat attempts can be correlated.`
      )
    );
  }
  return gates;
}
