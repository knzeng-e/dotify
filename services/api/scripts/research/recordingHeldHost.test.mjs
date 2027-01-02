// One private preparation, several visits to an in-memory Product Host.
// Only the device fixture can sign for the held recording.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { AccountId, decAnyMetadata, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { withProductSigner } from '../../../../web/scripts/research/recordingHostFixture.mjs';
import { requestArtistStorage } from '../../../../web/src/features/artist-studio/productStorage.ts';
import { recordingApproval } from '../../../../web/src/features/artist-studio/recordingSignature.ts';
import { renewalCycles, termEnd } from '../../src/services/artistConservation.ts';
import { authenticate, snapshot } from '../../src/services/artistPublication/draftEncoding.ts';
import { readDraft } from '../../src/services/artistPublication/draftFiles.ts';
import { artistPreparation } from '../../src/services/artistPublication/draftPreparation.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { fingerprint } from '../../src/services/artistPublication/recording.ts';
import { watchRecordings } from '../../src/services/artistPublication/watch.ts';
import { buildBulletinMediaGraph } from '../../src/services/bulletinGraph.ts';
import { load } from '../../src/services/bulletinMediaState.ts';
import { measurePublicAssetGraph } from '../../src/services/bulletinPublicAssets.ts';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { initializeStreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';
import { artistHost, at, cap, metadata, recordingInput, wire } from './recordingFixture.mjs';

for (const months of [6, 12]) {
  test(`Product return for ${months} months checks the lost receipt before separate renewal and withdrawal decisions`, t => visitArtist(t, months));
}

async function studio(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected transport'));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-held-host-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = artistHost(root);
  await host.init();
  const nonceDirectory = join(root, 'nonces');
  await initializeStreamingNonceLedger(nonceDirectory);
  t.mock.method(Date, 'now', () => host.state.clock);
  const broadcast = t.mock.fn(host.port.broadcast);
  const silent = t.mock.fn(() => assert.fail('Unexpected prompt during recovery'));
  const requests = t.mock.method(wire, 'request');
  return { host, root, nonceDirectory, broadcast, silent, requests };
}

function recordingCustody(t, nonceDirectory) {
  const key = randomBytes(32);
  t.after(() => key.fill(0));
  const custody = { nonceDirectory, deriveKey: () => Buffer.from(key) };
  const transcode = t.mock.fn((master, signal) => transcodeStreamingAudio({ master, signal, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG }));
  return { custody, transcode };
}

async function hold(t, { host, root, nonceDirectory, broadcast, silent, requests }, months, seed = 1) {
  const { who, state } = host;
  const { wallet: sign, ...port } = host.port;
  const { signed } = state;
  const { custody, transcode } = recordingCustody(t, nonceDirectory);
  const { session, registered, observe, finalizedHead } = port;
  const prepare = artistPreparation(root, who, cap, { ...custody, transcode, session, registered, observe, finalizedHead }, () => state.clock);
  const { ticket } = await prepare.stage(await recordingInput(who, seed));
  const offer = await prepare.select(ticket, months);
  assert.equal(offer.status, 'offered');
  const pin = offer.reference();
  assert.deepEqual(await offer.decide('hold'), { status: 'held' });
  const reviewed = months === 6 ? offer.review.six : offer.review.year;
  const total = reviewed.stores + reviewed.prepayments;
  assert.equal(state.signed, signed);

  // Derive the expected calls from custody independently of the writer.
  const { files, header } = await readDraft(configuration(root, who, cap).directory, ticket, session);
  const graphs = {
    audio: await buildBulletinMediaGraph(files.audio, session),
    cover: await measurePublicAssetGraph(files.cover, 'cover', header.scope, session),
    metadata: await measurePublicAssetGraph(files.metadata, 'metadata', header.scope, session)
  };
  const blocks = new Map();
  for (const [asset, graph] of Object.entries(graphs)) for (const block of graph.blocks) blocks.set(block.cid, { asset, block });
  const additions = [...blocks.values()].filter(({ block }) => !state.blocks.has(block.cid));
  assert.equal(offer.shared, blocks.size - additions.length);
  assert.equal(reviewed.stores, additions.length);
  assert.equal(reviewed.prepayments, additions.length);
  const { account, genesis } = who;
  const extensions = unifyMetadata(decAnyMetadata(metadata)).extrinsic.signedExtensions[0].map(e => e.identifier);
  const reopen = overrides => host.writer({ ...port, broadcast, forReview: silent, ...overrides }).reopenPreparation(custody);

  async function prompt(op, outcome, { part = additions[0], completed = op === 'enable' ? 1 : 0, afterSign } = {}) {
    const { asset, block } = part;
    const { cid } = block;
    const bytes = block.bytes.length;
    const expiresAt = state.clock + 60_000;
    const point = { nonce: state.nonce, head: state.head, blockHash: at(state.head) };
    const expected = wire.request(account, point, { op, cid }, block);
    const before = requests.mock.callCount();
    const visit = new AbortController();
    const device = async decoded => {
      assert.equal(decoded.genesisHash, genesis);
      assert.equal(decoded.txExtVersion, 0);
      assert.ok(decoded.callData === bulletinHex(expected.call), 'Different operation');
      assert.deepEqual(
        decoded.extensions.map(e => e.id),
        extensions
      );
      const joinHex = key => '0x' + decoded.extensions.map(e => e[key].slice(2)).join('');
      assert.ok(joinHex('extra') === bulletinHex(expected.extra), 'Different extensions');
      assert.ok(joinHex('additionalSigned') === bulletinHex(expected.additional), 'Different anchor');
      if (outcome === 'Rejected' || outcome === 'PermissionDenied') return { tag: outcome };
      const signed = await sign(expected);
      afterSign?.();
      if (outcome === 'left') visit.abort();
      return bulletinHex(signed);
    };
    return withProductSigner(AccountId(42).enc(account), device, async getSigner => {
      const session = visit.signal;
      const forReview = t.mock.fn(review => {
        assert.equal(requests.mock.callCount(), before, 'Bind the review before building a request');
        assert.ok(Object.isFrozen(review));
        assert.ok(isDeepStrictEqual(review, { account, genesis, cid, bytes, op, ...point, expiresAt }), 'Different private review');
        return recordingApproval(review, { metadata, getSigner, signal: session, current: () => !session.aborted });
      });
      const held = await reopen({ session, forReview });
      assert.equal(held.pending, false);
      assert.equal(held.completed, completed);
      assert.deepEqual(await held.next(), { status: 'review-required' });
      const { approve, ...step } = await held.reviewNext(pin);
      assert.deepEqual(step, { status: 'offered', op, asset, bytes, months, completed, total: op === 'disable' ? 1 : total, expiresAt });
      assert.equal(forReview.mock.callCount(), 0);
      const result = await approve();
      assert.equal(forReview.mock.callCount(), 1);
      if (result.status === 'blocked') await assert.rejects(approve(), /handoff unavailable/);
      if (outcome === 'left') await assert.rejects(held.reviewNext(pin), /handoff unavailable/);
      return result;
    });
  }

  return { prepare, ticket, pin, reviewed, total, transcode, additions, cover: graphs.cover, count: blocks.size, reopen, prompt };
}

async function visitArtist(t, months) {
  const setup = await studio(t);
  const { host, broadcast, silent } = setup;
  const { state } = host;
  const { prepare, ticket, pin, total, transcode, additions, reopen, prompt } = await hold(t, setup, months);
  const { cid, bytes: data } = additions[0].block;
  const bytes = data.length;
  const { nonce, head } = state;
  const grant = structuredClone(state.grant);

  for (const [outcome, status] of [
    ['Rejected', 'declined'],
    ['PermissionDenied', 'unavailable'],
    ['left', 'unavailable']
  ]) {
    assert.equal((await prompt('store', outcome)).status, status);
    assert.equal(broadcast.mock.callCount(), 0);
    assert.deepEqual(state.grant, grant);
    assert.equal(state.nonce, nonce);
  }
  assert.equal(state.signed, 1, 'Only the discarded late reply was signed');
  state.disconnect = true;
  assert.equal((await prompt('store', 'approve')).status, 'reconcile');
  state.disconnect = false;
  assert.deepEqual(state.actions, [{ op: 'store', cid }]);
  assert.equal(state.head, head + 1);
  assert.equal(state.nonce, nonce + 1);
  assert.equal(state.grant.remainingTransactions, grant.remainingTransactions - 1);
  assert.equal(BigInt(state.grant.remainingStoreBytes), BigInt(grant.remainingStoreBytes) - BigInt(bytes));
  assert.equal(state.grant.remainingRenewBytes, grant.remainingRenewBytes);
  const charged = structuredClone(state.grant);

  // A new visit can only follow the missing receipt, even with the pin.
  const waiting = await reopen({ finalized: async () => null });
  assert.equal(waiting.pending, true);
  assert.equal((await waiting.reviewNext(pin)).status, 'reconcile');
  assert.equal((await waiting.next()).status, 'reconcile');
  const recovered = await reopen();
  assert.deepEqual(await recovered.next(), { status: 'confirmed', completed: 1, total });
  assert.equal(recovered.pending, false);
  assert.deepEqual(await recovered.next(), { status: 'review-required' });
  assert.equal(silent.mock.callCount(), 0);
  assert.equal(broadcast.mock.callCount(), 1);
  assert.equal(state.signed, 2);
  assert.deepEqual(state.grant, charged);

  assert.deepEqual(await prompt('enable', 'Rejected'), { status: 'declined' });
  assert.equal(state.signed, 2);
  assert.equal(state.nonce, nonce + 1);
  assert.deepEqual(state.grant, charged);
  assert.equal((await reopen()).completed, 1);
  assert.deepEqual(await prompt('enable', 'approve'), { status: 'confirmed', completed: 2, total });
  assert.equal(state.grant.remainingTransactions, grant.remainingTransactions - 2);
  assert.equal(BigInt(state.grant.remainingRenewBytes), BigInt(grant.remainingRenewBytes) - BigInt(bytes));
  assert.equal(state.grant.remainingStoreBytes, charged.remainingStoreBytes);
  assert.deepEqual(state.actions, [
    { op: 'store', cid },
    { op: 'enable', cid }
  ]);
  assert.equal(state.nonce, nonce + 2);
  assert.equal(broadcast.mock.callCount(), 2);
  assert.equal(state.signed, 3);
  // Withdrawing the partial publication must respect the paid cycle.
  // Choosing to stop and signing the stop are distinct decisions.
  const leaving = await reopen();
  const renewed = structuredClone(state.grant);
  assert.equal((await leaving.withdraw()).waiting, 1);
  host.cycle();
  const ready = await leaving.withdraw();
  assert.ok(ready.consent);
  assert.equal(ready.stops, 1);
  await leaving.withdraw(ready.consent);
  assert.equal(leaving.kind, 'withdraw');
  assert.equal(state.signed, 3);
  assert.equal(broadcast.mock.callCount(), 2);
  assert.deepEqual(await prompt('disable', 'Rejected'), { status: 'declined' });
  assert.equal(state.blocks.get(cid).registration.recurring, true);
  assert.deepEqual(await prompt('disable', 'approve'), { status: 'confirmed', completed: 1, total: 1 });
  const done = await reopen();
  assert.deepEqual(await done.reviewNext(pin), { status: 'complete' });
  assert.equal((await done.next()).status, 'withdrawn');
  assert.equal((await prepare.pending()).ticket, ticket);
  assert.equal(state.blocks.get(cid).registration, null);
  assert.deepEqual(state.grant, renewed);
  assert.equal(state.nonce, nonce + 3);
  assert.equal(state.signed, 4);
  assert.equal(broadcast.mock.callCount(), 3);
  assert.equal(silent.mock.callCount(), 0);
  assert.equal(transcode.mock.callCount(), 1);
}

test('a Studio allocation still needs the original artist’s finalized allowance and approval to renew a paid store', async t => {
  const setup = await studio(t);
  const { host, root, broadcast, silent } = setup;
  const { state, who } = host;
  const other = artistHost(root, '22');
  await other.init();
  assert.notEqual(who.account, other.who.account);
  const sendOther = t.mock.fn(other.port.broadcast);
  // The artists can prepare together. Only one simulated device signs at a time.
  const [a, b] = await Promise.all([hold(t, setup, 6), hold(t, { ...setup, host: other, broadcast: sendOther }, 12, 2)]);
  const review = async ({ reopen, pin }, overrides) => (await reopen(overrides)).reviewNext(pin);
  const { cid, bytes } = a.additions[0].block;
  const { nonce, chain, head, clock } = state;
  function advance(height) {
    for (const artist of [state, other.state]) {
      artist.head = height;
      artist.clock = clock + (height - head) * 6000;
    }
  }
  const grant = structuredClone(state.grant);
  assert.deepEqual(await a.prompt('store', 'approve'), { status: 'confirmed', completed: 1, total: a.total });
  const { directory } = configuration(root, who, cap);
  const receipt = tx => load(join(directory, tx + '.json'));
  const [store] = state.receipts.keys();
  const paid = await receipt(store);
  assert.deepEqual(paid.action, { op: 'store', cid });
  const prior = await review(a);
  assert.equal(prior.status, 'offered');
  assert.equal(prior.op, 'enable');

  // Both allowances fall one operation short of their terms. The first
  // store already settled, so A needs one fewer operation than at review.
  const remaining = a.reviewed.term.operations - 1;
  advance(state.head + 1);
  state.grant.remainingTransactions = remaining - 1;
  other.state.grant.remainingTransactions = b.reviewed.term.operations - 1;
  const blocked = { status: 'blocked', reasons: ['term-operations'] };
  assert.deepEqual(await prior.approve(), blocked);
  assert.deepEqual(await review(b), blocked);
  const short = structuredClone(state.grant);
  function onlyStore() {
    assert.equal(silent.mock.callCount(), 0);
    assert.equal(state.signed, 1);
    assert.equal(broadcast.mock.callCount(), 1);
    assert.equal(state.nonce, nonce + 1);
    assert.equal(state.chain, chain);
    assert.equal(state.receipts.size, 1);
    assert.deepEqual(state.actions, [{ op: 'store', cid }]);
  }

  // Studio checks the connected artist around the allocation dialog. The
  // reply names no beneficiary and changes neither archive in this fixture.
  const productPublicKey = bulletinHex(AccountId(42).enc(who.account));
  const identity = async () => ({ evmAddress: who.owner, productPublicKey });
  const ask = (request, signal = new AbortController().signal) => requestArtistStorage({ address: who.owner, productPublicKey }, signal, { identity, request });
  assert.equal(await ask(async () => ({ ok: true, value: ['Rejected'] })), 'declined');
  const left = new AbortController();
  const late = Promise.withResolvers();
  const departed = ask(() => {
    left.abort();
    return late.promise;
  }, left.signal);
  const allocated = { ok: true, value: ['Allocated'] };
  assert.equal(await ask(async () => allocated), 'check-again');
  late.resolve(allocated);
  assert.equal(await departed, 'changed');
  assert.deepEqual(await review(a), blocked);
  assert.deepEqual(state.grant, short);
  onlyStore();

  // B's annual allowance could cover A's six months. Reject even a
  // current read that pairs A's stored files with B's funded account.
  advance(state.head + 1);
  other.state.grant.remainingTransactions++;
  assert.ok(other.state.grant.remainingTransactions > remaining);
  const wrongAccount = async plan => ({ ...(await host.port.observe(plan)), renewalAccount: other.who.account, authorization: other.state.grant });
  await assert.rejects(review(a, { observe: wrongAccount }), /handoff unavailable/);
  assert.deepEqual(await b.prompt('store', 'approve'), { status: 'confirmed', completed: 1, total: b.total });
  assert.deepEqual(await b.prompt('enable', 'approve'), { status: 'confirmed', completed: 2, total: b.total });
  assert.equal(sendOther.mock.callCount(), 2);
  assert.equal(other.state.signed, 2);
  advance(other.state.head);
  assert.deepEqual(await review(a), blocked);
  assert.deepEqual(state.grant, short);
  onlyStore();

  // Even the exact remaining allowance cannot revive the spent approval.
  advance(state.head + 1);
  state.grant.remainingTransactions = remaining;
  await assert.rejects(prior.approve(), /handoff unavailable/);
  const ready = await a.reopen();
  assert.equal(ready.completed, 1);
  assert.deepEqual(await ready.next(), { status: 'review-required' });
  assert.deepEqual(await a.prompt('enable', 'Rejected'), { status: 'declined' });
  onlyStore();
  assert.deepEqual(await a.prompt('enable', 'approve'), { status: 'confirmed', completed: 2, total: a.total });
  assert.equal(state.signed, 2);
  assert.equal(broadcast.mock.callCount(), 2);
  assert.equal(state.nonce, nonce + 2);
  assert.equal(state.receipts.size, 2);
  assert.deepEqual(state.actions, [
    { op: 'store', cid },
    { op: 'enable', cid }
  ]);
  const [, enable] = state.receipts.keys();
  const renewed = await receipt(enable);
  const { open } = await load(join(directory, 'recordings.json'));
  assert.ok(isDeepStrictEqual(await receipt(store), paid));
  assert.ok(renewed.previous === fingerprint(paid));
  assert.ok(open.chain === fingerprint(renewed));
  assert.ok(open.handoff.ticket === a.ticket);
  assert.equal(open.cursor, 2);
  assert.equal(open.pending, null);
  assert.equal(state.grant.remainingTransactions, remaining - 1);
  assert.equal(BigInt(state.grant.remainingStoreBytes), BigInt(grant.remainingStoreBytes) - BigInt(bytes.length));
  assert.equal(BigInt(state.grant.remainingRenewBytes), BigInt(grant.remainingRenewBytes) - BigInt(bytes.length));
  assert.equal(state.chain, chain - BigInt(bytes.length));
  assert.equal(a.transcode.mock.callCount(), 1);
  assert.equal(b.transcode.mock.callCount(), 1);
});

// Enrol the existing title via the direct writer fixture. It has no staged
// working copy. The next recording uses only the Product approval adapter.
async function annualRecording(t, { host, nonceDirectory }) {
  const { custody, transcode } = recordingCustody(t, nonceDirectory);
  const input = snapshot(await recordingInput(host.who));
  const { draft } = await authenticate({ ...custody, transcode }, input.scope, input, host.port.session);
  const writer = host.writer();
  const choice = { kind: 'publish', months: 12 };
  const offer = await writer.review(draft, choice);
  assert.equal((await writer.review(draft, choice, offer.consent)).held, true);
  const total = offer.stores + offer.prepayments;
  for (let completed = 1; completed <= total; completed++) {
    assert.deepEqual(await writer.next(draft), { status: 'confirmed', completed, total });
    host.state.clock += 6000;
  }
  const done = await writer.next(draft);
  assert.equal(done.status, 'covered');
  assert.equal(done.actions, total);
  assert.equal(transcode.mock.callCount(), 1);
  return done;
}

async function complete({ host }, { additions, total, prompt, reopen, pin, transcode }) {
  let completed = 0;
  for (const part of additions) {
    for (const op of ['store', 'enable']) {
      const result = await prompt(op, 'approve', { part, completed });
      assert.deepEqual(result, { status: 'confirmed', completed: ++completed, total });
      host.state.clock += 6000;
    }
  }
  const held = await reopen();
  assert.deepEqual(await held.reviewNext(pin), { status: 'complete' });
  const done = await held.next();
  assert.equal(done.status, 'covered');
  assert.equal(done.actions, total);
  assert.equal(await reopen(), null);
  assert.equal(transcode.mock.callCount(), 1);
  return done;
}

test('a second Product recording needs fresh approval when the grant no longer covers the earlier annual term', async t => {
  const setup = await studio(t);
  const { host, broadcast, silent } = setup;
  const { state } = host;
  const annual = await annualRecording(t, setup);
  const before = await host.writer().portfolio();
  const earlier = new Set(state.blocks.keys());
  const cover = before.plan.sources.find(source => source.kind === 'cover');
  assert.equal(before.tracks[0].receipts, annual.receipts);
  assert.equal(before.tracks[0].until, termEnd(before.tracks[0].start, 12));

  const second = await hold(t, setup, 6, 2);
  const { reviewed, additions, total, prompt, pin, reopen } = second;
  assert.equal(second.cover.root, cover.root);
  assert.ok(cover.blocks.length > 0);
  assert.equal(second.count - additions.length, cover.blocks.length);
  assert.equal(reviewed.term.throughBlock, state.head + (annual.until - state.clock) / 6000);

  // Even a standalone six-month publication paying for its own cover
  // would fit. Only the combined forecast is one transaction short.
  const six = renewalCycles(state.clock, 6, state.retention).cycles;
  const year = renewalCycles(state.clock, 12, state.retention).cycles;
  const required = cap.maxBlocks + total + (year - 1) * (earlier.size + additions.length);
  assert.equal(reviewed.term.operations, required);
  assert.equal(reviewed.term.afterEarlierReviews, (year - six) * additions.length);
  const short = { ...state.grant, remainingTransactions: required - 1 };
  assert.ok(short.remainingTransactions >= cap.maxBlocks + (six + 1) * second.count);
  const { nonce, chain, signed } = state;
  const blocked = await prompt('store', 'approve', {
    afterSign() {
      state.head++;
      state.clock += 6000;
      state.grant = { ...short };
    }
  });
  assert.deepEqual(blocked, { status: 'blocked', reasons: ['term-operations'] });
  assert.equal(state.signed, signed + 1);
  assert.equal(broadcast.mock.callCount(), 0);
  assert.equal(state.actions.length, annual.actions);
  assert.equal(state.receipts.size, annual.actions);
  assert.equal(state.nonce, nonce);
  assert.equal(state.chain, chain);
  assert.deepEqual(state.grant, short);
  const waiting = await reopen();
  assert.equal(waiting.pending, false);
  assert.equal(waiting.completed, 0);
  assert.deepEqual(await waiting.reviewNext(pin), blocked);
  const { observe, finalizedHead } = host.port;
  const watch = () => watchRecordings(setup.root, host.who, cap, { observe, finalizedHead }, () => state.clock);
  const paused = await watch();
  assert.equal(paused.coverage, 'partial');
  assert.deepEqual(paused.pending, { kind: 'publish', reconciling: false });
  assert.equal(paused.nextReviewAt, annual.until);
  assert.equal(paused.blocks.active, earlier.size);

  state.head++;
  state.clock += 6000;
  state.grant.remainingTransactions++;
  const restored = structuredClone(state.grant);
  const ready = await reopen();
  assert.deepEqual(await ready.next(), { status: 'review-required' });
  assert.equal(state.signed, signed + 1);
  const done = await complete(setup, second);
  const bytes = additions.reduce((sum, { block }) => sum + BigInt(block.bytes.length), 0n);
  assert.equal(state.signed, signed + 1 + total);
  assert.equal(broadcast.mock.callCount(), total);
  assert.equal(silent.mock.callCount(), 0);
  assert.equal(state.receipts.size, annual.actions + total);
  assert.equal(state.nonce, nonce + total);
  assert.equal(state.grant.remainingTransactions, restored.remainingTransactions - total);
  assert.equal(BigInt(state.grant.remainingStoreBytes), BigInt(restored.remainingStoreBytes) - bytes);
  assert.equal(BigInt(state.grant.remainingRenewBytes), BigInt(restored.remainingRenewBytes) - bytes);
  assert.equal(state.chain, chain - bytes);
  assert.ok(state.actions.slice(annual.actions).every(({ cid }) => !earlier.has(cid)));
  assert.equal(new Set(state.actions.map(({ op, cid }) => op + cid)).size, annual.actions + total);
  assert.equal((await second.prepare.pending()).ticket, second.ticket);
  const portfolio = await host.writer().portfolio();
  assert.equal(portfolio.tracks.length, 2);
  assert.deepEqual(portfolio.tracks[0], before.tracks[0]);
  assert.equal(portfolio.tracks[1].receipts, done.receipts);
  assert.equal(portfolio.tracks[1].until, termEnd(state.clock, 6));
  assert.equal(portfolio.prepaid, earlier.size + additions.length);
  assert.equal(portfolio.uncovered, 0);
  const covered = await watch();
  assert.equal(covered.coverage, 'complete');
  assert.equal(covered.nextReviewAt, done.until);
  assert.equal(covered.blocks.shared, cover.blocks.length);
  assert.equal(covered.blocks.active, portfolio.prepaid);
  assert.equal(covered.funding.sufficient, true);
});
