import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AccountId } from '@polkadot-api/substrate-bindings';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { termEnd } from '../../src/services/artistConservation.ts';
import { BULLETIN_MEDIA_GENESIS as genesis } from '../../src/services/bulletinHttpReader.ts';
import { BULLETIN_RPC_READ_MS } from '../../src/services/bulletinLimits.ts';
import { deriveProductAccountH160 } from '../../src/services/signatures.ts';
import { configuration, exclusive, initializeRecordings } from '../../src/services/artistPublication/ledger.ts';
import { recordingIdentity } from '../../src/services/artistPublication/recording.ts';
import { watchRecordings } from '../../src/services/artistPublication/watch.ts';

// Synthetic enrollment only. No signing key, wallet session or encoder.
const bytes = n => new Uint8Array(32).fill(n);
const digest = n => Buffer.from(bytes(n)).toString('hex');
const hash = n => '0x' + digest(n);
const account = n => AccountId(42).dec(bytes(n));
const cid = n => CID.createV1(0x70, create(0xb220, bytes(n))).toString();
const who = {
  chainId: 420420417,
  genesis,
  account: account(17),
  owner: deriveProductAccountH160(bytes(17)),
  runtime: '0x' + '11'.repeat(20),
  directoryAddress: '0x' + '22'.repeat(20)
};
const limits = { maxBlocks: 8, maxBytes: 800, maxTracks: 3, minimumLifetimeBlocks: 80, serviceAccounts: [account(19)] };
const start = Date.UTC(2026, 7, 31);
const clock = () => start;
const unavailable = error => error.message === 'Recording watch unavailable' && !error.cause;
function title(n, months) {
  const content = hash(n + 50);
  const sources = ['audio', 'cover', 'metadata'].map((kind, i) => {
    const root = cid(kind === 'cover' ? 2 : n + i);
    return { kind, id: kind + ':' + who.runtime + ':' + content, root, blocks: [{ cid: root, bytes: 10 }] };
  });
  const keyVersion = 'dotify-content-key-v3';
  const id = recordingIdentity({ chainId: who.chainId, runtimeAddress: who.runtime, contentHash: content, keyVersion }, sources);
  return { content, id, keyVersion, receipts: digest(n + 20), start, months, until: termEnd(start, months), sources };
}
const first = title(1, 6);
const second = title(4, 12);
function job(kind) {
  const { id, content, months } = kind === 'stop' ? first : title(7, 6);
  return {
    kind,
    id,
    content,
    months,
    expires: start + 86400000,
    retention: 1000,
    program: [{ op: kind === 'publish' ? 'store' : 'disable', index: 0 }],
    cursor: 0,
    chain: digest(42),
    pending: { point: { head: 1099, blockHash: hash(9), nonce: 7 }, tx: hash(55) }
  };
}

async function fixture(t, tracks = [first, second], open = null) {
  const root = await mkdtemp(join(tmpdir(), 'dotify-recording-watch-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await initializeRecordings(root, who, limits);
  const config = configuration(root, who, limits);
  await exclusive(config, clock, async (state, persist) => {
    Object.assign(state, { tracks, open, lastHead: 1000, lastNonce: 5 });
    await persist();
  });
  const journal = () => readFile(join(config.directory, 'recordings.json'));
  const before = await journal();
  const unchanged = async () => {
    assert.deepEqual(await journal(), before);
    assert.deepEqual(await readdir(config.directory), ['recordings.json']);
  };
  const view = {
    genesis,
    renewalAccount: who.account,
    head: 1100,
    blockHash: hash(10),
    nonce: 8,
    retention: 1000,
    authorization: null,
    grantAbsent: true,
    remainingChainRenewBytes: '0',
    blocks: [1, 2, 3, 4, 6].map(n => ({
      cid: cid(n),
      bytes: 10,
      state: 'retained',
      renewal: 'registered',
      expiresAt: 1200 + n,
      registration: { own: true, recurring: true, paid: n === 2 }
    }))
  };
  const reader = {
    observe: async plan => {
      assert.deepEqual(plan.identity, { account: who.account, genesis });
      assert.deepEqual(
        plan.sources,
        tracks.flatMap(t => t.sources)
      );
      return view;
    },
    finalizedHead: async () => view.blockHash
  };
  const watch = (overrides = {}, now = clock, signal) => watchRecordings(root, who, limits, { ...reader, ...overrides }, now, signal);
  return { watch, view, unchanged, root, reader };
}

test('a closed wallet and absent grant leave finalized registrations observable, counting the shared cover once', async t => {
  const { watch, view, unchanged } = await fixture(t);
  view.blocks.reverse();
  const result = await watch();
  assert.equal(result.coverage, 'complete');
  assert.equal(result.completed, 2);
  assert.equal(result.pending, null);
  assert.equal(result.head, view.head);
  assert.equal(result.writes, 0);
  assert.deepEqual(result.blocks, { total: 5, active: 5, prepaid: 1, uncovered: 0, retiring: 0, shared: 1, missing: 0, expired: 0 });
  for (const track of result.tracks) assert.deepEqual(track.blocks, { ...result.blocks, total: 3, active: 3 });
  assert.equal(result.nextReviewAt, Date.UTC(2027, 1, 28));
  assert.equal(result.nextDueBlock, 1202);
  assert.deepEqual(result.funding.reasons, ['no-grant']);
  assert.equal(result.funding.sufficient, false);
  for (const value of [who.account, '0x', first.id, second.receipts, cid(2), 'recordings.json']) assert.ok(!JSON.stringify(result).includes(value));

  // An elapsed consent limit never cancels an artist's registrations.
  const later = await watch({}, () => first.until);
  assert.equal(later.reviewsDue, 1);
  assert.equal(later.nextReviewAt, second.until);
  assert.deepEqual(
    later.tracks.map(tr => [tr.months, tr.reviewDue]),
    [
      [6, true],
      [12, false]
    ]
  );
  const elapsed = await watch({}, () => second.until);
  assert.equal(elapsed.nextReviewAt, null);
  assert.equal(elapsed.reviewsDue, 2);
  assert.deepEqual(elapsed.blocks, result.blocks);
  await unchanged();
});

test('the first outstanding debits set a bounded funding horizon independently of a pending draft and chain margin', async t => {
  const { watch, view, unchanged } = await fixture(t, [first, second], job('publish'));
  // The cover at 1203 is prepaid. Its first outstanding charge at 2204
  // follows the earliest audio block's second charge at 2203.
  const grant = { expiresAt: 2285, remainingTransactions: 6, remainingRenewBytes: '60', remainingStoreBytes: '0' };
  view.grantAbsent = false;
  view.authorization = grant;
  const report = await watch();
  assert.equal(report.coverage, 'partial');
  assert.deepEqual(report.funding, {
    scope: 'active-renewals',
    nextChargeBlock: 1202,
    throughBlock: 2204,
    safetyBlocks: 80,
    operations: 6,
    renewBytes: '60',
    grantUntil: 2285,
    sufficient: true,
    reasons: [],
    chainMargin: 'low'
  });
  view.remainingChainRenewBytes = String(limits.maxBytes);
  for (const [authorization, reasons] of [
    [null, ['grant-unconfirmed']],
    [{ ...grant, expiresAt: view.head }, ['grant-expired']],
    [{ ...grant, expiresAt: 2284 }, ['grant-ending']],
    [{ ...grant, remainingTransactions: 5 }, ['operations']],
    [{ ...grant, remainingRenewBytes: '59' }, ['renew-bytes']],
    [{ ...grant, remainingTransactions: 0, remainingRenewBytes: '0' }, ['operations', 'renew-bytes']],
    [{ ...grant, remainingTransactions: Number.MAX_SAFE_INTEGER + 1 }, ['grant-unconfirmed']],
    [{ ...grant, remainingRenewBytes: '-1' }, ['grant-unconfirmed']],
    [{ ...grant, expiresAt: 0x100000000 }, ['grant-unconfirmed']]
  ]) {
    view.authorization = authorization;
    const observed = await watch();
    assert.deepEqual(observed.blocks, report.blocks);
    assert.equal(observed.funding.chainMargin, 'available');
    assert.equal(observed.funding.sufficient, false);
    assert.deepEqual(observed.funding.reasons, reasons);
  }
  view.authorization = grant;
  view.grantAbsent = true;
  assert.deepEqual((await watch()).funding.reasons, ['grant-unconfirmed']);
  await unchanged();
});

test('all prepaid first cycles defer quota checks to the next unpaid sweep, even after the review date', async t => {
  const { watch, view, unchanged } = await fixture(t);
  for (const b of view.blocks) b.registration.paid = true;
  view.grantAbsent = false;
  view.authorization = { expiresAt: 2290, remainingTransactions: 5, remainingRenewBytes: '50' };
  view.remainingChainRenewBytes = 'unavailable';
  const report = await watch({}, () => second.until);
  assert.equal(report.reviewsDue, 2);
  assert.equal(report.nextDueBlock, 1202);
  assert.equal(report.funding.nextChargeBlock, 2203);
  assert.equal(report.funding.throughBlock, 2208);
  assert.equal(report.funding.operations, 5);
  assert.equal(report.funding.renewBytes, '50');
  assert.equal(report.funding.sufficient, true);
  assert.equal(report.funding.chainMargin, 'unknown');
  view.authorization.expiresAt = 1300;
  assert.deepEqual((await watch()).funding.reasons, ['grant-ending']);
  await unchanged();
});

test('the expiry boundary cannot free quota before the next sweep or a confirmed absence', async t => {
  const { watch, view, unchanged } = await fixture(t);
  const [earlier, cover, later, ...rest] = view.blocks;
  for (const item of [cover, ...rest]) Object.assign(item, { renewal: 'eligible', registration: null });
  view.grantAbsent = false;
  view.authorization = { expiresAt: 4000, remainingTransactions: 1, remainingRenewBytes: '50' };
  earlier.expiresAt = view.head;
  later.expiresAt = view.head + 1;
  const before = await watch({
    observe: async () => ({ ...view, head: view.head - 1, blockHash: hash(9) }),
    finalizedHead: async () => hash(9)
  });
  assert.equal(before.funding.operations, 2);
  assert.deepEqual(before.funding.reasons, ['operations']);

  // Both archive readers omit the payer and paid flag at expiry. A
  // surviving registration could consume the last operation at head + 1.
  Object.assign(earlier, { state: 'expired', renewal: 'not-retained', registration: null, absenceConfirmed: false });
  const boundary = await watch();
  assert.equal(boundary.blocks.expired, 1);
  assert.equal(boundary.blocks.active, 1);
  assert.equal(boundary.funding.operations, 1);
  assert.equal(boundary.funding.sufficient, false);
  assert.deepEqual(boundary.funding.reasons, ['registration-unconfirmed']);
  delete earlier.absenceConfirmed;
  assert.equal((await watch()).funding.sufficient, false);
  earlier.absenceConfirmed = 'true';
  assert.equal((await watch()).funding.sufficient, false);
  earlier.absenceConfirmed = true;
  assert.equal((await watch()).funding.sufficient, true);

  // Loss of the position alone also leaves the registry unresolved.
  Object.assign(earlier, { state: 'missing', expiresAt: null, absenceConfirmed: false });
  assert.deepEqual((await watch()).funding.reasons, ['registration-unconfirmed']);
  earlier.absenceConfirmed = true;
  assert.equal((await watch()).funding.sufficient, true);

  // After both sweeps and a refill the forecast includes both positions again.
  view.head += 2;
  view.blockHash = hash(12);
  view.authorization.remainingTransactions = 2;
  Object.assign(earlier, { state: 'retained', renewal: 'registered', registration: later.registration, absenceConfirmed: false });
  earlier.expiresAt = view.head - 1 + view.retention;
  later.expiresAt = view.head + view.retention;
  const recovered = await watch();
  assert.equal(recovered.funding.operations, 2);
  assert.equal(recovered.funding.sufficient, true);
  await unchanged();
});

test('a pending publication or withdrawal does not conceal missing media, expiry or conflicting registrations', async t => {
  for (const kind of ['publish', 'withdraw']) {
    const { watch, view, unchanged } = await fixture(t, [first, second], job(kind));
    const [missing, expired, foreign, once] = view.blocks;
    Object.assign(missing, { state: 'missing', renewal: 'not-retained', expiresAt: null, registration: null, absenceConfirmed: false });
    Object.assign(expired, { state: 'expired', renewal: 'not-retained', expiresAt: view.head, registration: null, absenceConfirmed: false });
    foreign.registration.own = false;
    once.registration.recurring = false;
    const report = await watch();
    assert.equal(report.coverage, 'partial');
    assert.deepEqual(report.pending, { kind, reconciling: true });
    assert.deepEqual(report.blocks, { total: 5, active: 1, prepaid: 0, uncovered: 4, retiring: 0, shared: 1, missing: 1, expired: 1 });
    assert.deepEqual(
      report.tracks.map(tr => tr.blocks.uncovered),
      [3, 2]
    );
    assert.equal(report.nextDueBlock, 1207);
    assert.equal(report.funding.operations, 1);
    assert.equal(report.funding.renewBytes, '10');
    view.blocks.at(-1).registration.own = false;
    const inactive = await watch();
    assert.equal(inactive.nextDueBlock, null);
    assert.equal(inactive.funding, null);
    await unchanged();
  }
});

test('a stop distinguishes private cancellations from a lost registration still needed by another title', async t => {
  const { watch, view, unchanged } = await fixture(t, [first, second], job('stop'));
  for (const b of view.blocks.slice(0, 3)) Object.assign(b, { registration: null, renewal: 'eligible' });
  const report = await watch();
  assert.equal(report.coverage, 'partial');
  assert.deepEqual(report.pending, { kind: 'stop', reconciling: true });
  assert.deepEqual(
    report.tracks.map(tr => [tr.stopping, tr.blocks.retiring, tr.blocks.uncovered]),
    [
      [true, 2, 1],
      [false, 0, 1]
    ]
  );
  assert.equal(report.blocks.active, 2);
  assert.equal(report.blocks.retiring, 2);
  assert.equal(report.blocks.uncovered, 1);
  // Neither missing media nor another payer proves a successful removal.
  Object.assign(view.blocks[0], { state: 'missing', renewal: 'not-retained', expiresAt: null, absenceConfirmed: false });
  Object.assign(view.blocks[2], { renewal: 'registered', registration: { own: false, recurring: true, paid: false } });
  const disputed = await watch();
  assert.equal(disputed.blocks.retiring, 0);
  assert.equal(disputed.blocks.uncovered, 3);
  await unchanged();
});

test('no completed graph is distinct from a healthy graph and never implies an empty draft', async t => {
  for (const open of [null, { ...job('publish'), pending: null }, job('withdraw')]) {
    const { watch, unchanged } = await fixture(t, [], open);
    const report = await watch({ observe: () => assert.fail('No durable graph to observe') });
    assert.equal(report.coverage, open ? 'partial' : 'empty');
    assert.deepEqual(report.pending, open ? { kind: open.kind, reconciling: !!open.pending } : null);
    assert.equal(report.completed, 0);
    assert.equal(report.blocks, null);
    assert.equal(report.head, null);
    assert.equal(report.nextDueBlock, null);
    assert.equal(report.nextReviewAt, null);
    assert.equal(report.funding, null);
    await unchanged();
  }
});

test('wrong account, changed limits, stale or incomplete evidence fail privately and leave the outbox untouched', async t => {
  const { watch, view, unchanged, root, reader } = await fixture(t, [first, second], job('publish'));
  await assert.rejects(watchRecordings(root, who, { ...limits, serviceAccounts: [who.account] }, reader, clock), unavailable);
  await assert.rejects(watchRecordings(root, who, { ...limits, maxBytes: 999 }, reader, clock), unavailable);
  await assert.rejects(watchRecordings(root, { ...who, runtime: who.owner }, limits, reader, clock), unavailable);
  for (const change of [
    v => (v.genesis = hash(99)),
    v => (v.renewalAccount = account(18)),
    v => (v.inventoryAccount = account(18)),
    v => (v.head = 999),
    v => (v.head = 1099),
    v => (v.nonce = 5),
    v => (v.nonce = 6),
    v => (v.blockHash = hash(11)),
    v => v.blocks.pop(),
    v => (v.blocks[0] = v.blocks[1]),
    v => v.blocks[0].bytes++,
    v => (v.blocks[0].registration.own = 'false'),
    v => (v.blocks[0].absenceConfirmed = true),
    v => (v.blocks[0].expiresAt = v.head + v.retention + 1)
  ]) {
    const altered = structuredClone(view);
    change(altered);
    await assert.rejects(watch({ observe: async () => altered }), unavailable);
  }
  await assert.rejects(watch({ finalizedHead: async () => hash(11) }), unavailable);
  const failed = async () => {
    throw new Error(who.account + cid(2));
  };
  await assert.rejects(watch({ observe: failed }), unavailable);
  await assert.rejects(
    watch({}, () => start - 1),
    unavailable
  );
  let now = start;
  await assert.rejects(
    watch({}, () => (now += BULLETIN_RPC_READ_MS)),
    unavailable
  );
  await unchanged();
});

test('the total observation deadline interrupts the first archive read and releases the journal', async t => {
  const { watch, unchanged } = await fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const started = Promise.withResolvers();
  let stopped = false;
  const pending = watch({
    observe: (_, signal) => {
      started.resolve(signal);
      return new Promise((_, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            stopped = true;
            reject(signal.reason);
          },
          { once: true }
        );
      });
    }
  });
  const signal = await started.promise;
  assert.ok(signal instanceof AbortSignal);
  t.mock.timers.tick(BULLETIN_RPC_READ_MS);
  await assert.rejects(pending, unavailable);
  assert.equal(stopped, true);
  assert.equal(signal.reason.name, 'TimeoutError');
  await unchanged();
});

test('cancelled reads release only their own lock and a late reply cannot replace a fresh check', async t => {
  const { watch, view, unchanged } = await fixture(t);
  const owner = new AbortController();
  const started = Promise.withResolvers();
  const delayed = Promise.withResolvers();
  let tips = 0;
  const pending = watch(
    {
      observe: () => {
        started.resolve();
        return delayed.promise;
      },
      finalizedHead: async () => {
        tips++;
        return view.blockHash;
      }
    },
    clock,
    owner.signal
  );
  await started.promise;
  await assert.rejects(watch(), unavailable);
  owner.abort(new Error(who.account));
  await assert.rejects(pending, unavailable);
  const fresh = await watch();
  delayed.resolve(view);
  await unchanged();
  assert.equal(fresh.blocks.active, 5);
  assert.equal(tips, 0);
});
