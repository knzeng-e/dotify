// A disposable artist chooses a recording. The Product SDK, Host wire codecs,
// media preparation, approval checks and durable writer are real. The device,
// authority, network and finality archive below are in-process fixtures.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AccountId, decAnyMetadata, unifyMetadata } from '@polkadot-api/substrate-bindings';
import { withProductSigner } from '../../../../web/scripts/research/recordingHostFixture.mjs';
import { recordingApproval } from '../../../../web/src/features/artist-studio/recordingSignature.ts';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { bulletinHex } from '../../src/services/bulletinReceipt.ts';
import { artistHost, at, makeDraft, metadata, wire } from './recordingFixture.mjs';

test('a held artist recording survives a Product refusal, late reply and missing acknowledgement without duplicating a charge', async t => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected transport'));
  const dir = await mkdtemp(join(tmpdir(), 'dotify-host-journal-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir);
  const { port, who, state } = host;
  await host.init();
  const { draft, key } = await makeDraft(dir, who);
  t.after(() => key.fill(0));
  const choice = { kind: 'publish', months: 6 };
  const proposal = await host.writer().review(draft, choice);
  assert.deepEqual(proposal.reasons, []);
  assert.equal((await host.writer().review(draft, choice, proposal.consent)).held, true);
  t.mock.method(Date, 'now', () => state.clock);

  // Select the bytes and limits from the artist's prepared file and approved
  // account, before receiving any request from the writer.
  const { cid, bytes } = parts(draft)[0];
  const { account, genesis } = who;
  const { nonce, head } = state;
  const grant = structuredClone(state.grant);
  const extensions = unifyMetadata(decAnyMetadata(metadata)).extrinsic.signedExtensions[0].map(e => e.identifier);
  const broadcast = t.mock.fn(port.broadcast);
  async function prompt(op, outcome) {
    const point = { nonce: state.nonce, head: state.head, blockHash: at(state.head) };
    const review = { account, genesis, cid, bytes, op, ...point, expiresAt: state.clock + 60_000 };
    const expected = wire.request(account, point, { op, cid }, draft.block(cid));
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
      const signed = await port.wallet(expected);
      if (outcome === 'left') visit.abort();
      return bulletinHex(signed);
    };
    return withProductSigner(AccountId(42).enc(account), device, getSigner => {
      const session = visit.signal;
      const wallet = recordingApproval(review, { metadata, getSigner, signal: session, current: () => !session.aborted });
      return host.writer({ ...port, session, wallet, broadcast }).next(draft);
    });
  }
  for (const [outcome, status] of [
    ['Rejected', 'declined'],
    ['PermissionDenied', 'unavailable'],
    ['left', 'unavailable']
  ]) {
    assert.equal((await prompt('store', outcome)).status, status);
    const reopened = await host.writer().resume(draft);
    assert.equal(reopened.completed, 0);
    assert.equal(reopened.reconciling, false);
    assert.equal(broadcast.mock.callCount(), 0);
    assert.deepEqual(state.grant, grant);
    assert.equal(state.nonce, nonce);
  }
  assert.equal(state.signed, 1, 'Only the discarded late reply was signed');
  state.disconnect = true;
  assert.equal((await prompt('store', 'approve')).status, 'reconcile');
  assert.equal((await host.writer().resume(draft)).reconciling, true);
  assert.deepEqual(state.actions, [{ op: 'store', cid }]);
  assert.equal(state.head, head + 1);
  assert.equal(state.nonce, nonce + 1);
  assert.equal(state.grant.remainingTransactions, grant.remainingTransactions - 1);
  assert.equal(BigInt(state.grant.remainingStoreBytes), BigInt(grant.remainingStoreBytes) - BigInt(bytes));
  const charged = structuredClone(state.grant);

  // Reopen twice with the signing device disconnected. Only finality and
  // exact readback can advance the saved store to the renewal step.
  state.disconnect = false;
  const silent = { ...port, wallet: () => assert.fail('Unexpected second prompt'), broadcast };
  assert.equal((await host.writer({ ...silent, finalized: async () => null }).next(draft)).status, 'reconcile');
  assert.equal((await host.writer(silent).next(draft)).completed, 1);
  assert.equal((await host.writer().resume(draft)).reconciling, false);
  assert.equal(broadcast.mock.callCount(), 1);
  assert.equal(state.signed, 2);
  assert.deepEqual(state.grant, charged);

  assert.equal((await prompt('enable', 'approve')).completed, 2);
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
});
