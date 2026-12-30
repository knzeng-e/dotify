// No such capability is assumed to exist on a real Product Host. Exercise
// the limits a future recording approval would need, on synthetic data only.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { artistHost, at, cap, makeDraft, start, sum, wire } from './recordingFixture.mjs';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { termEnd } from '../../src/services/artistConservation.ts';

const day = 86400000;
const date = time => new Date(time).toISOString().slice(0, 10);
const publish = { kind: 'publish', months: 6 };

// Restrict this fixture to a first upload or its exact continuation. Keep
// both the approved list and the signer in the disposable Host process.
// No wallet, dynamic call or real network can be supplied by an operator.
const exercised = new Set();
async function sampleApproval(host, draft, consent) {
  const { state, port, who } = host;
  const items = parts(draft);
  const program = items.flatMap(({ cid }) => [
    { cid, op: 'store' },
    { cid, op: 'enable' }
  ]);
  assert.ok(consent.held || (Number.isSafeInteger(consent.completed) && !consent.reconciling));
  assert.equal(consent.shared ?? 0, 0);
  assert.deepEqual(consent.reasons, []);
  const begin = consent.completed ?? 0;
  let cursor = begin;
  const remaining = program.slice(cursor);
  assert.equal(remaining.filter(s => s.op === 'store').length, consent.stores);
  assert.equal(remaining.filter(s => s.op === 'enable').length, consent.prepayments);
  assert.equal(consent.operations, remaining.length + cap.maxBlocks);
  const journal = await host.writer().resume(draft);
  assert.ok(!journal.reconciling && journal.completed === begin && journal.operations === consent.operations);
  assert.ok(journal.storeBytes === consent.storeBytes && journal.renewBytes === consent.renewBytes);
  assert.ok(!exercised.has(consent.consent), 'Decision already exercised');
  exercised.add(consent.consent);
  const approvedAt = journal.expires - day;
  const stop = new AbortController();
  const valid = () => {
    stop.signal.throwIfAborted();
    assert.ok(state.clock >= approvedAt && state.clock < approvedAt + day && state.retention === consent.retention, 'Approval expired');
    assert.ok(isDeepStrictEqual(state.registered, who) && cursor < program.length, 'Outside the approved recording');
  };
  let busy = false;
  let permitted;
  const scoped = {
    ...port,
    session: stop.signal,
    wallet: async input => {
      valid();
      assert.ok(!busy, 'A call is already in progress');
      const step = program[cursor];
      const point = { head: state.head, nonce: state.nonce, blockHash: at(state.head) };
      const request = wire.request(who.account, point, step, draft.block(step.cid));
      assert.ok(isDeepStrictEqual(request, input), 'Outside the approved recording');
      busy = true;
      const signed = await port.wallet(request);
      valid();
      permitted = wire.checkSigned(request, signed);
      return signed;
    },
    broadcast: async body => {
      valid();
      const step = program[cursor];
      const request = wire.request(who.account, { head: state.head, nonce: state.nonce, blockHash: at(state.head) }, step, draft.block(step.cid));
      assert.ok(busy && permitted && wire.checkSigned(request, body) === permitted, 'Unapproved send');
      permitted = undefined;
      cursor++;
      try {
        await port.broadcast(body);
      } catch (error) {
        stop.abort();
        throw error;
      } finally {
        busy = false;
      }
    }
  };
  return { port: scoped, run: () => host.writer(scoped).next(draft), revoke: () => stop.abort() };
}

test('replay one fictional consent per recording and require a new decision after an uncertain send and expiry', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-studio-consent-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir);
  await host.init();
  const { draft } = await makeDraft(dir, host.who);
  const items = parts(draft);
  const preview = await host.writer().review(draft, publish);
  assert.equal(preview.stores, items.length);
  assert.equal(preview.prepayments, items.length);
  assert.equal(preview.storeBytes, String(sum(items)));
  assert.equal(preview.renewBytes, String(cap.maxBytes + sum(items)));
  assert.equal(host.state.signed, 0);
  const accepted = await host.writer().review(draft, publish, preview.consent);
  const initial = await sampleApproval(host, draft, accepted);
  const point = { head: host.state.head, nonce: host.state.nonce, blockHash: at(host.state.head) };
  const cid = items[0].cid;
  const request = wire.request(host.who.account, point, { cid, op: 'store' }, draft.block(cid));
  for (const changed of [
    { ...request, account: cap.serviceAccounts[0] },
    { ...request, nonce: 0 },
    { ...request, op: 'enable' },
    { ...request, cid: items[1].cid },
    { ...request, call: request.call.slice(1) }
  ]) {
    await assert.rejects(initial.port.wallet(changed), /Outside/);
  }
  assert.equal(host.state.signed, 0);
  assert.equal((await initial.run()).completed, 1);
  await assert.rejects(initial.port.wallet(request), /Outside/);
  host.state.disconnect = true;
  assert.equal((await initial.run()).status, 'reconcile');
  host.state.disconnect = false;
  await assert.rejects(initial.run(), /aborted/);
  host.state.clock += day;
  const progress = await host.writer().resume(draft);
  assert.equal(progress.completed, 1);
  assert.equal(progress.reconciling, true);
  await assert.rejects(host.writer().resume(draft, progress.consent), /Reconcile/);
  const readOnly = { ...host.port, wallet: () => assert.fail('Unexpected prompt'), broadcast: () => assert.fail('Unexpected send') };
  for (let i = 0; i < 2; ++i) {
    const unavailable = host.writer({ ...readOnly, finalized: async () => null });
    assert.equal((await unavailable.next(draft)).status, 'reconcile');
  }
  assert.equal(host.state.signed, 2);
  assert.equal(host.state.actions.length, 2);
  assert.equal((await host.writer(readOnly).next(draft)).completed, 2);
  assert.equal((await host.writer(readOnly).next(draft)).status, 'review-expired');
  const review = await host.writer(readOnly).resume(draft);
  assert.equal(review.stores, items.length - 1);
  assert.equal(review.prepayments, items.length - 1);
  assert.equal(review.reconciling, false);
  assert.equal(host.state.actions.length, 2);
  assert.equal((await host.writer(readOnly).resume(draft)).consent, review.consent);
  await assert.rejects(host.writer().resume(draft, preview.consent));
  const resumed = await host.writer().resume(draft, review.consent);
  const next = await sampleApproval(host, draft, resumed);
  for (let i = 2; i < items.length * 2; ++i) assert.equal((await next.run()).completed, i + 1);
  const result = await next.run();
  assert.equal(result.status, 'covered');
  assert.equal(result.until, termEnd(start + day, 6));
  assert.equal(host.state.signed, items.length * 2);
  assert.equal(new Set(host.state.actions.map(x => x.op + x.cid)).size, host.state.signed);
  await assert.rejects(next.port.wallet(request), /Outside/);
  t.diagnostic(
    'Studio sample ' +
      JSON.stringify({
        stores: preview.stores,
        prepayments: preview.prepayments,
        storeBytes: Number(preview.storeBytes),
        reserveBlocks: cap.maxBlocks,
        reserveBytes: cap.maxBytes,
        operations: preview.operations,
        start: date(start),
        sixMonths: date(termEnd(start, 6)),
        year: date(termEnd(start, 12)),
        laterSixMonths: date(result.until),
        laterYear: date(termEnd(start + day, 12))
      })
  );
});

test('one recording approval can be withdrawn before the first send and cannot outlive its deadline', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-studio-stop-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = artistHost(dir);
  await h.init();
  const { draft } = await makeDraft(dir, h.who);
  const reviewed = await h.writer().review(draft, publish);
  const accepted = await h.writer().review(draft, publish, reviewed.consent);
  const control = await sampleApproval(h, draft, accepted);
  const first = parts(draft)[0].cid;
  const request = wire.request(
    h.who.account,
    { head: h.state.head, nonce: h.state.nonce, blockHash: at(h.state.head) },
    { cid: first, op: 'store' },
    draft.block(first)
  );
  const signed = await control.port.wallet(request);
  await assert.rejects(control.port.wallet(request), /already in progress/);
  control.revoke();
  await assert.rejects(control.port.broadcast(signed), /aborted/);
  await assert.rejects(control.run(), /aborted/);
  assert.equal(h.state.actions.length, 0);
  await assert.rejects(sampleApproval(h, draft, accepted), /already exercised/);
  const updated = await h.writer().resume(draft);
  const newChoice = await h.writer().resume(draft, updated.consent);
  const renewed = await sampleApproval(h, draft, newChoice);
  h.state.clock += day;
  await assert.rejects(renewed.port.wallet(request), /expired/);
  assert.equal(h.state.actions.length, 0);
});
