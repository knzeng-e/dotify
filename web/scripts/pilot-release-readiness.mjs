#!/usr/bin/env node

// W13 pilot release readiness gate.
//
// This command is deliberately read-only. It reconciles local W01-W12 evidence,
// Product DevNet static/live journey evidence, the reversible release plan, and
// optional aggregate pilot evidence. Missing live/pilot inputs stay visible as
// blocked or not-run; only unsafe or inconsistent local release state exits
// non-zero.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CID } from 'multiformats/cid';

import { isProductGuestOrigin } from '../shared/product-guest-origin.mjs';
import { readEntryBinding, timestamp, count as isNonNegativeInteger, entryGates, eligibility, reportExit } from './lib/pilot-entry.mjs';
import { aggregateShape, countedFailures, sampleGates, tasks as REQUIRED_PILOT_TASKS, validFixes } from './lib/pilot-sample.mjs';
import { normalizeIpfsCid } from './lib/ipfs-cid.mjs';
import {
  buildProductDevnetJourneyReport,
  EXPECTED_PRODUCT_DEVNET,
  gitCommit,
  readProductDevnetSnapshot,
  summarizeGates
} from './product-devnet-journey-harness.mjs';

export const PILOT_RELEASE_SCHEMA_VERSION = 3;
export const ROLLBACK_EVIDENCE_SCHEMA_VERSION = 1;

const DEPENDENCIES = ['W01', 'W02', 'W03', 'W04', 'W05', 'W06', 'W07', 'W08', 'W09', 'W10', 'W11', 'W12'];

const REQUIRED_RELEASE_PLAN_SECTIONS = [
  'Release Candidate',
  'Environment And Config Diff',
  'Contracts And Product Bundle',
  'Rollback',
  'Monitoring',
  'Supported Surfaces',
  'Pilot Protocol',
  'Data Collection',
  'Go/No-Go Record'
];

const REQUIRED_PILOT_METRIC_GROUPS = ['timeToFirstSoundSeconds', 'recoveryTimeSeconds', 'supportCompletion', 'understanding'];

function gate(status, id, label, detail, source = 'local') {
  return { id, label, status, detail, source };
}

function pass(id, label, detail, source) {
  return gate('pass', id, label, detail, source);
}

function fail(id, label, detail, source) {
  return gate('fail', id, label, detail, source);
}

function blocked(id, label, detail, source) {
  return gate('blocked', id, label, detail, source);
}

function notRun(id, label, detail, source) {
  return gate('not-run', id, label, detail, source);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Only these messages may reach stderr. Filesystem and JSON errors can
// contain private paths or fragments of the supplied evidence.
class PilotInputError extends Error {}

function readOptionalJson(path, option) {
  if (!path) return null;
  let value;
  try {
    value = readJson(path);
  } catch {
    throw new PilotInputError(`Supply a readable JSON file for ${option}.`);
  }
  if (!isPlainObject(value)) throw new PilotInputError(`Supply a JSON object for ${option}.`);
  return value;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isFullGitSha(value) {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value) && !/^0+$/.test(value);
}

function versionText(appVersion) {
  if (Array.isArray(appVersion) && appVersion.length === 3 && appVersion.every(isNonNegativeInteger)) return `[${appVersion.join(', ')}]`;
  if (typeof appVersion === 'string' && /^\[\s*\d+,\s*\d+,\s*\d+\s*\]$/.test(appVersion))
    return (
      '[' +
      appVersion
        .slice(1, -1)
        .split(',')
        .map(part => part.trim())
        .join(', ') +
      ']'
    );
  return null;
}

export function referencesPull(subject, number) {
  return [...subject.matchAll(/#(\d+)\b/g)].some(match => match[1] === String(number));
}

function gitSubjects(repoRoot) {
  try {
    return execFileSync('git', ['-C', repoRoot, 'log', '--format=%s'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}

function gitMergeBase(repoRoot, left, right) {
  try {
    execFileSync('git', ['-C', repoRoot, 'merge-base', '--is-ancestor', left, right], {
      stdio: ['ignore', 'ignore', 'ignore']
    });
    return true;
  } catch {
    return false;
  }
}

function gitRefExists(repoRoot, ref) {
  try {
    execFileSync('git', ['-C', repoRoot, 'rev-parse', '--verify', `${ref}^{commit}`], {
      stdio: ['ignore', 'ignore', 'ignore']
    });
    return true;
  } catch {
    return false;
  }
}

function extractPullNumber(text) {
  const urlMatch = text.match(/github\.com\/knzeng-e\/dotify\/pull\/(\d+)/i);
  if (urlMatch) return Number.parseInt(urlMatch[1], 10);

  const prMatch = text.match(/\b(?:PR|draft PR|ready-for-review PR)\s+#(\d+)/i);
  if (prMatch) return Number.parseInt(prMatch[1], 10);

  return null;
}

function extractLineValue(text, label) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lines = text.split('\n');
  const start = lines.findIndex(line => new RegExp(`^- ${escaped}:\\s*`).test(line));
  if (start === -1) return null;

  const first = lines[start].replace(new RegExp(`^- ${escaped}:\\s*`), '').trim();
  const continuations = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('  ') && !line.startsWith('\t')) break;
    if (line.trim()) continuations.push(line.trim());
  }

  return [first, ...continuations].join(' ').trim();
}

export function evaluateDependencyEvidence(repoRoot) {
  const gates = [];
  const subjects = gitSubjects(repoRoot);
  const integrationRef = gitRefExists(repoRoot, 'origin/dev') ? 'origin/dev' : gitRefExists(repoRoot, 'dev') ? 'dev' : null;

  if (!integrationRef) {
    gates.push(notRun('candidate-includes-origin-dev', 'Candidate includes dev', 'No local dev/origin-dev ref is available in this checkout.', 'git'));
  } else if (gitMergeBase(repoRoot, integrationRef, 'HEAD')) {
    gates.push(pass('candidate-includes-origin-dev', 'Candidate includes dev', `HEAD contains ${integrationRef}.`, 'git'));
  } else {
    gates.push(fail('candidate-includes-origin-dev', 'Candidate includes dev', `HEAD does not contain ${integrationRef}.`, 'git'));
  }

  for (const id of DEPENDENCIES) {
    const path = resolve(repoRoot, `docs/backlog/implementation/evidence/${id}.md`);
    if (!existsSync(path)) {
      gates.push(fail(`dependency:${id}:evidence`, `${id} evidence`, 'Evidence file is missing.', path));
      continue;
    }

    const text = readFileSync(path, 'utf8');
    gates.push(pass(`dependency:${id}:evidence`, `${id} evidence`, 'Evidence file is present.', path));

    const pullNumber = extractPullNumber(text);
    if (!pullNumber) {
      gates.push(fail(`dependency:${id}:pr`, `${id} PR integration`, 'No PR number could be read from the evidence file.', path));
    } else if (subjects.some(subject => referencesPull(subject, pullNumber))) {
      gates.push(pass(`dependency:${id}:pr`, `${id} PR integration`, `PR #${pullNumber} is present in local history.`, 'git log'));
    } else {
      gates.push(fail(`dependency:${id}:pr`, `${id} PR integration`, `PR #${pullNumber} was not found in local history.`, 'git log'));
    }

    const readiness = extractLineValue(text, 'Release readiness') ?? 'not recorded';
    gates.push((readiness === 'not recorded' ? notRun : pass)(`dependency:${id}:release-state`, `${id} historical release note`, readiness, path));
  }

  return gates;
}

export function evaluateReleasePackage(repoRoot) {
  const gates = [];
  const planPath = resolve(repoRoot, 'docs/operations/pilot-release-plan.md');

  if (!existsSync(planPath)) {
    gates.push(fail('release-plan', 'Pilot release plan', 'docs/operations/pilot-release-plan.md is missing.', planPath));
  } else {
    const text = readFileSync(planPath, 'utf8');
    gates.push(pass('release-plan', 'Pilot release plan', 'Reversible release plan is present.', planPath));

    for (const section of REQUIRED_RELEASE_PLAN_SECTIONS) {
      const heading = `## ${section}`;
      if (text.includes(heading)) {
        gates.push(pass(`release-plan:${section}`, section, 'Required section is present.', planPath));
      } else {
        gates.push(fail(`release-plan:${section}`, section, `Missing section heading "${heading}".`, planPath));
      }
    }

    if (/\b(TODO|TBD|FIXME)\b/i.test(text)) {
      gates.push(fail('release-plan:placeholders', 'Release plan placeholders', 'Plan contains TODO/TBD/FIXME placeholders.', planPath));
    } else {
      gates.push(pass('release-plan:placeholders', 'Release plan placeholders', 'No placeholder markers remain.', planPath));
    }
  }

  const sequence = readJson(resolve(repoRoot, 'docs/backlog/implementation/sequence.json'));
  const backlog = readJson(resolve(repoRoot, 'docs/backlog/backlog.json'));
  const w13 = sequence.sequences?.find(item => item.id === 'W13');
  const backlogW13 = backlog.items?.find(item => item.id === 'W13');

  if (w13?.issue === 158 && backlogW13?.issue === 158) {
    gates.push(pass('w13-issue-mapping', 'W13 issue mapping', 'W13 maps to GitHub issue #158 in sequence and backlog manifests.', 'backlog manifests'));
  } else {
    gates.push(fail('w13-issue-mapping', 'W13 issue mapping', 'Expected W13 issue #158 in sequence.json and backlog.json.', 'backlog manifests'));
  }

  return gates;
}

const pallets = ['cutPallet', 'loupePallet', 'ownershipPallet', 'registryPallet', 'royaltiesPallet', 'accessPallet', 'metadataPallet'];

function isContractAddress(value) {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && !/^0x0+$/.test(value);
}

export function evaluateContractInventory(deployments) {
  const gates = [];
  const addresses = ['factory', 'directory', 'initializer'].map(name => deployments?.[name]).concat(pallets.map(name => deployments?.pallets?.[name]));
  if (
    isPlainObject(deployments?.pallets) &&
    Object.keys(deployments.pallets).length === pallets.length &&
    deployments.nativeTokenDecimals === 10 &&
    addresses.every(isContractAddress)
  ) {
    gates.push(pass('contract-addresses', 'Contract address inventory', `${addresses.length} EVM addresses are well formed.`, 'deployments.json'));
  } else {
    gates.push(
      fail(
        'contract-addresses',
        'Contract address inventory',
        'Require three nonzero roles, all seven known modules and ten native decimals.',
        'deployments.json'
      )
    );
  }

  const normalized = addresses.map(value => (typeof value === 'string' ? value.toLowerCase() : ''));
  if (new Set(normalized).size === normalized.length) {
    gates.push(pass('contract-address-uniqueness', 'Contract address uniqueness', 'No duplicate deployment addresses.', 'deployments.json'));
  } else {
    gates.push(fail('contract-address-uniqueness', 'Contract address uniqueness', 'Duplicate deployment address detected.', 'deployments.json'));
  }

  return gates;
}

export function evaluatePublishedReleaseBinding(env, pilotReleaseCid, productSmokeEvidence, roomEvidence) {
  const gates = [];
  const adapter = env.VITE_DOTIFY_RUNTIME_ADAPTER;
  const chain = env.VITE_DOTIFY_PRODUCT_CHAIN;
  gates.push(
    adapter === 'product-cdm' && chain === 'devnet'
      ? pass('pilot-release-profile', 'Published Product profile', 'Tracked release uses product-cdm/devnet.', 'web/.env.product-devnet')
      : fail('pilot-release-profile', 'Published Product profile', 'Expected the product-cdm runtime adapter and devnet chain.', 'web/.env.product-devnet')
  );

  const releaseCid = normalizeIpfsCid(pilotReleaseCid);
  if (!releaseCid) {
    gates.push(blocked('pilot-release-cid', 'Published Product CID', 'Supply the current product-cdm executable CID with --pilot-release-cid.', 'operator'));
    return gates;
  }
  const smokeCid = productSmokeEvidence ? normalizeIpfsCid(productSmokeEvidence.candidate?.deployedCid) : null;
  const roomCid = roomEvidence ? normalizeIpfsCid(roomEvidence.candidate?.deployedCid) : null;
  if ((productSmokeEvidence && smokeCid !== releaseCid) || (roomEvidence && roomCid !== releaseCid)) {
    gates.push(
      fail(
        'pilot-release-cid',
        'Published Product CID',
        'Product payment/key and room evidence must match --pilot-release-cid for this published CDM release.',
        'Product host/room JSON'
      )
    );
  } else {
    gates.push(
      pass(
        'pilot-release-cid',
        'Published Product CID',
        `Operator-supplied ${releaseCid}; all supplied Product evidence matches it. Verify DotNS read-back separately.`,
        'operator'
      )
    );
  }
  return gates;
}

// The journey checks can pass individually on different Hosts. Only a
// passing Product matrix row pairs the unlock and the Room on one surface.
function productSurfaceGate(productJourney, input) {
  const matched = productJourney.surfaceMatrix.find(
    row => (row.hostSurface === 'product-desktop' || row.hostSurface === 'product-web-gateway') && row.status === 'pass'
  );
  // entryGates separately verifies candidate and build digests, all profile
  // budgets and the controlled failures. A controlled failure alone is not
  // an ordinary playback observation on this Host.
  const heard =
    matched &&
    Array.isArray(input.firstSoundEvidence) &&
    input.firstSoundEvidence.some(
      file =>
        file?.profile?.surface === matched.hostSurface &&
        file.profile.productHostVersion === input.productSmokeEvidence.hostVersion &&
        Array.isArray(file.samples) &&
        file.samples.some(sample => sample?.scenario === 'ordinary-playback' && sample.flow === 'authorized-protected' && sample.outcome === 'first-audio')
    );
  return heard
    ? pass(
        'pilot-product-surface',
        'Matched Product evidence',
        `${matched.surface} has matching payment/key, Room and protected playback evidence on the same Host version.`,
        'Product journey'
      )
    : blocked(
        'pilot-product-surface',
        'Matched Product evidence',
        'Use the same Product Desktop or Web gateway version for payment/key, a walletless Room and ordinary protected first sound.',
        'Product journey'
      );
}

function validatePilotCandidate(pilotEvidence, context = {}) {
  const candidate = pilotEvidence?.candidate;
  const expectedCommit = typeof context.commit === 'string' && context.commit !== 'unknown' ? context.commit : null;
  const expectedAppVersion = versionText(context.productAppVersion);
  const expectedPilotReleaseCid = normalizeIpfsCid(context.pilotReleaseCid);
  const expectedAdapter = context.runtimeAdapterKind;
  const expectedChain = context.productChain;
  const requirePilotReleaseCid = context.requirePilotReleaseCid === true;
  const generatedAtMs = timestamp(context.generatedAt) ?? Date.now();
  const problems = [];

  if (!isPlainObject(candidate)) {
    return {
      passed: false,
      detail:
        'Expected candidate.gitSha, candidate.productAppVersion, candidate.runtimeAdapterKind, candidate.productChain, candidate.deployedCid, and candidate.capturedAt.'
    };
  }

  if (!isFullGitSha(candidate.gitSha) || !isFullGitSha(expectedCommit)) {
    problems.push('candidate.gitSha must be a full 40-character git SHA');
  } else if (expectedCommit && candidate.gitSha !== expectedCommit) {
    problems.push('candidate.gitSha does not match the reviewed commit');
  }

  const candidateVersion = versionText(candidate.productAppVersion);
  if (!candidateVersion || !expectedAppVersion) {
    problems.push('candidate.productAppVersion must be a Product appVersion string or number array');
  } else if (expectedAppVersion && candidateVersion !== expectedAppVersion) {
    problems.push('candidate.productAppVersion does not match the reviewed Product version');
  }

  if (candidate.runtimeAdapterKind !== 'product-cdm' || candidate.runtimeAdapterKind !== expectedAdapter) {
    problems.push(`candidate.runtimeAdapterKind must match the published product-cdm profile`);
  }
  if (candidate.productChain !== 'devnet' || candidate.productChain !== expectedChain) {
    problems.push(`candidate.productChain must match the published devnet profile`);
  }

  const candidateCid = normalizeIpfsCid(candidate.deployedCid);
  if (requirePilotReleaseCid && !expectedPilotReleaseCid) {
    problems.push('a valid --pilot-release-cid from the published product-cdm deployment is required');
  }
  if (!candidateCid) {
    problems.push('candidate.deployedCid must be a valid IPFS CID for the deployed candidate');
  } else if (expectedPilotReleaseCid && candidateCid !== expectedPilotReleaseCid) {
    problems.push('candidate.deployedCid does not match --pilot-release-cid');
  }

  const capturedAtMs = timestamp(candidate.capturedAt);
  if (capturedAtMs === null) {
    problems.push('candidate.capturedAt must be an ISO timestamp');
  } else if (capturedAtMs > generatedAtMs + 5 * 60_000) {
    problems.push('candidate.capturedAt is later than the readiness report');
  }

  return {
    passed: problems.length === 0,
    detail:
      problems.length === 0
        ? `Candidate ${candidate.gitSha} ${candidateVersion} (${candidate.runtimeAdapterKind}/${candidate.productChain}) deployed as ${candidateCid}.`
        : problems.join('; ')
  };
}

function validateSecondsMetric(metrics, key, requiredFields, problems) {
  const value = metrics[key];
  if (!isPlainObject(value)) {
    problems.push(`${key} is missing`);
    return;
  }

  for (const field of requiredFields) {
    if (!isNonNegativeFiniteNumber(value[field])) problems.push(`${key}.${field} must be a non-negative number`);
  }
  if (!isNonNegativeInteger(value.sampleSize) || value.sampleSize === 0) problems.push(`${key}.sampleSize must be a positive integer`);
  if (isNonNegativeFiniteNumber(value.p95) && isNonNegativeFiniteNumber(value.median) && value.p95 < value.median) {
    problems.push(`${key}.p95 must be greater than or equal to median`);
  }
}

function validateOutcomeMetrics(metrics, unique) {
  const problems = [];

  if (!isPlainObject(metrics)) {
    return {
      passed: false,
      detail: `Expected aggregate metrics: ${REQUIRED_PILOT_METRIC_GROUPS.join(', ')}.`
    };
  }

  validateSecondsMetric(metrics, 'timeToFirstSoundSeconds', ['median', 'p95', 'sampleSize'], problems);
  validateSecondsMetric(metrics, 'recoveryTimeSeconds', ['median', 'sampleSize'], problems);

  const support = metrics.supportCompletion;
  if (!isPlainObject(support)) {
    problems.push('supportCompletion is missing');
  } else {
    if (!isNonNegativeInteger(support.completed)) problems.push('supportCompletion.completed must be a non-negative integer');
    if (!isNonNegativeInteger(support.failed)) problems.push('supportCompletion.failed must be a non-negative integer');
    if (
      isNonNegativeInteger(support.completed) &&
      isNonNegativeInteger(support.failed) &&
      (support.completed === 0 || !isNonNegativeInteger(support.completed + support.failed))
    ) {
      problems.push('supportCompletion must include a completed action and safe counts');
    }
    if (!countedFailures(support.failureCategories, support.failed)) problems.push('Support failure categories must reconcile with attempts');
  }

  const understanding = metrics.understanding;
  if (!isPlainObject(understanding)) {
    problems.push('understanding is missing');
  } else {
    for (const key of ['artistControlYes', 'artistControlNo', 'valueFlowYes', 'valueFlowNo']) {
      if (!isNonNegativeInteger(understanding[key])) problems.push(`understanding.${key} must be a non-negative integer`);
    }
    const artistTotal = (understanding.artistControlYes ?? 0) + (understanding.artistControlNo ?? 0);
    const valueTotal = (understanding.valueFlowYes ?? 0) + (understanding.valueFlowNo ?? 0);
    if (!isNonNegativeInteger(unique) || artistTotal > unique || valueTotal > unique) problems.push('Responses per question cannot exceed unique participants');
    if (artistTotal === 0) problems.push('understanding must include artist-control responses');
    if (valueTotal === 0) problems.push('understanding must include value-flow responses');
  }

  return {
    passed: problems.length === 0,
    detail: problems.length === 0 ? 'Time-to-first-sound, recovery, support completion, and understanding aggregates are present.' : problems.join('; ')
  };
}

function rollbackGate(context) {
  const evidence = context.rollbackEvidence;
  if (evidence == null) return blocked('rollback-rehearsal', 'Rollback rehearsal', 'Supply the separate candidate-bound rollback record.', 'rollback JSON');
  if (!isPlainObject(evidence)) return fail('rollback-rehearsal', 'Rollback rehearsal', 'Rollback JSON must be an object.', 'rollback JSON');

  const problems = [];
  const allowedKeys = (value, keys, label) => {
    if (!isPlainObject(value)) {
      problems.push(`${label} must be an object`);
      return false;
    }
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) problems.push(`${label} contains an unrecognized field`);
    }
    return true;
  };
  allowedKeys(
    evidence,
    ['schemaVersion', 'candidateSha', 'releaseCid', 'rollbackSha', 'rollbackCid', 'profile', 'dotns', 'checks', 'manifestTextUnchanged'],
    'rollback'
  );
  if (evidence.schemaVersion !== ROLLBACK_EVIDENCE_SCHEMA_VERSION) problems.push('schemaVersion must be 1');
  if (!isFullGitSha(evidence.candidateSha) || evidence.candidateSha !== context.commit) problems.push('candidateSha must match the release candidate');
  if (!isFullGitSha(evidence.rollbackSha) || evidence.rollbackSha === evidence.candidateSha) problems.push('rollbackSha must identify a distinct full commit');
  const releaseCid = normalizeIpfsCid(evidence.releaseCid);
  const rollbackCid = normalizeIpfsCid(evidence.rollbackCid);
  if (!releaseCid || releaseCid !== normalizeIpfsCid(context.pilotReleaseCid)) problems.push('releaseCid must match --pilot-release-cid');
  if (!rollbackCid || (releaseCid && CID.parse(rollbackCid).toV1().equals(CID.parse(releaseCid).toV1())))
    problems.push('rollbackCid must be a distinct valid CID');
  if (evidence.profile !== 'product-cdm' || evidence.profile !== context.runtimeAdapterKind)
    problems.push('profile must match the published product-cdm build');

  if (allowedKeys(evidence.dotns, ['rootRollbackTx', 'appRollbackTx', 'rootRestoreTx', 'appRestoreTx', 'oldReadback', 'releaseReadback'], 'dotns')) {
    const txs = ['rootRollbackTx', 'appRollbackTx', 'rootRestoreTx', 'appRestoreTx'].map(key => evidence.dotns[key]);
    if (txs.some(tx => typeof tx !== 'string' || !/^0x[0-9a-f]{64}$/i.test(tx) || /^0x0+$/i.test(tx)) || new Set(txs.map(tx => tx.toLowerCase())).size !== 4) {
      problems.push('dotns must contain four distinct finalized transaction hashes');
    }
    if (evidence.dotns.oldReadback !== true || evidence.dotns.releaseReadback !== true) problems.push('both DotNS CID read-backs must pass');
  }
  if (
    allowedKeys(
      evidence.checks,
      ['oldCatalogTracks', 'releaseCatalogTracks', 'oldKeyAccess', 'releaseKeyAccess', 'oldPlaybackObserved', 'releasePlaybackObserved', 'newPayments'],
      'checks'
    )
  ) {
    if (
      !Number.isSafeInteger(evidence.checks.oldCatalogTracks) ||
      evidence.checks.oldCatalogTracks < (context.minimumTracks ?? 1) ||
      evidence.checks.releaseCatalogTracks !== evidence.checks.oldCatalogTracks
    )
      problems.push('old and restored catalogs must have equal counts covering the candidate inventory');
    for (const key of ['oldKeyAccess', 'releaseKeyAccess', 'oldPlaybackObserved', 'releasePlaybackObserved']) {
      if (evidence.checks[key] !== true) problems.push(`checks.${key} must be true`);
    }
    if (evidence.checks.newPayments !== 0) problems.push('checks.newPayments must be zero');
  }
  if (typeof evidence.manifestTextUnchanged !== 'boolean') problems.push('manifestTextUnchanged must explicitly record whether manifest text was changed');

  return problems.length === 0
    ? pass(
        'rollback-rehearsal',
        'Rollback rehearsal',
        `Candidate-bound contenthash rollback and exact release restore passed catalog/key/playback checks without new payment; manifest text ${evidence.manifestTextUnchanged ? 'was unchanged' : 'was updated'}.`,
        'rollback JSON'
      )
    : fail('rollback-rehearsal', 'Rollback rehearsal', problems.join('; '), 'rollback JSON');
}

export function evaluatePilotEvidence(pilotEvidence, context = {}) {
  const gates = [];

  if (pilotEvidence == null) {
    gates.push(
      notRun(
        'pilot-sample',
        'Pilot sample',
        'No aggregate pilot evidence JSON was supplied. At most 42 consenting participants with overlapping roles.',
        'pilot JSON'
      )
    );
    gates.push(
      notRun(
        'pilot-tasks',
        'Pilot tasks',
        'Publish, start room, join from link/QR, recover, inspect split, and support artist remain unobserved.',
        'pilot JSON'
      )
    );
    gates.push(notRun('pilot-outcome-metrics', 'Pilot outcome metrics', 'No aggregate outcome metrics have been captured.', 'pilot JSON'));
    gates.push(notRun('pilot-join-target', 'Pilot join target', 'No 20-attempt join sample has been captured.', 'pilot JSON'));
    gates.push(
      notRun(
        'pilot-aggregate-privacy',
        'Pilot aggregate privacy',
        'No aggregate data record was supplied; do not infer consent or privacy boundaries.',
        'pilot JSON'
      )
    );
    gates.push(rollbackGate(context));
    gates.push(notRun('pilot-candidate-identity', 'Pilot candidate identity', 'No pilot candidate identity was supplied.', 'pilot JSON'));
    gates.push(notRun('go-no-go-record', 'Go/no-go record', 'No pilot decision or three prioritized fixes supplied.', 'pilot JSON'));
    return gates;
  }

  if (pilotEvidence.schemaVersion === PILOT_RELEASE_SCHEMA_VERSION) {
    gates.push(pass('pilot-schema', 'Pilot evidence schema', `schemaVersion ${PILOT_RELEASE_SCHEMA_VERSION}.`, 'pilot JSON'));
  } else {
    gates.push(fail('pilot-schema', 'Pilot evidence schema', `Expected schemaVersion ${PILOT_RELEASE_SCHEMA_VERSION}.`, 'pilot JSON'));
  }

  gates.push(
    aggregateShape(pilotEvidence)
      ? pass('pilot-secret-hygiene', 'Pilot evidence privacy hygiene', 'Fields follow the aggregate schema.', 'pilot JSON')
      : fail('pilot-secret-hygiene', 'Pilot evidence privacy hygiene', 'Unrecognized fields or invalid codes. Keep only the approved aggregates.', 'pilot JSON')
  );
  const candidate = validatePilotCandidate(pilotEvidence, context);
  if (candidate.passed) {
    gates.push(pass('pilot-candidate-identity', 'Pilot candidate identity', candidate.detail, 'pilot JSON'));
  } else {
    gates.push(fail('pilot-candidate-identity', 'Pilot candidate identity', candidate.detail, 'pilot JSON'));
  }

  gates.push(...sampleGates(pilotEvidence));
  const outcomeMetrics = validateOutcomeMetrics(pilotEvidence.outcomeMetrics, pilotEvidence.participants?.unique);
  if (outcomeMetrics.passed) {
    gates.push(pass('pilot-outcome-metrics', 'Pilot outcome metrics', outcomeMetrics.detail, 'pilot JSON'));
  } else {
    const status = isPlainObject(pilotEvidence.outcomeMetrics) ? fail : notRun;
    gates.push(status('pilot-outcome-metrics', 'Pilot outcome metrics', outcomeMetrics.detail, 'pilot JSON'));
  }

  const tasks = pilotEvidence.tasks ?? {};
  const missingTasks = REQUIRED_PILOT_TASKS.filter(task => tasks[task] !== true);
  if (missingTasks.length === 0 && outcomeMetrics.passed) {
    gates.push(pass('pilot-tasks', 'Pilot tasks', 'All W13 pilot tasks are marked observed/pass with required outcome metrics.', 'pilot JSON'));
  } else if (missingTasks.length === 0) {
    gates.push(notRun('pilot-tasks', 'Pilot tasks', 'Pilot task flags are complete, but aggregate outcome metrics are missing or invalid.', 'pilot JSON'));
  } else {
    gates.push(notRun('pilot-tasks', 'Pilot tasks', `Missing or incomplete tasks: ${missingTasks.join(', ')}.`, 'pilot JSON'));
  }

  const privacy = pilotEvidence.privacy ?? {};
  if (
    privacy.consentCaptured === true &&
    privacy.aggregateOnly === true &&
    privacy.continuousLocationCollected === false &&
    privacy.walletLinkedListeningHistoryCollected === false &&
    privacy.rawInterviewResponsesStored === false
  ) {
    gates.push(pass('pilot-aggregate-privacy', 'Pilot aggregate privacy', 'Consent and aggregate-only boundaries are explicit.', 'pilot JSON'));
  } else {
    gates.push(
      fail(
        'pilot-aggregate-privacy',
        'Pilot aggregate privacy',
        'Expected consentCaptured=true, aggregateOnly=true, and no continuous location, wallet-linked histories, or raw interviews.',
        'pilot JSON'
      )
    );
  }

  gates.push(rollbackGate(context));

  const decision = pilotEvidence.goNoGo?.decision;
  const fixes = pilotEvidence.goNoGo?.prioritizedFixes;
  if ((decision === 'go' || decision === 'no-go' || decision === 'hold') && validFixes(fixes) && candidate.passed) {
    gates.push(pass('go-no-go-record', 'Go/no-go record', `Decision ${decision} with three prioritized fixes.`, 'pilot JSON'));
  } else if ((decision === 'go' || decision === 'no-go' || decision === 'hold') && validFixes(fixes)) {
    gates.push(fail('go-no-go-record', 'Go/no-go record', 'Decision cannot be accepted until candidate identity matches the readiness report.', 'pilot JSON'));
  } else {
    gates.push(notRun('go-no-go-record', 'Go/no-go record', 'Expected decision go/no-go/hold and exactly three prioritized fixes.', 'pilot JSON'));
  }

  return gates;
}

function renderGateTable(gates) {
  return [
    '| Gate | Status | Detail | Source |',
    '| --- | --- | --- | --- |',
    ...gates.map(item => `| ${escapePipes(item.label)} | ${item.status} | ${escapePipes(item.detail)} | ${escapePipes(item.source)} |`)
  ].join('\n');
}

function escapePipes(value) {
  return String(value ?? '')
    .replaceAll('|', '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildInventory(snapshot) {
  // Keep the approved public identifiers visible without copying rejected
  // credentials, paths or additional deployment fields into either report.
  const { env, deployments } = snapshot;
  const address = value => (isContractAddress(value) ? value : 'invalid');
  const serviceUrl = value => (isProductGuestOrigin(value) ? value : 'invalid');
  const rpc = env.VITE_ETH_RPC_URL;
  const appVersionMatch = snapshot.productDeployConfigText.match(/appVersion\s*:\s*\[([^\]]+)\]/m);
  const appVersion = appVersionMatch ? versionText(`[${appVersionMatch[1]}]`) : null;
  return {
    productId: env.VITE_DOTIFY_PRODUCT_ID === EXPECTED_PRODUCT_DEVNET.productId ? env.VITE_DOTIFY_PRODUCT_ID : 'invalid',
    publicAppUrl: env.VITE_PUBLIC_APP_URL === EXPECTED_PRODUCT_DEVNET.publicAppUrl ? env.VITE_PUBLIC_APP_URL : 'invalid',
    apiUrl: serviceUrl(env.VITE_DOTIFY_API_URL),
    signalUrl: serviceUrl(env.VITE_SIGNAL_URL),
    assetHubRpcUrl: EXPECTED_PRODUCT_DEVNET.assetHubRpcUrls.some(url => url === rpc || url.replace(/\/$/, '') === rpc) ? rpc : 'invalid',
    appVersion: appVersion ?? 'unknown',
    factory: address(deployments.factory),
    directory: address(deployments.directory),
    initializer: address(deployments.initializer),
    pallets: Object.fromEntries(pallets.map(name => [name, address(deployments.pallets?.[name])]))
  };
}

export function buildPilotReleaseReport(input) {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const snapshot = input.snapshot ?? readProductDevnetSnapshot(input.repoRoot);
  const inventory = buildInventory(snapshot);
  const productJourney = buildProductDevnetJourneyReport({
    snapshot,
    productSmokeEvidence: input.productSmokeEvidence,
    roomEvidence: input.roomEvidence,
    commit: input.commit,
    generatedAt
  });
  // The host and room harness may diagnose a rejected field by quoting it.
  // Reports for reviewers carry gate results only, never raw participant input.
  for (const key of ['productSmokeGates', 'roomGates']) {
    productJourney[key] = productJourney[key].map(item => ({
      ...item,
      detail: item.status === 'not-run' ? 'Awaiting a candidate-bound observation.' : 'See the private journey check for details.',
      source: 'private export'
    }));
  }
  const sourcePrefix = resolve(input.repoRoot) + sep;
  const dependencyGates = evaluateDependencyEvidence(input.repoRoot);
  const releasePackageGates = evaluateReleasePackage(input.repoRoot);
  const contractGates = evaluateContractInventory(snapshot.deployments);
  const pilotReleaseCid = normalizeIpfsCid(input.pilotReleaseCid);
  const releaseBindingGates = evaluatePublishedReleaseBinding(snapshot.env, input.pilotReleaseCid, input.productSmokeEvidence, input.roomEvidence);
  releaseBindingGates.push(productSurfaceGate(productJourney, input));
  const binding = readEntryBinding(input.repoRoot);
  const active = input.entryEvidence?.coverage?.activeTracks;
  const pilotGates = evaluatePilotEvidence(input.pilotEvidence, {
    minimumTracks: Math.max(binding.startupTracks || 0, Number.isSafeInteger(active) ? active : 0, 1),
    commit: input.commit,
    productAppVersion: inventory.appVersion,
    runtimeAdapterKind: snapshot.env.VITE_DOTIFY_RUNTIME_ADAPTER,
    productChain: snapshot.env.VITE_DOTIFY_PRODUCT_CHAIN,
    pilotReleaseCid: input.pilotReleaseCid,
    rollbackEvidence: input.rollbackEvidence,
    requirePilotReleaseCid: true,
    generatedAt
  });
  const reviewGates = entryGates(input, { ...input, binding, generatedAt, productAppVersion: inventory.appVersion });
  const required = [
    ...dependencyGates,
    ...releasePackageGates,
    ...contractGates,
    ...releaseBindingGates,
    ...productJourney.staticGates,
    ...productJourney.productSmokeGates,
    ...productJourney.roomGates,
    ...reviewGates,
    ...pilotGates.filter(item => item.id === 'rollback-rehearsal')
  ];
  const decision = eligibility(required, pilotGates, input.pilotEvidence);
  const gates = [...required, ...pilotGates.filter(item => item.id !== 'rollback-rehearsal')];
  if (input.pilotEvidence && !decision.go) gates.push(blocked('decision', 'Pilot decision', 'The evidence does not establish a go decision.'));

  return {
    schemaVersion: PILOT_RELEASE_SCHEMA_VERSION,
    generatedAt,
    commit: input.commit,
    summary: summarizeGates(gates),
    eligibility: decision,
    reviewGates,
    binding,
    inventory,
    pilotReleaseCandidate: {
      runtimeAdapterKind: snapshot.env.VITE_DOTIFY_RUNTIME_ADAPTER === 'product-cdm' ? 'product-cdm' : 'invalid',
      productChain: snapshot.env.VITE_DOTIFY_PRODUCT_CHAIN === 'devnet' ? 'devnet' : 'invalid',
      deployedCid: pilotReleaseCid
    },
    dependencyGates: dependencyGates.map(item => ({ ...item, source: item.source.replace(sourcePrefix, '') })),
    releasePackageGates: releasePackageGates.map(item => ({ ...item, source: item.source.replace(sourcePrefix, '') })),
    contractGates,
    releaseBindingGates,
    productJourney,
    pilotGates
  };
}

export function renderPilotReleaseMarkdown(report) {
  return [
    '# W13 Pilot Release Readiness',
    '',
    `Generated: ${report.generatedAt}`,
    `Candidate commit: \`${report.commit}\``,
    `Summary: **${report.summary.status}** (${report.summary.passCount} pass, ${report.summary.failCount} fail, ${report.summary.blockedCount} blocked, ${report.summary.notRunCount} not run)`,
    '',
    `Decision **${report.eligibility.action}** · Entry ready **${report.eligibility.entryReady ? 'yes' : 'no'}** · Pilot go **${report.eligibility.go ? 'yes' : 'no'}**`,
    'Owner review is required. This check cannot invite participants or change a deployment.',
    '',
    '## Release Inventory',
    '',
    `- Product ID: \`${report.inventory.productId}\``,
    `- Public Product URL: ${report.inventory.publicAppUrl}`,
    `- API: ${report.inventory.apiUrl}`,
    `- Signaling: ${report.inventory.signalUrl}`,
    `- Asset Hub RPC: ${report.inventory.assetHubRpcUrl}`,
    `- Product executable appVersion: \`${report.inventory.appVersion}\``,
    `- Pilot release profile: \`${report.pilotReleaseCandidate.runtimeAdapterKind}\``,
    `- Pilot release chain: \`${report.pilotReleaseCandidate.productChain}\``,
    `- Pilot release CID: \`${report.pilotReleaseCandidate.deployedCid ?? 'not supplied'}\``,
    `- Factory: \`${report.inventory.factory}\``,
    `- ArtistDirectory: \`${report.inventory.directory}\``,
    `- Initializer: \`${report.inventory.initializer}\``,
    '',
    `- Deployments SHA-256 \`${report.binding.deploymentsDigest}\``,
    `- Product profile SHA-256 \`${report.binding.profileDigest}\``,
    `- Startup catalogue SHA-256 \`${report.binding.catalogDigest}\` · ${report.binding.startupTracks} active`,
    '',
    '## Deployment and device review',
    '',
    renderGateTable(report.reviewGates),
    '',
    '## Dependency Evidence',
    '',
    renderGateTable(report.dependencyGates),
    '',
    '## Release Package',
    '',
    renderGateTable([...report.releasePackageGates, ...report.contractGates, ...report.releaseBindingGates]),
    '',
    '## Product DevNet Static Gates',
    '',
    renderGateTable(report.productJourney.staticGates),
    '',
    '## Product CDM Host Smoke',
    '',
    renderGateTable(report.productJourney.productSmokeGates),
    '',
    '## Product Room Smoke',
    '',
    renderGateTable(report.productJourney.roomGates),
    '',
    '## Pilot Aggregate Evidence',
    '',
    renderGateTable(report.pilotGates),
    '',
    '## Surface Matrix',
    '',
    '| Surface | Build SHA | App version | Status | Evidence |',
    '| --- | --- | --- | --- | --- |',
    ...report.productJourney.surfaceMatrix.map(
      row => `| ${escapePipes(row.surface)} | \`${row.buildSha}\` | ${escapePipes(row.appVersion)} | ${row.status} | ${escapePipes(row.evidence)} |`
    ),
    '',
    '## Live Inputs',
    '',
    '- Supply one `--product-smoke-json <file>` and one `--room-json <file>` from the same Product Desktop or Web gateway version. Review each surface separately.',
    '- The Room guest needs to hear the shared stream in an ordinary browser without connecting an account.',
    '- Pilot release deployment: pass `--pilot-release-cid <cid>` using the current published product-cdm/devnet executable CID. Product payment/key and room evidence must identify that same CID.',
    '- Rollback rehearsal: pass `--rollback-json <rollback-evidence.json>` after the old/new DotNS read-backs and catalog/key checks. This does not imply a participant pilot.',
    '- Entry review uses `--entry-json <file>` with repeated `--first-sound-json <file>` exports for this candidate.',
    '- After owner-authorized sessions, pass `--pilot-json <file>` with schema v3. Keep only the approved aggregates. Keep the rollback record separate.'
  ].join('\n');
}

const valueOptions = {
  '--repo-root': 'repoRoot',
  '--product-smoke-json': 'productSmokeJson',
  '--room-json': 'roomJson',
  '--entry-json': 'entryJson',
  '--first-sound-json': 'firstSoundJson',
  '--pilot-json': 'pilotJson',
  '--rollback-json': 'rollbackJson',
  '--pilot-release-cid': 'pilotReleaseCid',
  '--json-out': 'jsonOut',
  '--md-out': 'mdOut'
};
const switches = { '--require-entry': 'requireEntry', '--require-go': 'requireGo', '--help': 'help' };

export function parseArgs(argv) {
  const args = {
    repoRoot: resolve(dirname(fileURLToPath(import.meta.url)), '../..'),
    productSmokeJson: null,
    roomJson: null,
    rollbackJson: null,
    pilotJson: null,
    entryJson: null,
    firstSoundJson: [],
    requireEntry: false,
    requireGo: false,
    pilotReleaseCid: null,
    jsonOut: null,
    mdOut: null,
    help: false
  };

  const seen = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index] === '--smoke-json' ? '--product-smoke-json' : argv[index];
    if (!Object.hasOwn(valueOptions, option) && !Object.hasOwn(switches, option)) throw new PilotInputError('Unknown pilot argument.');
    if (seen.has(option)) throw new PilotInputError(`Supply only one ${option} per pilot review.`);
    if (option !== '--first-sound-json') seen.add(option);

    if (Object.hasOwn(switches, option)) {
      args[switches[option]] = true;
      continue;
    }
    const next = argv[++index];
    if (!next || next.startsWith('--')) throw new PilotInputError(`Supply a value for ${option}.`);
    if (option === '--first-sound-json') args.firstSoundJson.push(resolve(next));
    else args[valueOptions[option]] = option === '--pilot-release-cid' ? next : resolve(next);
  }

  return args;
}

function help() {
  return `Usage: npm run smoke:pilot-release -- [--product-smoke-json <file>] [--room-json <file>] [--pilot-release-cid <cid>] [--rollback-json <file>] [--pilot-json <file>] [--entry-json <file>] [--first-sound-json <file> ...] [--require-entry | --require-go] [--json-out <file>] [--md-out <file>]

Reconciles W13 pilot-release readiness from checked-in evidence, Product DevNet
configuration, optional live Product/room/rollback smoke exports, and optional aggregate
pilot evidence. Rollback JSON is independent of the participant pilot and must
use schemaVersion ${ROLLBACK_EVIDENCE_SCHEMA_VERSION} with candidate/release CID binding,
four finalized DotNS transactions, read-backs, and old/new catalog/key checks.
Pilot JSON must use schemaVersion ${PILOT_RELEASE_SCHEMA_VERSION} and bind
the decision to the candidate git SHA, Product appVersion, deployed CID, capture
time, aggregate metrics, and join-count invariants. When pilot JSON is supplied,
--pilot-release-cid must be the current published product-cdm/devnet executable
CID. Supply one payment/key and one Room export from that release on the same
Product Desktop or Web gateway version. Review each Product surface separately.
Supply --entry-json and one --first-sound-json per physical export.
Only --first-sound-json may repeat. --smoke-json is an alias for --product-smoke-json.
Invalid facts exit 1. Missing evidence remains visible in ordinary review mode.
--require-entry exits 2 until the operational, device and rollback checks pass.
--require-go also requires a complete participant assessment with a go decision.`;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(help());
    return 0;
  }

  if (args.pilotReleaseCid && !normalizeIpfsCid(args.pilotReleaseCid)) {
    throw new PilotInputError('--pilot-release-cid must be a valid IPFS CID.');
  }

  const report = buildPilotReleaseReport({
    repoRoot: args.repoRoot,
    productSmokeEvidence: readOptionalJson(args.productSmokeJson, '--product-smoke-json'),
    roomEvidence: readOptionalJson(args.roomJson, '--room-json'),
    rollbackEvidence: readOptionalJson(args.rollbackJson, '--rollback-json'),
    pilotEvidence: readOptionalJson(args.pilotJson, '--pilot-json'),
    entryEvidence: readOptionalJson(args.entryJson, '--entry-json'),
    firstSoundEvidence: args.firstSoundJson.map(path => readOptionalJson(path, '--first-sound-json')),
    pilotReleaseCid: args.pilotReleaseCid,
    commit: gitCommit(args.repoRoot)
  });
  const markdown = renderPilotReleaseMarkdown(report);

  if (args.jsonOut) writeFileSync(args.jsonOut, `${JSON.stringify(report, null, 2)}\n`);
  if (args.mdOut) writeFileSync(args.mdOut, `${markdown}\n`);

  console.log(markdown);
  return reportExit(report, args);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .then(code => {
      process.exitCode = code;
    })
    .catch(error => {
      const message = error instanceof PilotInputError ? error.message : 'Cannot finish the pilot check. Check the candidate files and evidence JSON.';
      console.error(`${message} Run with --help for usage.`);
      process.exitCode = 1;
    });
}
