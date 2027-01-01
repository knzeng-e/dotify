import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Fastify from 'fastify';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { codecs, fixture } from './bulletinTransport.fixture.js';
import { artistInventory, artistForecast, termEnd, type RenewalRead } from './artistConservation.js';
import { renewalPolicySchema, initialJournal, enroll, decideRenewals, type Journal } from './artistRenewalPolicy.js';
import { executeRenewal, renewalArgs, sendRenewal } from './artistRenewalExecution.js';
import { reviewWindow, studioProjection } from './artistRenewalStatus.js';
import { collectArtistTracks } from './artistRenewalInventory.js';
import { save, type BulletinMediaInventory } from './bulletinMediaState.js';
import type { ReleaseAdmissionLedger } from './bulletinReleaseAdmission.js';
import type { ConservationPlan } from './bulletinConservation.js';
import type { CatalogSnapshot } from './catalog/types.js';
import type { CatalogReadModel } from './catalog/readModel.js';
import { artistAvailability } from '../routes/artistAvailability.js';
import { catalogBinding, recordingCoverage } from './recordingCoverage.js';
import { monitorSchema, artistScope, capacity, draftStorage, inspectArtist } from './artistAllowance.js';
import { deriveProductAccountH160 } from './signatures.js';
import { blankWatch, collectWatch, compareObservations, watchHealth, watchSchema } from './artistWatch.js';

const cid = (n: number) => CID.createV1(0x70, create(0xb220, new Uint8Array(32).fill(n))).toString();
const runtime = '0x' + '11'.repeat(20),
  owner = '0x' + '22'.repeat(20),
  hash = '0x' + '33'.repeat(32);
const key = runtime + ':' + hash,
  second = runtime + ':0x' + '44'.repeat(32);
const payer = AccountId(42).dec(new Uint8Array(32).fill(8));
const start = Date.UTC(2026, 11, 30);
const policy = renewalPolicySchema.parse({
  schema: 'dotify.artist-renewals.v1',
  funding: 'explicit-service-sponsorship',
  genesis: fixture.identity.genesis,
  payer,
  directory: '/test',
  seedFile: '/p/key',
  publisherFile: '/s/p',
  catalogFile: '/c/s',
  chainId: 42,
  directoryAddress: runtime,
  maxBatch: 8,
  maxBatchBytes: 100,
  maxBlocks: 10,
  maxBytes: 100,
  artists: [{ runtime, owner, months: 6, maxTracks: 2, maxBlocks: 10, maxBytes: 100 }]
});
function plan(both = false): ConservationPlan {
  return {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: fixture.identity,
    retainedReserve: { bytes: '100', transactions: 10 },
    warningBlocks: 20000,
    criticalBlocks: 5000,
    sources: (both ? [key, second] : [key]).flatMap((t, i) =>
      (['audio', 'cover', 'metadata'] as const).map((kind, j) => {
        const root = cid((j === 1 ? 0 : i * 3) + j);
        return { id: kind + ':' + t, kind, root, blocks: [{ cid: root, bytes: 10 }] };
      })
    )
  };
}
function scan(p = plan()): RenewalRead {
  return {
    genesis: policy.genesis,
    renewalAccount: payer,
    inventoryAccount: p.identity.account,
    remainingChainRenewBytes: '10000',
    head: 2000,
    blockHash: 'a',
    retention: 201600,
    authorization: { expiresAt: 99000, remainingTransactions: 60, remainingRenewBytes: '500' },
    checks: { operationsFit: true, chainBytesFit: true, accountBytesFit: true, grantConfirmedActive: true },
    requiredRenewalReserve: p.retainedReserve,
    blocks: [...new Set(p.sources.map(s => s.root))].map(cid => ({
      cid,
      state: 'retained',
      bytes: 10,
      expiresAt: 30000,
      registration: null,
      renewal: 'eligible'
    }))
  } as unknown as RenewalRead;
}
const enrolled = (p = plan()) => enroll(policy, initialJournal(policy), p, start);
const owned = { own: true, recurring: true, paid: false };
function artistPolicy() {
  return monitorSchema.parse({
    schema: 'dotify.artist-monitor.v1',
    genesis: policy.genesis,
    directory: policy.directory,
    publisherFile: policy.publisherFile,
    catalogFile: policy.catalogFile,
    chainId: policy.chainId,
    directoryAddress: policy.directoryAddress,
    artists: [{ ...policy.artists[0], owner: deriveProductAccountH160(AccountId(42).enc(payer)), account: payer }]
  });
}
function watchScan(n = 2000) {
  const read = scan();
  read.head = n;
  read.blockHash = '0x' + n.toString(16).padStart(64, '0');
  for (const block of read.blocks) {
    block.registration = { ...owned, paid: true };
    block.renewal = 'registered';
  }
  return read;
}
test('lost registration stays visible through another pass and a later recovery does not claim an offline renewal', () => {
  const config = artistPolicy(),
    scope = artistScope(config, runtime);
  const { held } = enrolled();
  let state = blankWatch(config);
  function observe(read: RenewalRead) {
    const now = start + read.head * 1000;
    const pass = compareObservations(scope, state, read, held, now);
    state = collectWatch(config, state, [pass], now);
    return pass;
  }
  const first = observe(watchScan());
  assert.equal(first.metrics.scheduled, 3);
  const next = watchScan(2100);
  next.blocks[0].registration = null;
  next.blocks[0].renewal = 'eligible';
  next.blocks[1].expiresAt = 40000;
  next.blocks[1].registration!.paid = false;
  next.authorization!.remainingRenewBytes = '490';
  const second = observe(next);
  assert.equal(second.metrics.lost, 1);
  assert.equal(second.metrics.moved, 1);
  assert.equal(second.delta, '10');
  assert.ok(second.blockers.has('registration-lost'));
  const repeated = observe(next);
  assert.equal(repeated.metrics.lost, 1);
  assert.equal(repeated.metrics.moved, 0);
  const bad = watchScan(2200);
  bad.blocks[0].expiresAt = 35000;
  const reset = observe(bad);
  assert.equal(reset.metrics.lost, 0);
  assert.equal(reset.metrics.moved, 0);
  assert.ok(reset.blockers.has('expiry-regression'));
});
test('rejects stale, conflicting or incomplete finalized observations and allows the last reference to expire', () => {
  const config = artistPolicy(),
    scope = artistScope(config, runtime),
    read = watchScan();
  const { held } = enrolled();
  const blank = blankWatch(config);
  const watched = collectWatch(config, blank, [compareObservations(scope, blank, read, held, start)], start);
  const check = (r: RenewalRead, now = start) => compareObservations(scope, watched, r, held, now);
  assert.throws(() => check(watchScan(1999)));
  assert.throws(() => check(read, start + 600000));
  assert.throws(() => check({ ...read, blockHash: '0x' + 'f'.repeat(64) }));
  assert.throws(() => check({ ...read, blocks: [] }));
  assert.throws(() => check(scan()));
  assert.throws(() => compareObservations(scope, watched, watchScan(2100), new Map(), start + 1));
  const after = compareObservations(scope, watched, watchScan(90000), new Map(), termEnd(start, 6));
  assert.equal(after.metrics.lost, 0);
  const health = (extra: object = {}, time = start) => watchHealth(config, { ...watched, ...extra }, time);
  assert.equal(health().code, 0);
  assert.equal(health({}, start + 600000).code, 1);
  assert.equal(health({ attempt: start }, start + 240000).code, 1);
  assert.throws(() => health({ accounts: {} }));
  assert.equal(health({ counts: { ...watched.counts, reminders: 1 } }).code, 2);
  assert.equal(health({ counts: { ...watched.counts, blocking: 1 } }).code, 3);
  assert.throws(() => watchSchema.parse({ ...watched, counts: { ...watched.counts, scheduled: 2 } }));
  assert.equal(watchHealth({ ...config, chainId: 888 }, watched, start).code, 1);
  for (const secret of [runtime, owner, payer, read.blockHash, read.blocks[0].cid, firstHash()]) assert.ok(!JSON.stringify(health()).includes(secret));
  function firstHash() {
    return Object.keys(watched.accounts)[0];
  }
});
test('two artists cannot independently claim the same unregistered digest', () => {
  const config = artistPolicy(),
    account = AccountId(42).dec(new Uint8Array(32).fill(9)),
    runtime2 = '0x' + '23'.repeat(20);
  config.artists.push({ ...config.artists[0], runtime: runtime2, account, owner: deriveProductAccountH160(AccountId(42).enc(account)) });
  const blank = blankWatch(config);
  const passes = config.artists.map(a => {
    const read = watchScan();
    read.renewalAccount = a.account;
    for (const block of read.blocks) {
      block.registration = null;
      block.renewal = 'eligible';
      block.expiresAt = 19000;
    }
    return compareObservations(artistScope(config, a.runtime), blank, read, enrolled().held, start);
  });
  const result = collectWatch(config, blank, passes, start);
  assert.equal(result.counts.collisions, 3);
  assert.equal(result.counts.atRisk, 6);
  assert.equal(watchHealth(config, result, start).code, 3);
  for (const pass of passes) assert.ok(pass.blockers.has('shared-payer-conflict'));
});
test('artist monitor binds each native account to an owner and excludes secrets, duplicate owners and padded EVM identities', () => {
  const a = artistPolicy();
  const entry = a.artists[0];
  assert.throws(() => monitorSchema.parse({ ...a, seedFile: '/key' }));
  assert.throws(() => monitorSchema.parse({ ...a, artists: [entry, entry] }));
  assert.throws(() => monitorSchema.parse({ ...a, artists: [{ ...entry, owner }] }));
  const padded = AccountId(42).dec(Uint8Array.from([...new Uint8Array(20).fill(0x22), ...new Uint8Array(12).fill(0xee)]));
  assert.throws(() => monitorSchema.parse({ ...a, artists: [{ ...entry, owner, account: padded }] }));
  assert.throws(() => artistScope(a, owner));
});
test('per-artist credit covers stores and recurring registrations independently plus one protected window', () => {
  const scope = artistScope(artistPolicy(), runtime);
  const r = scan();
  r.authorization!.remainingStoreBytes = '20';
  r.authorization!.remainingRenewBytes = '120';
  r.authorization!.remainingTransactions = 14;
  assert.deepEqual(capacity(r, scope, [10, 10], [10, 10]), { operations: 14, storeBytes: '20', renewBytes: '120', reasons: [] });
  r.authorization!.remainingStoreBytes = '19';
  assert.deepEqual(capacity(r, scope, [10, 10], [10, 10]).reasons, ['store-bytes']);
  r.authorization!.remainingRenewBytes = '119';
  r.authorization!.remainingTransactions = 11;
  r.remainingChainRenewBytes = '119';
  assert.deepEqual(capacity(r, scope, [10, 10]).reasons, ['operations', 'renew-bytes', 'chain-renew-bytes']);
  assert.throws(() => capacity({ ...r, renewalAccount: fixture.identity.account }, scope, []));
});
test('review reminders follow the agreed UTC term, including exact boundaries', () => {
  const day = 86400000;
  assert.equal(reviewWindow(start + 30 * day + 1, start), null);
  assert.equal(reviewWindow(start + 30 * day, start), 30);
  assert.equal(reviewWindow(start + 7 * day + 1, start), 30);
  assert.equal(reviewWindow(start + 7 * day, start), 7);
  assert.equal(reviewWindow(start, start), null);
  assert.equal(reviewWindow(null, start), null);
});
test('first and subsequent drafts account for new stores, first renewals and the protected window', () => {
  const scope = artistScope(artistPolicy(), runtime);
  const part = { maxBytes: 10, maxTransactions: 1, minimumLifetimeBlocks: 100 };
  const profile = {
    budget: part,
    releasePolicy: {
      schema: 'dotify.bulletin.release-policy.v1' as const,
      artists: [],
      registeredArtists: { chainId: 42, keyVersion: 'dotify-content-key-v6' },
      maxReleases: 2,
      cover: part,
      metadata: part,
      total: { maxBytes: 100, maxTransactions: 10 }
    }
  };
  const read = scan();
  read.authorization!.remainingStoreBytes = '30';
  read.authorization!.remainingRenewBytes = '130';
  read.authorization!.remainingTransactions = 16;
  const check = () => draftStorage(scope, profile, read, start);
  assert.deepEqual(check(), { runtime, owner: scope.artists[0].owner, months: 6, bytes: 30, storeBlocks: 3, operations: 16, renewals: 12, status: 'fits' });
  assert.equal(draftStorage(scope, profile, read, start, { terms: enrolled(), read, blockers: [] }).status, 'shortfall');
  read.authorization!.remainingTransactions = 15;
  assert.equal(check().status, 'shortfall');
  read.authorization = null;
  assert.equal(check().status, 'review');
  read.grantAbsent = true;
  assert.equal(check().status, 'allowance');
  read.remainingChainRenewBytes = '129';
  assert.equal(check().status, 'shortfall');
  assert.throws(() => draftStorage(scope, profile, { ...read, renewalAccount: fixture.identity.account }, start));
});
test('artist registration distinguishes approval, a shared block, foreign sponsorship, missing data and a term requiring cancellation', () => {
  const scope = artistScope(artistPolicy(), runtime);
  const p = plan(true),
    r = scan(p);
  r.inventoryAccount = p.identity.account;
  const first = enroll(scope, initialJournal(scope), plan(), start);
  const secondTerm = enroll(scope, first.state, p, start + 86400000 * 2);
  const initial = inspectArtist(scope, secondTerm, p, r);
  const missingGrant = inspectArtist(scope, secondTerm, p, { ...r, grantAbsent: true, authorization: null });
  assert.equal(missingGrant.status[0].status, 'allowance');
  assert.equal(inspectArtist(scope, secondTerm, p, { ...r, grantAbsent: false, authorization: null }).status[0].status, 'review');
  assert.deepEqual(
    initial.status.map(x => x.status),
    ['approval', 'approval']
  );
  assert.equal(initial.summary.additionalRegistrations, 5);
  for (const b of r.blocks) {
    b.registration = { ...owned, paid: true };
    b.renewal = 'registered';
  }
  const active = inspectArtist(scope, secondTerm, p, r);
  assert.equal(active.summary.reserved.renewBytes, '100');
  assert.deepEqual(
    active.status.map(x => x.status),
    ['scheduled', 'scheduled']
  );
  const later = enroll(scope, secondTerm.state, p, termEnd(start, 6));
  const stop = inspectArtist(scope, later, p, r);
  assert.equal(stop.summary.stopReview, 2);
  assert.equal(stop.summary.awaitingFirstCycle, 2);
  assert.deepEqual(
    stop.status.map(x => x.status),
    ['ended', 'scheduled']
  );
  r.blocks[1].registration = { ...owned, own: false };
  assert.deepEqual(
    inspectArtist(scope, secondTerm, p, r).status.map(x => x.status),
    ['review', 'review']
  );
  r.blocks[1].state = 'missing';
  assert.deepEqual(
    inspectArtist(scope, secondTerm, p, r).status.map(x => x.status),
    ['recover', 'recover']
  );
  r.blocks.pop();
  assert.throws(() => inspectArtist(scope, secondTerm, p, r));
});
// The operator sees every recording even when only a subset can be conserved.
// A private budget cannot identify the owner's consent or replace the journal.
function readBudget(p = plan(true)) {
  const read = scan(p);
  read.severity = 'ok';
  read.writes = 0;
  read.grantAbsent = false;
  return { read, budget: () => artistForecast(p, read, start) };
}

// From 30 December 2026, six calendar months span exactly 13 of these windows.
// Both recordings share the prepaid cover. The first audio registration is
// recurring but unpaid and the remaining three blocks require setup.
function existingTerms() {
  const { read, budget } = readBudget();
  for (const block of read.blocks) block.expiresAt = read.head + read.retention;
  Object.assign(read.blocks[0], { registration: owned, renewal: 'registered' });
  Object.assign(read.blocks[1], { registration: { ...owned, paid: true }, renewal: 'registered' });
  read.remainingChainRenewBytes = '130';
  const through = read.head + 13 * read.retention;
  read.authorization = { expiresAt: through + 1, remainingTransactions: 69, remainingRenewBytes: '690' };
  return { read, budget, through, terms: () => budget().retainedRecordings.ifAllEligible!.terms };
}

test('retained periods count a shared paid cover once, an unpaid renewal at the next boundary and no chain debit for later cycles', () => {
  const { budget, read, terms, through } = existingTerms();
  const snapshot = JSON.stringify(read);
  const opening = budget().retainedRecordings.ifAllEligible!;
  assert.deepEqual(opening.required, { transactions: 13, bytes: '130' });
  assert.equal(opening.shortfall.chainRenewBytes, '0');
  assert.equal(terms().length, 2);
  const [six, year] = terms();
  assert.deepEqual(six, {
    months: 6,
    until: '2027-06-30T00:00:00.000Z',
    throughBlock: through,
    later: { operations: 56, bytes: '560' },
    required: { transactions: 69, bytes: '690' },
    grantLastsThroughTerm: true,
    payerShortfall: { dotifyOperations: 0, payerRenewBytes: '0' }
  });
  assert.deepEqual(year, {
    months: 12,
    until: '2027-12-30T00:00:00.000Z',
    throughBlock: read.head + 365 * 14400,
    later: { operations: 126, bytes: '1260' },
    required: { transactions: 139, bytes: '1390' },
    grantLastsThroughTerm: false,
    payerShortfall: { dotifyOperations: 70, payerRenewBytes: '700' }
  });
  assert.deepEqual(
    budget().uniqueCatalog.scenarios.map(s => s.cycles),
    [12, 26]
  );
  assert.equal(budget().severity, 'ok');
  assert.equal(JSON.stringify(read), snapshot);
});
test('retained periods separate one earlier expiry, one operation, one byte and a grant ending exactly on the last block', () => {
  const { read, terms, through } = existingTerms();
  read.authorization!.expiresAt = through;
  assert.equal(terms()[0].grantLastsThroughTerm, false);
  assert.deepEqual(terms()[0].payerShortfall, { dotifyOperations: 0, payerRenewBytes: '0' });
  read.blocks[1].expiresAt = read.blocks[1].expiresAt! - 1;
  assert.deepEqual(terms()[0].later, { operations: 57, bytes: '570' });
  assert.deepEqual(terms()[0].payerShortfall, { dotifyOperations: 1, payerRenewBytes: '10' });
  read.authorization!.remainingRenewBytes = '699';
  assert.deepEqual(terms()[0].payerShortfall, { dotifyOperations: 1, payerRenewBytes: '1' });
  read.authorization!.remainingTransactions++;
  assert.deepEqual(terms()[0].payerShortfall, { dotifyOperations: 0, payerRenewBytes: '1' });
});
test('retained periods exclude incomplete titles and keep the shared cover, policy floor and unresolved alert', () => {
  const { read, budget, terms } = existingTerms();
  Object.assign(read.blocks.at(-1)!, { state: 'missing', expiresAt: null, renewal: 'not-retained' });
  Object.assign(read.blocks[3], { registration: owned, renewal: 'registered' });
  read.blocks[2].renewal = 'refused';
  assert.equal(budget().severity, 'critical');
  assert.equal(budget().retainedRecordings.excluded.length, 1);
  // One new registration + 11 later, 11 prepaid cover and 12 unpaid audio.
  assert.deepEqual(terms()[0].required, { transactions: 45, bytes: '450' });
  for (const absent of [true, false]) {
    read.authorization = null;
    read.grantAbsent = absent;
    const term = terms()[0];
    assert.equal(term.grantLastsThroughTerm, absent ? false : null);
    assert.deepEqual(term.payerShortfall, { dotifyOperations: null, payerRenewBytes: null });
  }
  read.authorization = { expiresAt: read.head, remainingTransactions: 100, remainingRenewBytes: '999999' };
  read.grantAbsent = false;
  assert.equal(terms()[0].grantLastsThroughTerm, false);
  assert.deepEqual(terms()[0].payerShortfall, { dotifyOperations: null, payerRenewBytes: null });
  assert.equal(budget().severity, 'critical');
});

test('retained periods use exact byte sums and reject rounded operations or invalid block boundaries', () => {
  const { read, terms } = existingTerms();
  const floor = 2n ** 53n + 11n;
  read.requiredRenewalReserve = { bytes: String(floor), transactions: 10 };
  read.authorization!.remainingRenewBytes = String(floor + 589n);
  assert.equal(terms()[0].required.bytes, String(floor + 590n));
  assert.equal(terms()[0].payerShortfall.payerRenewBytes, '1');
  read.requiredRenewalReserve.transactions = Number.MAX_SAFE_INTEGER - 3;
  assert.throws(terms, /Operation count/);
  const other = existingTerms();
  other.read.blocks[1].expiresAt = other.read.head + 0.5;
  assert.throws(other.terms, /No current expiry/);
});

test('the full catalog stays critical while two complete recordings share one cover and the third needs recovery', () => {
  const p = plan(true);
  const third = '0x' + '66'.repeat(20) + ':' + hash;
  p.sources.push(
    ...p.sources.slice(0, 3).map((source, i) => {
      const root = cid(i === 1 ? 1 : i + 6);
      return { ...source, id: source.kind + ':' + third, root, blocks: [{ cid: root, bytes: 10 }] };
    })
  );
  // The root and metadata are retained. The missing dependency is a child.
  p.sources[6].blocks.push({ cid: cid(9), bytes: 10 });
  const { read, budget } = readBudget(p);
  read.severity = 'critical';
  const absent = { ...read.blocks[0], cid: cid(9) };
  read.blocks.push(absent);
  Object.assign(absent, { state: 'missing', expiresAt: null, renewal: 'not-retained' });
  read.blocks.find(b => b.cid === cid(8))!.expiresAt = 2400;
  read.blocks.find(b => b.cid === cid(3))!.expiresAt = 24800;
  const before = JSON.stringify(read);
  const report = budget();
  assert.equal(report.severity, 'critical');
  assert.equal(report.uniqueCatalog.perWindow.operations, 8);
  assert.equal(report.releases.length, 3);
  assert.equal(report.artists.length, 2);
  assert.equal(report.releases[2].status, 'restore');
  const group = report.retainedRecordings;
  assert.deepEqual(group.included, [key, second]);
  assert.deepEqual(group.excluded, [third]);
  assert.equal(group.earliestExpiry, 24800);
  assert.deepEqual(group.perWindow, { operations: 5, bytes: '50' });
  assert.deepEqual(group.eligible, { operations: 5, bytes: '50' });
  assert.deepEqual(group.ifAllEligible?.required, { transactions: 15, bytes: '150' });
  assert.deepEqual(report.minimumReserve, p.retainedReserve);
  assert.equal(JSON.stringify(read), before);
});
test('refused additions only affect a conditional estimate, without assuming a grant or claiming a zero payer deficit', () => {
  for (const grant of ['absent', 'unknown', 'expired']) {
    const { read, budget } = readBudget();
    if (grant === 'expired') read.authorization!.expiresAt = read.head;
    else read.authorization = null;
    read.grantAbsent = grant === 'absent';
    read.blocks[0].renewal = 'refused';
    read.remainingChainRenewBytes = '149';
    const report = budget();
    const group = report.retainedRecordings;
    assert.equal(report.severity, 'critical');
    assert.deepEqual(group.eligible, { operations: 4, bytes: '40' });
    assert.deepEqual(group.refused, { operations: 1, bytes: '10' });
    assert.deepEqual(group.ifAllEligible?.required, { transactions: 15, bytes: '150' });
    assert.deepEqual(group.ifAllEligible?.shortfall, { dotifyOperations: null, payerRenewBytes: null, chainRenewBytes: '1' });
  }
});
test('a refusal stays critical even when every capacity counter is sufficient', () => {
  const { read, budget } = readBudget();
  read.blocks[0].renewal = 'refused';
  const report = budget();
  assert.equal(report.severity, 'critical');
  assert.equal(report.retainedRecordings.eligible.operations, 4);
  assert.deepEqual(report.retainedRecordings.ifAllEligible?.shortfall, { dotifyOperations: 0, payerRenewBytes: '0', chainRenewBytes: '0' });
});
test('own recurring use counts towards the protected window but never needs a second first-cycle debit', () => {
  const { read, budget } = readBudget();
  for (const [i, paid] of [true, false].entries()) {
    read.blocks[i].renewal = 'registered';
    read.blocks[i].registration = { ...owned, paid };
  }
  read.severity = 'critical';
  const report = budget();
  assert.equal(report.severity, 'critical', 'keep the original one-window check visible');
  const group = report.retainedRecordings;
  assert.equal(group.ownRecurring, 2);
  assert.equal(group.prepaid, 1);
  assert.deepEqual(group.ifAllEligible?.required, { transactions: 13, bytes: '130' });
  assert.deepEqual(group.eligible, { operations: 3, bytes: '30' });
  for (const b of read.blocks) {
    b.renewal = 'registered';
    b.registration = { ...owned };
  }
  assert.deepEqual(budget().retainedRecordings.ifAllEligible?.required, { transactions: 10, bytes: '100' });
});
test('a foreign or one-off registration and a failed lookup do not become a zero-cost commitment', () => {
  for (const reg of [{ ...owned, own: false }, { ...owned, recurring: false }, null]) {
    const { read, budget } = readBudget();
    read.blocks[1].registration = reg;
    read.blocks[1].renewal = reg ? 'registered' : 'unknown';
    const report = budget();
    const group = report.retainedRecordings;
    assert.equal(report.severity, 'critical');
    assert.equal(group.included.length, 2);
    assert.equal(group.conflicts, reg ? 1 : 0);
    assert.equal(group.unknown, reg ? 0 : 1);
    assert.equal(group.ifAllEligible, null);
  }
});
test('an expired or uncertain shared cover excludes both recordings, without a zero-budget success', () => {
  for (const state of ['expired', 'unknown', 'invalid', 'missing']) {
    const { read, budget } = readBudget();
    Object.assign(read.blocks.find(b => b.cid === cid(1))!, { state, renewal: 'not-retained', expiresAt: state === 'expired' ? read.head : null });
    const report = budget();
    const group = report.retainedRecordings;
    assert.equal(report.severity, 'critical');
    assert.deepEqual(group.included, []);
    assert.deepEqual(group.excluded, [key, second]);
    assert.equal(group.ifAllEligible, null);
    assert.equal(group.earliestExpiry, null);
  }
});
test('prepayment protects the full reserve and tests exact payer and network limits independently', () => {
  const { read, budget } = readBudget();
  const g = read.authorization!;
  g.remainingTransactions = 15;
  g.remainingRenewBytes = '150';
  read.remainingChainRenewBytes = '150';
  assert.equal(budget().severity, 'ok');
  read.severity = 'warning';
  assert.equal(budget().severity, 'warning');
  read.severity = 'ok';
  for (const deficit of ['operations', 'payer', 'chain']) {
    g.remainingTransactions = deficit === 'operations' ? 14 : 15;
    g.remainingRenewBytes = deficit === 'payer' ? '149' : '150';
    read.remainingChainRenewBytes = deficit === 'chain' ? '149' : '150';
    const report = budget();
    assert.equal(report.severity, 'critical');
    assert.deepEqual(report.retainedRecordings.ifAllEligible?.shortfall, {
      dotifyOperations: deficit === 'operations' ? 1 : 0,
      payerRenewBytes: deficit === 'payer' ? '1' : '0',
      chainRenewBytes: deficit === 'chain' ? '1' : '0'
    });
  }
});
test('the projection rejects omitted, extra, repeated, resized or cross-inventory observations and lowered reserves', () => {
  for (const change of ['omit', 'extra', 'duplicate', 'size', 'genesis', 'account', 'reserve', 'capacity', 'inconsistent']) {
    const { read, budget } = readBudget();
    if (change === 'omit') read.blocks.pop();
    if (change === 'extra') read.blocks.push({ ...read.blocks[0], cid: cid(99) });
    if (change === 'duplicate') read.blocks.push(read.blocks[0]);
    if (change === 'size') read.blocks[0].bytes++;
    if (change === 'genesis') read.genesis = '0x' + 'ff'.repeat(32);
    if (change === 'account') read.inventoryAccount = 'other';
    if (change === 'reserve') read.requiredRenewalReserve = { bytes: '99', transactions: 10 };
    if (change === 'capacity') read.requiredRenewalReserve = { bytes: '100', transactions: 9 };
    if (change === 'inconsistent') read.blocks[0].registration = { ...owned };
    assert.throws(budget, change);
  }
});

test('calendar clamp and six vs twelve month quotas include one optional spare window, never two initial charges', () => {
  assert.equal(termEnd(Date.UTC(2023, 7, 31), 6), Date.UTC(2024, 1, 29));
  assert.equal(termEnd(Date.UTC(2024, 1, 29), 12), Date.UTC(2025, 1, 28));
  assert.equal(termEnd(start + 86400000, 6), termEnd(start, 6));
  const p = plan(true),
    report = artistForecast(p, scan(p), start);
  assert.equal(report.releases.length, 2);
  assert.deepEqual(report.artists[0].perWindow, { operations: 5, bytes: '50' });
  assert.equal(report.minimumReserve.bytes, '100');
  assert.deepEqual(
    report.uniqueCatalog.scenarios.map(s => [s.cycles, s.renewals.bytes, s.withReserve.operations]),
    [
      [12, '600', 65],
      [26, '1300', 135]
    ]
  );
});
test('new tracks get independent terms and a shared cover stays until the last term', () => {
  const first = enrolled(),
    p = plan(true);
  const added = enroll(policy, first.state, p, start + 2 * 86400000);
  assert.equal(added.state.terms[key].start, start);
  assert.equal(added.state.terms[second].start, start + 2 * 86400000);
  assert.equal(added.held.size, 5);
  assert.equal(added.held.get(cid(1)), added.state.terms[second].until);
  const r = scan(p);
  for (const b of r.blocks) {
    b.registration = owned;
    b.renewal = 'registered';
    added.state.managed[b.cid] = 1500;
  }
  const elapsed = enroll(policy, added.state, p, termEnd(start, 6));
  assert.deepEqual(
    decideRenewals(policy, elapsed, r).actions.map(a => a.cid),
    [cid(0), cid(2)]
  );
  r.blocks[0].registration = { ...owned, paid: true };
  assert.deepEqual(decideRenewals(policy, elapsed, r).actions, [{ cid: cid(2), method: 'disable_auto_renew' }]);
  assert.ok(decideRenewals(policy, elapsed, r).blockers.includes('prepaid'));
});
test('admission is scoped and restart never resets a term or borrows another artist’s budget', () => {
  const first = enrolled(),
    p = plan(true);
  const limited = { ...policy, artists: [{ ...policy.artists[0], maxTracks: 1 }] };
  const result = enroll(limited, first.state, p, start + 1);
  assert.deepEqual(result.issues, [second]);
  assert.equal(result.held.size, 3);
  assert.equal(enroll(policy, initialJournal(policy), plan(), start, new Set([key])).held.size, 0);
  assert.throws(() => enroll(policy, first.state, p, start - 1));
  assert.throws(() => enroll({ ...policy, payer: fixture.identity.account }, first.state, p, start));
  p.sources[0].blocks[0].bytes++;
  assert.throws(() => enroll(policy, first.state, p, start + 2));
  assert.throws(() => renewalPolicySchema.parse({ ...policy, maxBlocks: 9 }));
  assert.throws(() => renewalPolicySchema.parse({ ...policy, funding: undefined }));
  assert.throws(() => renewalPolicySchema.parse({ ...policy, funding: 'artist' }));
  assert.throws(() => renewalPolicySchema.parse({ ...policy, artists: [...policy.artists, ...policy.artists] }));
  p.sources.pop();
  assert.throws(() => artistInventory(p));
});
test('authorization, collective limits and existing registrations are independent gates', () => {
  const e = enrolled(),
    r = scan();
  assert.equal(decideRenewals(policy, e, r).actions.length, 3);
  r.authorization!.remainingTransactions = 12;
  assert.ok(decideRenewals(policy, e, r).blockers.includes('protect-next-window'));
  assert.equal(studioProjection(policy, e, plan(), r, decideRenewals(policy, e, r).blockers).tracks[0].status, 'review');
  assert.equal(decideRenewals(policy, e, r).actions.length, 0);
  r.authorization!.remainingTransactions = 60;
  assert.equal(decideRenewals({ ...policy, maxBatchBytes: 10 }, e, r).actions.length, 1);
  r.checks.operationsFit = false;
  assert.equal(decideRenewals(policy, e, r).actions.length, 0);
  r.checks.operationsFit = true;
  r.blocks[0].registration = { ...owned, own: false };
  r.blocks[1].registration = { ...owned, recurring: false };
  r.blocks[2].registration = owned;
  assert.equal(decideRenewals(policy, e, r).actions.length, 0);
  r.authorization = null;
  assert.equal(decideRenewals(policy, e, r).actions.length, 0);
});
test('missing graph is a recovery issue and cannot conceal another track or produce a scheduled status', () => {
  const p = plan(true),
    r = scan(p),
    e = enrolled(p);
  r.blocks[0].state = 'missing';
  assert.equal(decideRenewals(policy, e, r).actions.length, 4);
  assert.deepEqual(
    studioProjection(policy, e, p, r).tracks.map(t => t.status),
    ['recover', 'setting-up']
  );
  for (const b of r.blocks) {
    b.registration = owned;
    b.renewal = 'registered';
    e.state.managed[b.cid] = 1700;
  }
  assert.deepEqual(
    studioProjection(policy, e, p, r).tracks.map(t => t.status),
    ['recover', 'scheduled']
  );
  r.authorization = null;
  assert.equal(studioProjection(policy, e, p, r).tracks[1].status, 'review');
});
test('record before signature, reconcile uncertain enable, refuse double submission or silent disable', async () => {
  const e = enrolled(),
    r = scan(),
    a = decideRenewals(policy, e, r).actions[0];
  r.blocks.length = 1;
  let saved: Journal | undefined;
  const port = {
    inspect: async () => r,
    nonce: async () => ({ nonce: 5, head: r.head }),
    persist: async (s: Journal) => {
      saved = structuredClone(s);
    },
    send: async () => {
      assert.equal(saved?.pending?.cid, a.cid);
      throw new Error('lost');
    }
  };
  await assert.rejects(executeRenewal(a, e.state, payer, port), /lost/);
  assert.ok(saved?.pending);
  assert.deepEqual(decideRenewals(policy, e, scan()).blockers, ['pending']);
  const confirmed = scan();
  confirmed.head++;
  confirmed.blocks[0].registration = owned;
  confirmed.blocks[0].renewal = 'registered';
  assert.equal(decideRenewals(policy, e, confirmed).actions.length, 2);
  assert.equal(e.state.pending, null);
  assert.ok(e.state.managed[a.cid]);
  await assert.rejects(executeRenewal(a, e.state, payer, port));
});
test('finalized enable must match a fresh prepaid read, then only its owner can retire it', async () => {
  const e = enrolled(),
    r = scan(),
    action = decideRenewals(policy, e, r).actions[0];
  r.blocks.length = 1;
  const port = {
    inspect: async () => structuredClone(r),
    nonce: async () => ({ nonce: 6, head: r.head }),
    persist: async () => {},
    send: async () => {
      r.head++;
      r.blockHash += 'b';
      r.blocks[0].registration = { ...owned, paid: true };
      r.blocks[0].renewal = 'registered';
      return r.head;
    }
  };
  await executeRenewal(action, e.state, payer, port);
  assert.equal(e.state.managed[action.cid], r.head);
  const disable = { ...action, method: 'disable_auto_renew' as const };
  await assert.rejects(executeRenewal(disable, e.state, payer, port));
  r.blocks[0].registration = owned;
  await executeRenewal(disable, e.state, payer, {
    ...port,
    send: async () => {
      r.head++;
      r.blockHash += 'c';
      r.blocks[0].registration = null;
      r.blocks[0].renewal = 'eligible';
      return r.head;
    }
  });
  assert.equal(e.state.pending, null);
  assert.equal(Object.keys(e.state.managed).length, 0);
});
test('captured runtime encodes both calls with a bare digest and requires a matching recurring event', async () => {
  for (const method of ['enable_auto_renew', 'disable_auto_renew'] as const) {
    const args = renewalArgs(cid(2));
    const { codec } = codecs.builder.buildCall('DataRenewal', method);
    assert.deepEqual(codec.dec(codec.enc(args)), args);
    assert.equal(codec.enc(args).length, 32);
    const intent = { cid: cid(2), nonce: 2, head: 50, method };
    const run = (who: string) =>
      sendRenewal(
        {
          getUnsafeApi: () => ({
            tx: {
              DataRenewal: {
                [method]: () => ({
                  createSubmitAndWatch: () => ({
                    subscribe: (observer: { next: (e: unknown) => void }) => {
                      observer.next({
                        type: 'finalized',
                        ok: true,
                        block: { number: 55 },
                        events: [
                          {
                            type: 'DataRenewal',
                            value: { type: method === 'enable_auto_renew' ? 'RenewalEnabled' : 'AutoRenewalDisabled', value: { who, ...args, recurring: true } }
                          }
                        ]
                      });
                      return { unsubscribe() {} };
                    }
                  })
                })
              }
            }
          })
        } as never,
        { account: payer, createTransaction: (() => {}) as never, dispose() {} },
        intent,
        new AbortController().signal
      );
    assert.equal(await run(payer), 55);
    await assert.rejects(run(owner));
  }
});
function catalog(): CatalogSnapshot {
  return {
    chainId: 42,
    directoryAddress: runtime,
    indexedAt: new Date(start).toISOString(),
    releases: [
      {
        artistAddress: owner,
        runtimeAddress: runtime,
        hash,
        encrypted: true,
        active: true,
        bulletinRef: '',
        coverVariants: [],
        audioRef: 'dotify:enc:v3:key-v6:ipfs://' + cid(0),
        imageRef: 'ipfs://' + cid(1) + '/cover/640.webp',
        metadataRef: 'ipfs://' + cid(2) + '/release.json'
      }
    ]
  } as unknown as CatalogSnapshot;
}
test('only registered, matching owner and complete publisher receipts enroll, never a draft', async () => {
  const scope = { runtimeAddress: runtime, contentHash: hash, chainId: 42, keyVersion: 'dotify-content-key-v6' };
  const ledger: ReleaseAdmissionLedger = {
    schema: 'dotify.bulletin.release-admission.v1',
    profileSha256: '',
    releases: [{ scope, owner, audio: '0', cover: '1', metadata: '2' }]
  };
  const snap = catalog();
  let ready = true;
  const get = async (name: string) => {
    const root = cid(+name);
    return {
      job: name,
      account: fixture.identity.account,
      genesis: policy.genesis,
      scope,
      ready,
      pending: {},
      root,
      blocks: [{ cid: root, bytes: 10 }],
      receipts: { [root]: { cid: root, bytes: 10, finalized: true } }
    } as unknown as BulletinMediaInventory;
  };
  const run = () => collectArtistTracks(policy, snap, start, fixture.identity.account, ledger, get);
  assert.equal((await run()).sources.length, 3);
  ready = false;
  await assert.rejects(run());
  ready = true;
  snap.releases[0].artistAddress = runtime;
  await assert.rejects(run());
  snap.releases[0].artistAddress = owner;
  snap.releases[0].imageRef = 'ipfs://' + cid(5) + '/cover/640.webp';
  await assert.rejects(run());
  snap.releases = [];
  assert.equal((await run()).sources.length, 0);
  snap.catchingUp = true;
  await assert.rejects(run());
});
function coverageFixture(two = false) {
  const graph = plan(two);
  const read = scan(graph);
  read.inventoryAccount = graph.identity.account;
  const snapshot = catalog();
  snapshot.artists = [
    { runtimeAddress: runtime, artistAddress: owner, name: 'Artist', releaseCount: two ? 2 : 1, activeReleaseCount: two ? 2 : 1, latestReleaseBlock: 1 }
  ];
  if (two)
    snapshot.releases.push({
      ...snapshot.releases[0],
      hash: second.split(':')[1],
      audioRef: 'dotify:enc:v3:key-v6:ipfs://' + cid(3),
      metadataRef: 'ipfs://' + cid(5) + '/release.json'
    });
  const terms = enrolled(graph);
  const measure = () => recordingCoverage(policy, terms, graph, read, snapshot);
  return { graph, terms, read, snapshot, measure };
}

test('one artist budget follows the last dependent title, deducts only prepaid windows and keeps independent file counts', () => {
  const { read, terms, measure } = coverageFixture(true);
  read.retention = 1000;
  for (const item of read.blocks) item.expiresAt = read.head + 900;
  read.blocks[0].registration = { ...owned };
  read.blocks[0].renewal = 'registered';
  read.blocks[1].registration = { ...owned, paid: true };
  read.blocks[1].renewal = 'registered';
  const end = start + 2901 * 6000;
  terms.state.terms[key].until = start + 1900 * 6000;
  terms.state.terms[second].until = end;
  for (const block of read.blocks) terms.held.set(block.cid, block.cid === cid(0) || block.cid === cid(2) ? terms.state.terms[key].until : end);
  const row = measure();
  assert.deepEqual(row.tracks[hash].files.cover, { total: 1, retained: 1, scheduled: 1, prepaid: 1 });
  assert.equal(row.tracks[hash].shared, 1);
  assert.equal(row.tracks[second.split(':')[1]].shared, 1);
  assert.deepEqual(row.budget, {
    titles: 2,
    distinct: 5,
    first: { operations: 3, bytes: 30 },
    later: { operations: 7, bytes: 70 },
    reserve: { operations: 10, bytes: 100 },
    until: end,
    reviewGrant: false
  });
  read.authorization!.expiresAt = read.head + 2500;
  assert.equal(measure().budget?.reviewGrant, true);
  terms.held.delete(cid(1));
  assert.throws(measure);
});
test('an absent child, other payer or ambiguous grant blocks a forecast even with all three roots present', () => {
  const { graph, read, snapshot } = coverageFixture();
  graph.sources[0].blocks.push({ cid: cid(7), bytes: 10 });
  const terms = enrolled(graph);
  const measure = () => recordingCoverage(policy, terms, graph, read, snapshot);
  assert.throws(measure);
  const child: RenewalRead['blocks'][number] = { ...read.blocks[0], state: 'retained', cid: cid(7), expiresAt: read.head + 40 };
  read.blocks.push(child);
  assert.equal(measure().tracks[hash].expires, child.expiresAt);
  child.state = 'expired';
  child.expiresAt = read.head;
  const detail = measure();
  assert.equal(detail.budget, null);
  assert.equal(detail.tracks[hash].files.audio.retained, 1);
  assert.equal(detail.tracks[hash].all.total, 4);
  child.state = 'retained';
  child.expiresAt = read.head + 40;
  child.registration = { ...owned, own: false };
  child.renewal = 'registered';
  assert.equal(measure().budget, null);
  child.registration = { ...owned };
  assert.equal(measure().budget?.first.operations, 3);
  read.authorization = null;
  assert.equal(measure().budget, null);
  read.blocks.push({ ...child });
  assert.throws(measure);
});
test('the private file breakdown stays bound to current catalog roots and a live session', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-coverage-'));
  const api = Fastify();
  t.after(async () => {
    await api.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { snapshot, measure, terms, graph, read } = coverageFixture();
  const stamp = catalogBinding(snapshot, runtime);
  const report = studioProjection(policy, terms, graph, read);
  report.observedAt = Date.now();
  report.coverage = { [runtime]: measure() };
  await save(dir, 'availability.json', report);
  let count = 0;
  const model = { refresh: async () => {}, getMetadata: () => ({ state: 'fresh' }), getSnapshot: () => snapshot } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(model, dir, async token => ({
      valid: true,
      chainId: 42,
      address: (token === 'other' ? runtime : owner) as `0x${string}`,
      jti: token === 'switch' ? String(count++) : 'a'
    }))
  );
  const get = (token: string) => api.inject({ url: '/api/artist/availability', headers: { authorization: 'Bearer ' + token } });
  const ok = await get('artist');
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().tracks[0].coverage.all.total, 3);
  for (const secret of [stamp, owner, payer, cid(0), cid(1), cid(2)]) assert.ok(!ok.body.includes(secret));
  assert.deepEqual((await get('other')).json().tracks, []);
  assert.equal((await get('switch')).statusCode, 401);
  snapshot.releases[0].imageRef = 'ipfs://' + cid(8) + '/cover/640.webp';
  assert.equal((await get('artist')).statusCode, 503);
});
test('Studio returns only the verified owner’s status and fails closed on stale evidence', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-status-'));
  const api = Fastify();
  t.after(async () => {
    await api.close();
    await rm(dir, { recursive: true, force: true });
  });
  const snapshot = catalog();
  snapshot.artists = [{ runtimeAddress: runtime, artistAddress: owner, name: 'Artist', releaseCount: 1, activeReleaseCount: 1, latestReleaseBlock: 1 }];
  const model = {
    refresh: async () => {},
    getMetadata: () => ({ state: snapshot.releases.length ? 'fresh' : 'empty' }),
    getSnapshot: () => snapshot
  } as unknown as CatalogReadModel;
  await api.register(
    artistAvailability(model, dir, async token => ({ valid: true, chainId: 42, address: (token === 'mine' ? owner : runtime) as `0x${string}`, jti: '' }))
  );
  const url = '/api/artist/availability';
  const query = (token: string) => api.inject({ url, headers: { authorization: 'Bearer ' + token } });
  const report = studioProjection(policy, enrolled(), plan(), scan());
  report.observedAt = Date.now();
  report.drafts = [{ runtime, owner, months: 6, bytes: 100, operations: 18, renewals: 12, status: 'allowance' }];
  await save(dir, 'availability.json', report);
  assert.equal((await api.inject({ url })).statusCode, 401);
  assert.equal((await query('other')).json().tracks.length, 0);
  const result = await query('mine');
  assert.equal(result.json().tracks.length, 1);
  assert.equal(result.json().drafts.length, 1);
  assert.equal((await query('other')).json().drafts.length, 0);
  snapshot.releases = [];
  assert.equal((await query('mine')).json().drafts.length, 0);
  snapshot.artists[0].releaseCount = 0;
  await save(dir, 'availability.json', { ...report, tracks: [] });
  assert.equal((await query('mine')).json().drafts[0].status, 'allowance');
  snapshot.catchingUp = true;
  assert.equal((await query('mine')).json().drafts.length, 0);
  snapshot.catchingUp = false;
  snapshot.artists[0].artistAddress = runtime;
  assert.equal((await query('mine')).json().drafts.length, 0);
  assert.equal(result.headers['cache-control'], 'private, no-store');
  assert.ok(!result.body.includes(owner) && !result.body.includes(payer));
  report.observedAt -= 610000;
  await save(dir, 'availability.json', report);
  assert.equal((await query('mine')).statusCode, 503);
});
