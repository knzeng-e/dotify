import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { CID } from 'multiformats/cid';

import { resolve } from 'node:path';
import { readEntryBinding, eligibility, entryGates, reportExit } from './lib/pilot-entry.mjs';
import { buildFirstSoundReadinessReport } from './first-sound-readiness.mjs';
import { readProductDevnetSnapshot } from './product-devnet-journey-harness.mjs';
import { completeRoomEvidence, completeSmokeEvidence } from './product-devnet-journey.fixtures.mjs';
import {
  buildPilotReleaseReport,
  evaluateContractInventory,
  referencesPull,
  evaluatePilotEvidence,
  evaluatePublishedReleaseBinding,
  parseArgs,
  renderPilotReleaseMarkdown,
  PILOT_RELEASE_SCHEMA_VERSION
} from './pilot-release-readiness.mjs';

const CANDIDATE_SHA = '1234567890abcdef1234567890abcdef12345678';
const DEPLOYED_CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3ooqb5x4nqyd7bkhzbr6f5o4e';
const OTHER_DEPLOYED_CID = 'QmYwAPJzv5CZsnAzt8auVZRnGi2C19Rhdm9zYgC5xA7a7H';
const CAPTURED_AT = '2026-09-13T12:00:00.000Z';
const REPORT_CONTEXT = {
  commit: CANDIDATE_SHA,
  productAppVersion: '[0, 1, 18]',
  runtimeAdapterKind: 'product-cdm',
  productChain: 'devnet',
  pilotReleaseCid: DEPLOYED_CID,
  requirePilotReleaseCid: true,
  generatedAt: '2026-09-13T12:05:00.000Z'
};

function validPilotEvidence(overrides = {}) {
  return {
    schemaVersion: PILOT_RELEASE_SCHEMA_VERSION,
    candidate: {
      gitSha: CANDIDATE_SHA,
      productAppVersion: '[0, 1, 18]',
      runtimeAdapterKind: 'product-cdm',
      productChain: 'devnet',
      deployedCid: DEPLOYED_CID,
      capturedAt: CAPTURED_AT
    },
    participants: { unique: 20, artists: 2, hosts: 3, listeners: 20, regions: { africa: 12, europe: 8 } },
    concurrentFailures: { affected: 1 },
    tasks: {
      publish: true,
      startRoom: true,
      joinFromLinkOrQr: true,
      recoverAfterInterruption: true,
      inspectSplit: true,
      supportArtist: true
    },
    outcomeMetrics: {
      timeToFirstSoundSeconds: { median: 1.8, p95: 3.4, sampleSize: 20 },
      recoveryTimeSeconds: { median: 4.2, sampleSize: 7 },
      supportCompletion: { completed: 8, failed: 1, failureCategories: { userCanceled: 1 } },
      understanding: { artistControlYes: 18, artistControlNo: 2, valueFlowYes: 17, valueFlowNo: 3 }
    },
    joinAttempts: { observed: 20, successful: 19, relayed: 6, failureCategories: { timeout: 1 } },
    privacy: {
      consentCaptured: true,
      aggregateOnly: true,
      continuousLocationCollected: false,
      walletLinkedListeningHistoryCollected: false,
      rawInterviewResponsesStored: false
    },
    goNoGo: {
      decision: 'hold',
      prioritizedFixes: ['first-sound', '#85', 'support']
    },
    ...overrides
  };
}

function validRollbackEvidence(overrides = {}) {
  return {
    schemaVersion: 1,
    candidateSha: CANDIDATE_SHA,
    releaseCid: DEPLOYED_CID,
    rollbackSha: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd',
    rollbackCid: OTHER_DEPLOYED_CID,
    profile: 'product-cdm',
    dotns: {
      rootRollbackTx: `0x${'a'.repeat(64)}`,
      appRollbackTx: `0x${'b'.repeat(64)}`,
      rootRestoreTx: `0x${'c'.repeat(64)}`,
      appRestoreTx: `0x${'d'.repeat(64)}`,
      oldReadback: true,
      releaseReadback: true
    },
    checks: {
      oldCatalogTracks: 12,
      releaseCatalogTracks: 12,
      oldKeyAccess: true,
      releaseKeyAccess: true,
      oldPlaybackObserved: true,
      releasePlaybackObserved: true,
      newPayments: 0
    },
    manifestTextUnchanged: true,
    ...overrides
  };
}

test('missing pilot evidence keeps live gates visible without failing local readiness', () => {
  const gates = evaluatePilotEvidence(null);
  assert.equal(
    gates.some(gate => gate.status === 'fail'),
    false
  );
  assert.equal(
    gates.some(gate => gate.id === 'pilot-join-target' && gate.status === 'not-run'),
    true
  );
  assert.equal(
    gates.some(gate => gate.id === 'rollback-rehearsal' && gate.status === 'blocked'),
    true
  );
  assert.equal(
    gates.some(gate => gate.id === 'pilot-candidate-identity' && gate.status === 'not-run'),
    true
  );
  assert.equal(
    gates.some(gate => gate.id === 'pilot-outcome-metrics' && gate.status === 'not-run'),
    true
  );
});

test('aggregate pilot evidence passes only with sample, task, privacy, rollback, and go/no-go facts', () => {
  const gates = evaluatePilotEvidence(validPilotEvidence(), { ...REPORT_CONTEXT, rollbackEvidence: validRollbackEvidence() });

  assert.equal(gates.filter(gate => gate.status === 'fail').length, 0);
  assert.equal(gates.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'pilot-outcome-metrics')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'pilot-tasks')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'pilot-join-target')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'rollback-rehearsal')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'go-no-go-record')?.status, 'pass');
});

test('standalone rollback evidence passes without inventing a participant pilot', () => {
  const gates = evaluatePilotEvidence(null, { ...REPORT_CONTEXT, rollbackEvidence: validRollbackEvidence() });
  assert.equal(gates.find(gate => gate.id === 'rollback-rehearsal')?.status, 'pass');
  assert.equal(gates.find(gate => gate.id === 'pilot-sample')?.status, 'not-run');
  assert.equal(gates.find(gate => gate.id === 'pilot-join-target')?.status, 'not-run');
});

test('standalone rollback evidence fails closed on candidate, transaction, access, and payment drift', () => {
  const cases = [
    validRollbackEvidence({ candidateSha: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd' }),
    validRollbackEvidence({ releaseCid: OTHER_DEPLOYED_CID }),
    validRollbackEvidence({ dotns: { ...validRollbackEvidence().dotns, appRestoreTx: `0x${'a'.repeat(64)}` } }),
    validRollbackEvidence({ checks: { ...validRollbackEvidence().checks, releaseKeyAccess: false } }),
    validRollbackEvidence({ checks: { ...validRollbackEvidence().checks, newPayments: 1 } }),
    validRollbackEvidence({ mnemonic: 'must-not-be-accepted' })
  ];
  for (const rollbackEvidence of cases) {
    const gates = evaluatePilotEvidence(null, { ...REPORT_CONTEXT, rollbackEvidence });
    assert.equal(gates.find(gate => gate.id === 'rollback-rehearsal')?.status, 'fail');
  }
});

test('pilot evidence rejects sensitive field variants and raw identifiers', () => {
  for (const field of ['participantEmails', 'ipAddress', 'rawResponses', 'participantAddress']) {
    const gates = evaluatePilotEvidence(
      validPilotEvidence({ [field]: field === 'participantAddress' ? '0x1234567890123456789012345678901234567890' : ['raw'] }),
      REPORT_CONTEXT
    );

    assert.equal(gates.find(gate => gate.id === 'pilot-secret-hygiene')?.status, 'fail');
  }
});

test('pilot tasks require aggregate outcome metrics before passing', () => {
  const { outcomeMetrics, ...evidence } = validPilotEvidence();
  assert.equal(outcomeMetrics.timeToFirstSoundSeconds.sampleSize, 20);
  const gates = evaluatePilotEvidence(evidence, REPORT_CONTEXT);

  assert.equal(gates.find(gate => gate.id === 'pilot-outcome-metrics')?.status, 'not-run');
  assert.equal(gates.find(gate => gate.id === 'pilot-tasks')?.status, 'not-run');
});

test('pilot decision is rejected when candidate identity does not match the report', () => {
  const gates = evaluatePilotEvidence(
    validPilotEvidence({
      candidate: {
        gitSha: 'abcdefabcdefabcdefabcdefabcdefabcdefabcd',
        productAppVersion: '[0, 1, 17]',
        runtimeAdapterKind: 'viem',
        productChain: 'paseo',
        deployedCid: OTHER_DEPLOYED_CID,
        capturedAt: CAPTURED_AT
      }
    }),
    REPORT_CONTEXT
  );

  assert.equal(gates.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'fail');
  assert.equal(gates.find(gate => gate.id === 'go-no-go-record')?.status, 'fail');
  const detail = gates.find(gate => gate.id === 'pilot-candidate-identity').detail;
  for (const field of ['gitSha', 'productAppVersion', 'deployedCid']) assert.ok(detail.includes(field));
  for (const rejected of ['abcdefabcdefabcdefabcdefabcdefabcdefabcd', '[0, 1, 17]', OTHER_DEPLOYED_CID]) assert.ok(!detail.includes(rejected));
});

test('pilot evidence rejects an old viem profile even when SHA, version and CID match', () => {
  for (const candidate of [
    { ...validPilotEvidence().candidate, runtimeAdapterKind: 'viem' },
    { ...validPilotEvidence().candidate, productChain: 'paseo' },
    { ...validPilotEvidence().candidate, runtimeAdapterKind: undefined }
  ]) {
    const gates = evaluatePilotEvidence(validPilotEvidence({ candidate }), REPORT_CONTEXT);
    assert.equal(gates.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'fail');
    assert.equal(gates.find(gate => gate.id === 'go-no-go-record')?.status, 'fail');
  }
});

test('published CDM CID binds payment and room evidence to the same release', () => {
  const env = { VITE_DOTIFY_RUNTIME_ADAPTER: 'product-cdm', VITE_DOTIFY_PRODUCT_CHAIN: 'devnet' };
  const evidence = { candidate: { deployedCid: DEPLOYED_CID } };
  const matched = evaluatePublishedReleaseBinding(env, DEPLOYED_CID, evidence, evidence);
  assert.equal(matched.find(gate => gate.id === 'pilot-release-cid')?.status, 'pass');
  const wrongRoom = evaluatePublishedReleaseBinding(env, DEPLOYED_CID, evidence, { candidate: { deployedCid: OTHER_DEPLOYED_CID } });
  assert.equal(wrongRoom.find(gate => gate.id === 'pilot-release-cid')?.status, 'fail');
  const missing = evaluatePublishedReleaseBinding(env, null, evidence, evidence);
  assert.equal(missing.find(gate => gate.id === 'pilot-release-cid')?.status, 'blocked');
  const wrongProfile = evaluatePublishedReleaseBinding({ ...env, VITE_DOTIFY_RUNTIME_ADAPTER: 'viem' }, DEPLOYED_CID, evidence, evidence);
  assert.equal(wrongProfile.find(gate => gate.id === 'pilot-release-profile')?.status, 'fail');
});

test('pilot evidence rejects CID-shaped values that are not valid CIDs', () => {
  const gates = evaluatePilotEvidence(validPilotEvidence({ candidate: { ...validPilotEvidence().candidate, deployedCid: 'bafy0000000000000000' } }), {
    ...REPORT_CONTEXT,
    pilotReleaseCid: null,
    requirePilotReleaseCid: true
  });

  assert.equal(gates.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'fail');
});

test('pilot evidence rejects impossible join counts before computing the rate', () => {
  const gates = evaluatePilotEvidence(validPilotEvidence({ joinAttempts: { observed: 20, successful: 21 } }), REPORT_CONTEXT);

  assert.equal(gates.find(gate => gate.id === 'pilot-join-target')?.status, 'fail');
});

test('pilot evidence requires a separately supplied release-profile CID', () => {
  const missingBinding = evaluatePilotEvidence(validPilotEvidence(), {
    ...REPORT_CONTEXT,
    pilotReleaseCid: null
  });
  assert.equal(missingBinding.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'fail');
  assert.match(missingBinding.find(gate => gate.id === 'pilot-candidate-identity')?.detail ?? '', /--pilot-release-cid/);

  const validationBuildCid = OTHER_DEPLOYED_CID;
  const releaseBound = evaluatePilotEvidence(validPilotEvidence(), {
    ...REPORT_CONTEXT,
    pilotReleaseCid: DEPLOYED_CID,
    productSmokeCid: validationBuildCid,
    roomSmokeCid: validationBuildCid
  });
  assert.equal(releaseBound.find(gate => gate.id === 'pilot-candidate-identity')?.status, 'pass');
});

test('pilot release CID has its own CLI argument', () => {
  const args = parseArgs(['--pilot-release-cid', `ipfs://${DEPLOYED_CID}`, '--rollback-json', '/tmp/rollback.json']);
  assert.equal(args.pilotReleaseCid, `ipfs://${DEPLOYED_CID}`);
  assert.equal(args.rollbackJson, '/tmp/rollback.json');
});

test('a second Product payment or Room path cannot replace a failed export, including through the alias', () => {
  assert.equal(parseArgs(['--smoke-json', 'host.json']).productSmokeJson, resolve('host.json'));
  for (const [first, second] of [
    ['--product-smoke-json', '--product-smoke-json'],
    ['--product-smoke-json', '--smoke-json'],
    ['--smoke-json', '--product-smoke-json'],
    ['--smoke-json', '--smoke-json'],
    ['--room-json', '--room-json']
  ]) {
    assert.throws(() => parseArgs([first, 'failed.json', second, 'success.json']), /only one/);
  }
});

test('only first-sound exports may repeat, in the order supplied', () => {
  for (const option of ['--pilot-json', '--entry-json', '--rollback-json', '--pilot-release-cid', '--repo-root', '--json-out', '--md-out']) {
    assert.throws(() => parseArgs([option, 'stop', option, 'go', '--require-go']), /only one/, option);
    assert.throws(() => parseArgs([option, 'go', option, 'stop']), /only one/, option);
  }
  for (const option of ['--require-entry', '--require-go', '--help']) {
    assert.throws(() => parseArgs([option, option]), /only one/, option);
  }
  const args = parseArgs(['--first-sound-json', 'a', '--entry-json', 'b', '--first-sound-json', 'c']);
  assert.deepEqual(args.firstSoundJson, [resolve('a'), resolve('c')]);
  assert.equal(args.entryJson, resolve('b'));
  assert.throws(() => parseArgs(['--entry-json', '--require-go']), /--entry-json/);
  assert.throws(() => parseArgs(['--unknown=private-person.invalid']), { message: 'Unknown pilot argument.' });
});

test('the CLI rejects duplicate decisions before opening any evidence and keeps private inputs out of errors', () => {
  const cli = resolve(import.meta.dirname, 'pilot-release-readiness.mjs');
  const privatePath = resolve(cli, 'private-person.invalid', 'missing.json');
  for (const [argv, message] of [
    [['--entry-json', privatePath, '--pilot-json', 'stop', '--pilot-json', 'go', '--require-go'], /only one --pilot-json/],
    [['--first-sound-json', privatePath], /--first-sound-json/]
  ]) {
    const result = childProcess.spawnSync(process.execPath, [cli, ...argv], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
    assert.ok(!result.stderr.includes('private-person.invalid'));
  }
});

const A = { ...REPORT_CONTEXT, rollbackEvidence: validRollbackEvidence() };
const review = patch => evaluatePilotEvidence(validPilotEvidence(patch), A);
const find = (items, id) => items.find(item => item.id === id);
const status = (items, id) => find(items, id)?.status;

test('exact PR numbers, seven modules, nonzero unique roles and native precision', () => {
  assert.equal(referencesPull('Merge pull request #158', 15), false);
  assert.equal(referencesPull('Fixes (#158)', 158), true);
  const keys = ['cutPallet', 'loupePallet', 'ownershipPallet', 'registryPallet', 'royaltiesPallet', 'accessPallet', 'metadataPallet'];
  const address = i => '0x' + i.toString(16).repeat(40);
  const contracts = {
    factory: address(15),
    directory: address(14),
    initializer: address(13),
    nativeTokenDecimals: 10,
    pallets: Object.fromEntries(keys.map((k, i) => [k, address(i + 1)]))
  };
  assert.ok(evaluateContractInventory(contracts).every(g => g.status === 'pass'));
  for (const delta of [
    { pallets: {} },
    { pallets: { ...contracts.pallets, other: address(12) } },
    { initializer: address(0) },
    { directory: address(1) },
    { nativeTokenDecimals: 18 },
    { factory: null }
  ]) {
    assert.ok(evaluateContractInventory({ ...contracts, ...delta }).some(g => g.status === 'fail'));
  }
});
test('roles may overlap across continents and the ceiling applies to distinct participants', () => {
  const roster = validPilotEvidence().participants;
  assert.equal(status(review({ participants: { ...roster, unique: 42, listeners: 42, regions: { asia: 34, africa: 8 } } }), 'pilot-sample'), 'pass');
  assert.equal(status(review({ participants: { ...roster, regions: { africa: 20 } } }), 'pilot-sample'), 'not-run');
  for (const delta of [
    { unique: 43, listeners: 43, regions: { asia: 34, africa: 9 } },
    { unique: 0 },
    { hosts: 21 },
    { unique: 1.9 },
    { regions: { africa: 4 } },
    { listeners: 0 },
    { hosts: Number.MAX_SAFE_INTEGER + 1 }
  ]) {
    assert.equal(status(review({ participants: { ...roster, ...delta } }), 'pilot-sample'), 'fail');
  }
});
test('join outcomes retain actual uncertainty, small samples, known failure and relay totals', () => {
  const gate = props => find(review({ joinAttempts: { ...validPilotEvidence().joinAttempts, ...props } }), 'pilot-join-target');
  assert.equal(gate({}).status, 'pass');
  assert.match(gate({}).detail, /19\/20.*95.0%.*76.4%–99.1%/);
  assert.equal(gate({ observed: 19, successful: 19, failureCategories: {} }).status, 'not-run');
  for (const delta of [
    { successful: 18, failureCategories: { connection: 2 } },
    { relayed: 21 },
    { failureCategories: { connection: 2 } },
    { successful: 20.5 },
    { observed: 2 ** 53 }
  ]) {
    assert.equal(gate(delta).status, 'fail');
  }
});
test('support and understanding cannot outrun the recorded attempts or consented sample', () => {
  const m = validPilotEvidence().outcomeMetrics;
  for (const delta of [
    { supportCompletion: { completed: 8, failed: 1, failureCategories: {} } },
    { understanding: { ...m.understanding, valueFlowYes: 20 } },
    { supportCompletion: { completed: 0, failed: 1, failureCategories: { timeout: 1 } } }
  ]) {
    assert.equal(status(review({ outcomeMetrics: { ...m, ...delta } }), 'pilot-outcome-metrics'), 'fail');
  }
});
test('private text, arbitrary categories, empty fixes and embedded rollback cannot be smuggled into summary', () => {
  const p = validPilotEvidence();
  const leak = 'hidden-person-name';
  for (const delta of [
    { [leak]: true },
    { tasks: { ...p.tasks, publish: { completed: true } } },
    { joinAttempts: { ...p.joinAttempts, failureCategories: { [leak]: 1 } } },
    { goNoGo: { decision: 'go', prioritizedFixes: [leak, 'access', '#2'] } },
    { goNoGo: { decision: 'go', prioritizedFixes: ['', '', ''] } },
    { goNoGo: { decision: 'go', prioritizedFixes: ['access', 'access', '#2'] } },
    { rollback: { rehearsed: true, catalogKeyCompatibility: 'passed' } }
  ]) {
    const gates = evaluatePilotEvidence(validPilotEvidence(delta), REPORT_CONTEXT);
    assert.equal(status(gates, 'pilot-secret-hygiene'), 'fail');
    assert.equal(status(gates, 'rollback-rehearsal'), 'blocked');
    assert.equal(JSON.stringify(gates).includes(leak), false);
  }
  const rejected = review({ candidate: { ...p.candidate, productChain: leak }, schemaVersion: leak });
  assert.equal(status(rejected, 'pilot-candidate-identity'), 'fail');
  assert.equal(JSON.stringify(rejected).includes(leak), false);
});
test('rollback rejects duplicate case variants, zero placeholders and malformed dates', () => {
  const base = validRollbackEvidence();
  const asV1 = CID.parse(OTHER_DEPLOYED_CID).toV1().toString();
  assert.equal(
    status(evaluatePilotEvidence(null, { ...A, pilotReleaseCid: asV1, rollbackEvidence: { ...base, releaseCid: asV1 } }), 'rollback-rehearsal'),
    'fail'
  );
  for (const delta of [
    { rollbackSha: CANDIDATE_SHA.toUpperCase() },
    { rollbackSha: '0'.repeat(40) },
    { dotns: { ...base.dotns, appRestoreTx: '0x' + 'A'.repeat(64) } },
    { dotns: { ...base.dotns, rootRestoreTx: '0x' + '0'.repeat(64) } }
  ])
    assert.equal(status(evaluatePilotEvidence(null, { ...A, rollbackEvidence: { ...base, ...delta } }), 'rollback-rehearsal'), 'fail');
  for (const capturedAt of ['2026-02-31T12:00:00Z', '2026', '2026-09-25T10:00:00Z'])
    assert.equal(status(review({ candidate: { ...validPilotEvidence().candidate, capturedAt } }), 'pilot-candidate-identity'), 'fail');
});

const pilotEntry = () => {
  const binding = readEntryBinding(resolve(import.meta.dirname, '../..'));
  const { deploymentsDigest, profileDigest, catalogDigest } = binding;
  const names = ['turnAndOrigins', 'artistPublication', 'artistControl', 'recoveryAndKeyDenial', 'nativeSplitAndTip', 'coldSoloAndRoom', 'conservation'];
  return {
    binding,
    entryEvidence: {
      schemaVersion: 1,
      candidateSha: CANDIDATE_SHA,
      releaseCid: DEPLOYED_CID,
      capturedAt: CAPTURED_AT,
      deploymentsDigest,
      profileDigest,
      catalogDigest,
      webBuildDigest: 'a'.repeat(64),
      productBuildDigest: 'b'.repeat(64),
      services: { apiSha: '4'.repeat(40), signalSha: '2'.repeat(40), custodySha: '3'.repeat(40), signalProtocol: 5 },
      coverage: {
        activeTracks: binding.startupTracks,
        scheduledTracks: binding.startupTracks,
        retainedTracks: binding.startupTracks,
        recoveredTracks: 1,
        nativeArtists: 2,
        unresolvedIncidents: 0
      },
      reviews: Object.fromEntries(names.map((k, i) => [k, String(i + 1).repeat(64)]))
    }
  };
};
test('deployment binding checks independent service versions, conservation and missing reviews', () => {
  const { binding, entryEvidence: e } = pilotEntry();
  const evaluate = delta => status(entryGates({ entryEvidence: { ...e, ...delta } }, { ...A, binding }), 'pilot-operations');
  assert.equal(evaluate({}), 'pass');
  for (const delta of [
    { candidateSha: '6'.repeat(40) },
    { releaseCid: OTHER_DEPLOYED_CID },
    { deploymentsDigest: '4'.repeat(64) },
    { catalogDigest: '5'.repeat(64) },
    { productBuildDigest: e.webBuildDigest },
    { reviews: { ...e.reviews, artistPublication: e.reviews.nativeSplitAndTip } },
    { services: { ...e.services, signalProtocol: 6 } },
    ...[{ unresolvedIncidents: 1 }, { scheduledTracks: 0 }, { nativeArtists: 1 }, { retainedTracks: 1 }, { recoveredTracks: 0 }].map(d => ({
      coverage: { ...e.coverage, ...d }
    }))
  ])
    assert.equal(evaluate(delta), 'fail');
});
function samplesFor(e) {
  return buildFirstSoundReadinessReport([]).matrix.map(({ surface }) => {
    const product = surface.startsWith('product-');
    const android = surface.includes('android'),
      ios = surface.includes('ios');
    const samples = [];
    function add(flow, cacheState, scenario = 'ordinary-playback', outcome = 'first-audio', hostTerminalReason = null) {
      samples.push({
        id: surface + '-' + samples.length,
        surface,
        flow,
        cacheState,
        scenario,
        expectedOutcome: outcome,
        outcome,
        measurement: outcome === 'error' ? 'automatic-error' : 'human-confirmed',
        firstSoundMs: outcome === 'error' ? null : scenario === 'slow-key-service' ? 3000 : 450,
        capturedAt: CAPTURED_AT,
        hostTerminalReason,
        streaming: {
          observed: true,
          compatibilityReader: false,
          gatewayRecovered: scenario === 'broken-gateway',
          firstObjectBytes: 1000,
          keyAuthorizationMs: scenario === 'slow-key-service' ? 2000 : 100,
          authenticationFailed: scenario === 'corrupted-streaming'
        }
      });
    }
    for (const flow of ['free', 'authorized-protected', 'warm-next-track'])
      for (const cache of flow === 'warm-next-track' ? ['warm'] : ['cold', 'warm']) for (let i = 0; i < 4; i++) add(flow, cache);
    if (surface === 'standalone-chrome') {
      add('authorized-protected', 'cold', 'denied-protected', 'error', 'access-denied');
      add('authorized-protected', 'cold', 'interrupted-navigation', 'error', 'selection-interrupted');
      add('authorized-protected', 'cold', 'corrupted-streaming', 'error', 'media-error');
      add('authorized-protected', 'cold', 'slow-key-service');
      add('free', 'cold', 'broken-gateway');
    }
    return {
      schemaVersion: 6,
      capturedAt: CAPTURED_AT,
      samples,
      candidate: {
        gitSha: CANDIDATE_SHA,
        productAppVersion: product ? A.productAppVersion : null,
        deployedCid: product ? DEPLOYED_CID : null,
        buildConfigDigest: product ? e.productBuildDigest : e.webBuildDigest
      },
      profile: {
        surface,
        device: android || ios ? 'phone' : 'laptop',
        os: ios ? 'ios' : android ? 'android' : 'macos',
        browser:
          product && surface !== 'product-web-gateway'
            ? 'product-webview'
            : surface.includes('safari')
              ? 'safari'
              : surface.endsWith('firefox')
                ? 'firefox'
                : 'chrome',
        productHostVersion: product ? '1.2.3' : null,
        connection: 'wifi'
      },
      privacy: { walletAddressesCollected: false, mediaReferencesCollected: false, gatewayUrlsCollected: false, perListenerHistoryCollected: false }
    };
  });
}
test('pilot entry rejects relabelled desktop and mobile observations even with new sample IDs', () => {
  const { binding, entryEvidence } = pilotEntry();
  for (const [surface, patch] of [
    ['ios-safari', { device: 'laptop', os: 'macos', browser: 'chrome' }],
    ['ios-safari', { browser: 'chrome' }],
    ['android-chrome', { os: 'ios' }],
    ['android-chrome', { device: 'desktop' }],
    ['standalone-firefox', { browser: 'chrome' }],
    ['standalone-safari', { os: 'linux' }],
    ['standalone-chrome', { device: 'tablet', os: 'android' }],
    ['product-desktop', { browser: 'chrome' }],
    ['product-web-gateway', { browser: 'product-webview' }]
  ]) {
    const data = samplesFor(entryEvidence);
    const item = data.find(row => row.profile.surface === surface);
    Object.assign(item.profile, patch);
    const outcome = entryGates({ entryEvidence, firstSoundEvidence: data }, { ...A, binding })[1];
    assert.equal(outcome.status, 'fail', surface + ' ' + JSON.stringify(patch));
  }
});

test('real first-sound evaluator distinguishes absent devices, changed builds, failed budgets and repeated samples', () => {
  const { binding, entryEvidence } = pilotEntry();
  const evaluate = firstSoundEvidence => entryGates({ entryEvidence, firstSoundEvidence }, { ...A, binding })[1];
  const data = samplesFor(entryEvidence);
  assert.equal(evaluate(data).status, 'pass', evaluate(data).detail);
  assert.equal(evaluate(data.slice(1)).status, 'not-run');
  assert.equal(evaluate([...data, data[1]]).status, 'fail');
  const product = data.find(item => item.profile.surface === 'product-desktop');
  product.candidate.deployedCid = OTHER_DEPLOYED_CID;
  assert.equal(evaluate(data).status, 'fail');
  product.candidate.deployedCid = DEPLOYED_CID;
  data[0].candidate.buildConfigDigest = '5'.repeat(64);
  assert.equal(evaluate(data).status, 'fail');
  data[0].candidate.buildConfigDigest = entryEvidence.webBuildDigest;
  data[0].samples[0].capturedAt = '2099-12-01T10:00:00Z';
  assert.equal(evaluate(data).status, 'fail');
  data[0].samples[0].capturedAt = CAPTURED_AT;
  for (const s of data[0].samples) s.firstSoundMs = s.outcome === 'error' ? null : 4000;
  assert.equal(evaluate(data).status, 'fail');
});
test('entry, pause, hold, no-go and go remain distinct with appropriate exit codes', () => {
  const { binding, entryEvidence } = pilotEntry();
  const required = entryGates({ entryEvidence, firstSoundEvidence: samplesFor(entryEvidence) }, { ...A, binding });
  const empty = evaluatePilotEvidence(null, A);
  const early = eligibility(required, empty, null);
  assert.equal(early.entryReady, true);
  assert.equal(early.go, false);
  const report = { summary: { failCount: 0 }, eligibility: early };
  assert.equal(reportExit(report, parseArgs(['--require-entry'])), 0);
  assert.equal(reportExit(report, parseArgs(['--require-go'])), 2);
  const good = validPilotEvidence();
  const result = (decision, patch = {}, gates = required) => {
    const evidence = { ...good, goNoGo: { ...good.goNoGo, decision }, ...patch };
    return eligibility(gates, evaluatePilotEvidence(evidence, A), evidence);
  };
  assert.equal(result('hold').go, false);
  assert.equal(result('no-go').action, 'no-go');
  assert.equal(result('go').go, true);
  assert.equal(result('go', { concurrentFailures: { affected: 2 } }).action, 'pause');
  assert.equal(result('go', { privacy: { ...good.privacy, consentCaptured: false } }).go, false);
  assert.equal(result('go', { joinAttempts: { ...good.joinAttempts, successful: 18, failureCategories: { timeout: 2 } } }).go, false);
  assert.equal(result('go', {}, [...required, { id: 'rollback', status: 'blocked' }]).go, false);
  assert.equal(reportExit({ ...report, summary: { failCount: 1 } }, {}), 1);
});

function mockCandidateHistory(t) {
  // Keep the full decision deterministic even in a shallow checkout.
  t.mock.method(childProcess, 'execFileSync', (command, args) => {
    assert.equal(command, 'git');
    return args.includes('log') ? '#133 #139 #142 #144 #146 #148 #150 #200 #135 #152 #153 #157' : '';
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}

test('reports keep approved public identifiers and omit rejected profile and deployment values', t => {
  mockCandidateHistory(t);
  const repoRoot = resolve(import.meta.dirname, '../..') + '/';
  const snapshot = readProductDevnetSnapshot(repoRoot);
  const report = buildPilotReleaseReport({ ...A, repoRoot, snapshot });
  assert.ok(!JSON.stringify(report).includes(repoRoot));
  assert.equal(report.inventory.apiUrl, snapshot.env.VITE_DOTIFY_API_URL);
  assert.equal(report.inventory.signalUrl, snapshot.env.VITE_SIGNAL_URL);
  assert.equal(report.inventory.assetHubRpcUrl, snapshot.env.VITE_ETH_RPC_URL);
  assert.equal(report.inventory.factory, snapshot.deployments.factory);
  assert.deepEqual(report.inventory.pallets, snapshot.deployments.pallets);
  assert.equal(report.pilotReleaseCandidate.deployedCid, DEPLOYED_CID);

  const secret = 'private-credential.invalid';
  Object.assign(snapshot.env, {
    VITE_DOTIFY_PRODUCT_ID: secret,
    VITE_PUBLIC_APP_URL: `${snapshot.env.VITE_PUBLIC_APP_URL}?key=${secret}`,
    VITE_DOTIFY_API_URL: snapshot.env.VITE_DOTIFY_API_URL.replace('https://', `https://user:${secret}@`),
    VITE_SIGNAL_URL: `${snapshot.env.VITE_SIGNAL_URL}/${secret}`,
    VITE_ETH_RPC_URL: `${snapshot.env.VITE_ETH_RPC_URL}#${secret}`,
    VITE_DOTIFY_RUNTIME_ADAPTER: secret,
    VITE_DOTIFY_PRODUCT_CHAIN: secret
  });
  snapshot.deployments.initializer = secret;
  snapshot.deployments.pallets[secret] = secret;
  snapshot.productDeployConfigText = snapshot.productDeployConfigText.replace(/appVersion\s*:\s*\[[^\]]+\]/, `appVersion: [0, 1, ${secret}]`);
  const denied = buildPilotReleaseReport({ ...A, repoRoot, snapshot });
  assert.equal(reportExit(denied, { requireGo: true }), 1);
  assert.ok(!JSON.stringify(denied.inventory).includes(secret));
  assert.ok(!JSON.stringify(denied).includes(secret));
  assert.ok(!renderPilotReleaseMarkdown(denied).includes(secret));
});

function candidateWithJourney(t) {
  mockCandidateHistory(t);
  const { entryEvidence } = pilotEntry();
  const repoRoot = resolve(import.meta.dirname, '../..');
  const snapshot = readProductDevnetSnapshot(repoRoot);
  snapshot.productDeployConfigText = snapshot.productDeployConfigText.replace(/appVersion\s*:\s*\[[^\]]+\]/, `appVersion: ${A.productAppVersion}`);
  const productSmokeEvidence = completeSmokeEvidence();
  const roomEvidence = completeRoomEvidence();
  productSmokeEvidence.context.productAppVersion = A.productAppVersion;
  for (const item of [productSmokeEvidence, roomEvidence]) item.candidate.productAppVersion = A.productAppVersion;
  const input = { ...A, repoRoot, snapshot, productSmokeEvidence, roomEvidence, entryEvidence, firstSoundEvidence: samplesFor(entryEvidence) };
  const pilotEvidence = validPilotEvidence();
  pilotEvidence.goNoGo.decision = 'go';
  return { input, pilotEvidence };
}

test('pilot assessment requires observed participants for each task role, even when roles overlap', t => {
  const { input, pilotEvidence } = candidateWithJourney(t);
  for (const role of ['artists', 'hosts', 'listeners']) {
    const participants = { ...pilotEvidence.participants, hosts: 20, listeners: 20, [role]: 0 };
    const report = buildPilotReleaseReport({ ...input, pilotEvidence: { ...pilotEvidence, participants } });
    assert.equal(status(report.pilotGates, 'pilot-sample'), 'fail', role);
    assert.equal(reportExit(report, { requireGo: true }), 1);
  }
});

test('equal rollback counts below the startup or reviewed inventory refuse both decisions', t => {
  const { input, pilotEvidence } = candidateWithJourney(t);
  const rollback = input.rollbackEvidence;
  const startup = input.entryEvidence.coverage.activeTracks;
  for (const [tracks, count] of [
    [startup, 1],
    [startup + 2, startup]
  ]) {
    const coverage = { ...input.entryEvidence.coverage, activeTracks: tracks, scheduledTracks: tracks, retainedTracks: tracks };
    const rollbackEvidence = { ...rollback, checks: { ...rollback.checks, oldCatalogTracks: count, releaseCatalogTracks: count } };
    const candidate = { ...input, entryEvidence: { ...input.entryEvidence, coverage }, rollbackEvidence };
    const entry = buildPilotReleaseReport(candidate);
    assert.equal(status(entry.pilotGates, 'rollback-rehearsal'), 'fail');
    assert.equal(reportExit(entry, { requireEntry: true }), 1);
    assert.equal(reportExit(buildPilotReleaseReport({ ...candidate, pilotEvidence }), { requireGo: true }), 1);
  }
});

test('entry and go require a matched Product journey even with the same complete participant aggregate', t => {
  const { input, pilotEvidence } = candidateWithJourney(t);
  const { productSmokeEvidence, roomEvidence } = input;
  const webPayment = { ...productSmokeEvidence, hostSurface: 'product-web-gateway' };
  const webRoom = { ...roomEvidence, hostSurface: 'product-web-gateway', hostOrigin: productSmokeEvidence.context.publicAppUrl };
  for (const pair of [
    { productSmokeEvidence, roomEvidence },
    { productSmokeEvidence: webPayment, roomEvidence: webRoom }
  ]) {
    const entry = buildPilotReleaseReport({ ...input, ...pair });
    assert.equal(entry.eligibility.entryReady, true, entry.eligibility.entryBlockers.join(', '));
    assert.equal(reportExit(entry, { requireEntry: true }), 0);
    const report = buildPilotReleaseReport({ ...input, ...pair, pilotEvidence });
    assert.equal(report.eligibility.go, true, report.eligibility.assessmentBlockers.join(', '));
    assert.equal(reportExit(report, { requireGo: true }), 0);
    const accepted = report.productJourney.surfaceMatrix.filter(row => row.status === 'pass');
    assert.deepEqual(
      accepted.map(row => row.hostSurface),
      [pair.productSmokeEvidence.hostSurface]
    );
    assert.ok(!JSON.stringify(report).includes(productSmokeEvidence.context.listenerAddress));
    assert.ok(!renderPilotReleaseMarkdown(report).includes(roomEvidence.canonicalRoomUrl));
  }
  for (const patch of [
    { productSmokeEvidence: webPayment },
    { roomEvidence: webRoom },
    { productSmokeEvidence: { ...productSmokeEvidence, hostVersion: '1.2.4' }, roomEvidence: { ...roomEvidence, hostVersion: '1.2.4' } },
    { productSmokeEvidence: { ...productSmokeEvidence, hostSurface: undefined } },
    { productSmokeEvidence: { ...productSmokeEvidence, hostSurface: 'product-ios' } },
    { productSmokeEvidence: { ...productSmokeEvidence, synthetic: true } },
    { roomEvidence: { ...roomEvidence, fixture: true } },
    { productSmokeEvidence: { ...productSmokeEvidence, hostVersion: null } },
    { roomEvidence: { ...roomEvidence, hostVersion: '1.2.4' } },
    { roomEvidence: { ...roomEvidence, guestAccountConnected: true } },
    { roomEvidence: { ...roomEvidence, hostPeerConnected: false } },
    { roomEvidence: { ...roomEvidence, candidate: { ...roomEvidence.candidate, deployedCid: OTHER_DEPLOYED_CID } } },
    { productSmokeEvidence: null },
    { roomEvidence: null }
  ]) {
    for (const aggregate of [null, pilotEvidence]) {
      const report = buildPilotReleaseReport({ ...input, ...patch, pilotEvidence: aggregate });
      assert.ok(report.eligibility.entryBlockers.includes('pilot-product-surface'));
      assert.equal(report.eligibility.entryReady, false);
      assert.equal(report.eligibility.go, false);
      assert.notEqual(reportExit(report, { requireEntry: true }), 0);
      assert.notEqual(reportExit(report, { requireGo: true }), 0);
    }
  }
});
