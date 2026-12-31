import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { artistHost, cap, makeDraft } from './recordingFixture.mjs';
import { parts } from '../../src/services/artistPublication/admission.ts';

const publish = { kind: 'publish', months: 6 };
async function retainedLastPart(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-schedule-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const host = artistHost(dir);
  await host.init();
  const { draft } = await makeDraft(dir, host.who);
  const items = parts(draft);
  const { cid } = items.at(-1);
  // Every earlier part still needs a store followed by a prepayment.
  const offset = (items.length - 1) * 2;
  assert.ok(offset > 0);
  const expiresAt = host.state.head + cap.minimumLifetimeBlocks + offset;
  const retained = { data: draft.block(cid).bytes, expiresAt, registration: null };
  host.state.blocks.set(cid, retained);
  return { ...host, w: host.writer(), draft, cid, retained, offset, expiresAt };
}

test('a retained last part must still have the minimum lifetime when its enable reaches the front', async t => {
  const { w, state, draft, cid, retained, offset, expiresAt } = await retainedLastPart(t);
  for (const expiry of [state.head + cap.minimumLifetimeBlocks, expiresAt - 1]) {
    retained.expiresAt = expiry;
    const preview = await w.review(draft, publish);
    assert.deepEqual(preview.reasons, ['retention-ending']);
    assert.equal((await w.review(draft, publish, preview.consent)).held, false);
  }
  assert.equal(state.signed, 0);
  assert.equal(state.actions.length, 0);

  retained.expiresAt = expiresAt;
  const preview = await w.review(draft, publish);
  assert.deepEqual(preview.reasons, []);
  assert.equal(preview.stores + preview.prepayments, offset + 1);
  assert.ok((await w.review(draft, publish, preview.consent)).held);
  for (let i = 0; i < offset; i++) assert.equal((await w.next(draft)).completed, i + 1);
  assert.equal(retained.expiresAt - state.head, cap.minimumLifetimeBlocks);
  const remaining = await w.resume(draft);
  assert.deepEqual(remaining.reasons, []);
  assert.equal(remaining.completed, offset);
  assert.equal((await w.next(draft)).completed, offset + 1);
  assert.equal((await w.next(draft)).status, 'covered');
  assert.deepEqual(
    state.actions.filter(action => action.cid === cid),
    [{ cid, op: 'enable' }]
  );
  assert.equal(state.signed, offset + 1);
  assert.equal(state.actions.length, offset + 1);
});

test('one extra finalized block during approval blocks the first send, later prompts and renewed consent', async t => {
  const { w, writer, port, state, draft } = await retainedLastPart(t);
  const preview = await w.review(draft, publish);
  assert.ok((await w.review(draft, publish, preview.consent)).held);
  const delayed = writer({
    ...port,
    wallet: async request => {
      const signed = await port.wallet(request);
      state.head++;
      return signed;
    }
  });
  const blocked = { status: 'blocked', reasons: ['position-changed'] };
  assert.deepEqual(await delayed.next(draft), blocked);
  assert.deepEqual(await w.next(draft), blocked);
  const review = await w.resume(draft);
  assert.deepEqual(review.reasons, blocked.reasons);
  assert.equal(review.completed, 0);
  assert.equal(review.reconciling, false);
  await assert.rejects(w.resume(draft, review.consent), /review/);
  assert.equal(state.signed, 1);
  assert.equal(state.actions.length, 0);
  await w.release(draft);
});
