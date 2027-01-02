// One private preparation, several visits to an in-memory Product Host.
// Only the device fixture can reach the disposable artist's signer.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { AccountId, decAnyMetadata, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { withProductSigner } from '../../../../web/scripts/research/recordingHostFixture.mjs';
import { recordingApproval } from '../../../../web/src/features/artist-studio/recordingSignature.ts';
import { readDraft } from '../../src/services/artistPublication/draftFiles.ts';
import { artistPreparation } from '../../src/services/artistPublication/draftPreparation.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { buildBulletinMediaGraph } from '../../src/services/bulletinGraph.ts';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { initializeStreamingNonceLedger } from '../../src/services/streamingNonces.ts';
import { transcodeStreamingAudio } from '../../src/services/streamingTranscoder.ts';
import { artistHost, at, cap, metadata, recordingInput, wire } from './recordingFixture.mjs';

for (const months of [6, 12]) {
  test(`Product return for ${months} months checks the lost receipt before separate renewal and withdrawal decisions`, t => visitArtist(t, months));
}

async function visitArtist(t, months) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected transport'));
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-held-host-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = artistHost(root);
  const { who, state } = host;
  const { wallet: sign, ...port } = host.port;
  await host.init();
  const nonceDirectory = join(root, 'nonces');
  await initializeStreamingNonceLedger(nonceDirectory);
  const key = randomBytes(32);
  t.after(() => key.fill(0));
  const custody = { nonceDirectory, deriveKey: () => Buffer.from(key) };
  const transcode = t.mock.fn((master, signal) => transcodeStreamingAudio({ master, signal, ffmpegPath: process.env.DOTIFY_TEST_FFMPEG }));
  const { session, registered, observe, finalizedHead } = port;
  const prepare = artistPreparation(root, who, cap, { ...custody, transcode, session, registered, observe, finalizedHead }, () => state.clock);
  const { ticket } = await prepare.stage(await recordingInput(who));
  const offer = await prepare.select(ticket, months);
  assert.equal(offer.status, 'offered');
  const pin = offer.reference();
  assert.deepEqual(await offer.decide('hold'), { status: 'held' });
  const reviewed = months === 6 ? offer.review.six : offer.review.year;
  const total = reviewed.stores + reviewed.prepayments;
  assert.equal(state.signed, 0);

  // Derive the expected first call from custody independently of the writer.
  const { files } = await readDraft(configuration(root, who, cap).directory, ticket, session);
  const [block] = (await buildBulletinMediaGraph(files.audio, session)).blocks;
  const { cid } = block;
  const bytes = block.bytes.length;
  const { account, genesis } = who;
  const { nonce, head } = state;
  const grant = structuredClone(state.grant);
  const extensions = unifyMetadata(decAnyMetadata(metadata)).extrinsic.signedExtensions[0].map(e => e.identifier);
  t.mock.method(Date, 'now', () => state.clock);
  const broadcast = t.mock.fn(port.broadcast);
  const silent = t.mock.fn(() => assert.fail('Unexpected prompt during recovery'));
  const reopen = overrides => host.writer({ ...port, broadcast, forReview: silent, ...overrides }).reopenPreparation(custody);
  const requests = t.mock.method(wire, 'request');

  async function prompt(op, outcome) {
    const expiresAt = state.clock + 60_000;
    const completed = op === 'enable' ? 1 : 0;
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
      assert.deepEqual(step, { status: 'offered', op, asset: 'audio', bytes, months, completed, total: op === 'disable' ? 1 : total, expiresAt });
      assert.equal(forReview.mock.callCount(), 0);
      const result = await approve();
      assert.equal(forReview.mock.callCount(), 1);
      if (outcome === 'left') await assert.rejects(held.reviewNext(pin), /handoff unavailable/);
      return result;
    });
  }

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
