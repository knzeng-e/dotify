import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { artistHost, cap, makeDraft, start, sum } from './recordingFixture.mjs';
import { parts } from '../../src/services/artistPublication/admission.ts';
import { projectTerm } from '../../src/services/artistPublication/termBudget.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { termEnd, renewalCycles } from '../../src/services/artistConservation.ts';

const six = { kind: 'publish', months: 6 };
const year = { kind: 'publish', months: 12 };

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-allowance-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const a = artistHost(dir);
  await a.init();
  const { draft } = await makeDraft(dir, a.who);
  return { ...a, draft, w: a.writer(), path: join(configuration(dir, a.who, cap).directory, 'recordings.json') };
}

test('the same opening allowance can admit six months and deny a year for three independent reasons', async t => {
  const { state, draft, w } = await fixture(t);
  const items = parts(draft);
  const shorter = await w.review(draft, six);
  const longer = await w.review(draft, year);
  assert.deepEqual(shorter.reasons, []);
  assert.deepEqual(longer.reasons, []);
  for (const summary of [shorter, longer]) {
    const { cycles, until } = renewalCycles(start, summary.months, state.retention);
    assert.equal(summary.operations, cap.maxBlocks + 2 * items.length);
    assert.equal(summary.term.throughBlock, state.head + (until - start) / 6000 + items.length * 2);
    assert.equal(summary.term.laterOperations, (cycles - 1) * items.length);
    assert.equal(summary.term.laterRenewBytes, String((cycles - 1) * sum(items)));
    assert.equal(summary.term.operations, (cycles + 1) * items.length + cap.maxBlocks);
    assert.equal(summary.term.renewBytes, String(cap.maxBytes + cycles * sum(items)));
    assert.equal(summary.term.afterEarlierReviews, 0);
  }
  assert.notEqual(shorter.consent, longer.consent);
  const enough = structuredClone(state.grant);
  for (const [key, value, reason] of [
    ['remainingTransactions', shorter.term.operations, 'term-operations'],
    ['remainingRenewBytes', shorter.term.renewBytes, 'term-renew-bytes'],
    ['expiresAt', shorter.term.throughBlock + 1, 'term-grant-ending']
  ]) {
    state.grant = { ...enough, [key]: value };
    assert.deepEqual((await w.review(draft, six)).reasons, []);
    const denied = await w.review(draft, year, longer.consent);
    assert.deepEqual(denied.reasons, [reason]);
    assert.equal(denied.held, false);
  }
  // The current chain ceiling concerns concurrent space. It does not need
  // to fit a sum of the same block over thousands of future cycles.
  state.grant.expiresAt = shorter.term.throughBlock;
  assert.deepEqual((await w.review(draft, six)).reasons, ['term-grant-ending']);
  state.grant.expiresAt++;
  state.chain = BigInt(shorter.renewBytes);
  assert.ok(state.chain < BigInt(shorter.term.renewBytes));
  assert.equal((await w.review(draft, six, shorter.consent)).held, true);
  assert.equal(state.signed, 0);
  assert.equal(state.actions.length, 0);
});

test('one shared cover, earlier terms continuing and a spent prepayment each have a separate effect', () => {
  const retained = (cid, bytes, paid) => ({ cid, bytes, registration: { own: true, recurring: true, paid }, expiresAt: 205 });
  const upcoming = { cid: 'fresh', bytes: 5, registration: null, expiresAt: null };
  const cover = retained('cover', 2, true);
  const previous = retained('earlier', 3, false);
  const view = { head: 5, retention: 200, blocks: [cover, upcoming, previous] };
  const earlier = { until: termEnd(start, 6), sources: [{ blocks: [cover, previous] }] };
  const years = renewalCycles(start, 12, 200).cycles;
  const halves = renewalCycles(start, 6, 200).cycles;
  const projection = projectTerm(view, [earlier], [cover, upcoming], 12, start);
  assert.equal(projection.operations, 3 * years - 2);
  assert.equal(projection.bytes, String(10 * years - 7));
  assert.equal(projection.continuing, years - halves);
  // Reaching the review date does not cancel the old registration.
  const overdue = projectTerm(view, [{ ...earlier, until: start - 1 }], [cover, upcoming], 12, start);
  assert.equal(overdue.continuing, years);
  assert.equal(overdue.operations, projection.operations);
  const annual = { ...earlier, until: termEnd(start, 12) };
  const reversed = projectTerm(view, [annual], [cover, upcoming], 6, start);
  assert.equal(reversed.operations, projection.operations);
  assert.equal(reversed.continuing, years - halves);
  assert.throws(() => projectTerm({ ...view, blocks: [previous, upcoming, upcoming] }, [annual], [cover, upcoming], 6, start));
});

test('a later grant reduction during wallet approval stops broadcast and cannot be bypassed by resume', async t => {
  const { state, port, writer, w, draft } = await fixture(t);
  const p = await w.review(draft, six);
  assert.ok((await w.review(draft, six, p.consent)).held);
  const altered = writer({
    ...port,
    wallet: async request => {
      const result = await port.wallet(request);
      state.grant.remainingTransactions = p.term.operations - 1;
      return result;
    }
  });
  assert.deepEqual(await altered.next(draft), { status: 'blocked', reasons: ['term-operations'] });
  const blocked = await w.resume(draft);
  assert.deepEqual(blocked.reasons, ['term-operations']);
  await assert.rejects(w.resume(draft, blocked.consent), /review/);
  assert.equal(state.signed, 1);
  assert.equal(state.actions.length, 0);
  state.grant.remainingTransactions++;
  assert.equal((await w.next(draft)).status, 'confirmed');
  assert.equal(state.actions.length, 1);
  assert.deepEqual((await w.resume(draft)).reasons, []);
});

test('a December 30 review reserves every call before the exact thirteenth window', async t => {
  const { state, draft, w } = await fixture(t);
  state.clock = Date.UTC(2026, 11, 30);
  state.retention = 201600;
  const p = await w.review(draft, six);
  const n = parts(draft).length;
  const span = (termEnd(state.clock, 6) - state.clock) / 6000;
  assert.equal(span, state.retention * 13);
  assert.equal(p.term.throughBlock, state.head + span + 2 * n);
  assert.equal(p.term.laterOperations, 12 * n);
  state.grant.expiresAt = state.head + span + 1;
  assert.deepEqual((await w.review(draft, six, p.consent)).reasons, ['term-grant-ending']);
  assert.equal(state.signed, 0);
  state.grant.expiresAt = p.term.throughBlock + 1;
  state.grant.remainingTransactions = p.term.operations;
  state.grant.remainingRenewBytes = p.term.renewBytes;
  assert.ok((await w.review(draft, six, p.consent)).held);
  for (let i = 0; i < 2 * n; i++) assert.equal((await w.next(draft)).status, 'confirmed');
  assert.equal((await w.next(draft)).status, 'covered');
  assert.equal(state.signed, 2 * n);
});

test('a slower setup reprices the first block and stops before another signature or broadcast', async t => {
  const { state, draft, w, port, writer } = await fixture(t);
  const p = await w.review(draft, six);
  await w.review(draft, six, p.consent);
  await w.next(draft);
  await w.next(draft);
  const delay = writer({
    ...port,
    wallet: async request => {
      const signature = await port.wallet(request);
      // The first renewal is still prepaid, but one more subsequent debit
      // now falls inside the six-month window.
      state.head += 760;
      return signature;
    }
  });
  const blocked = { status: 'blocked', reasons: ['term-review-required'] };
  assert.deepEqual(await delay.next(draft), blocked);
  assert.equal(state.actions.length, 2);
  assert.equal(state.signed, 3);
  assert.deepEqual(await w.next(draft), blocked);
  assert.equal(state.signed, 3);
  const newReview = await w.resume(draft);
  assert.ok(newReview.term.laterOperations > p.term.laterOperations);
  await w.resume(draft, newReview.consent);
  assert.equal((await w.next(draft)).status, 'confirmed');
  assert.equal(state.actions.length, 3);
});

test('a changed last part or interrupted sibling blocks spending and reapproval', async t => {
  const { state, draft, w } = await fixture(t);
  const p = await w.review(draft, six);
  await w.review(draft, six, p.consent);
  await w.next(draft);
  await w.next(draft);
  const elements = parts(draft);
  const last = elements.at(-1);
  const first = state.blocks.get(elements[0].cid);
  state.blocks.set(last.cid, { ...first, data: draft.block(last.cid).bytes });
  for (const issue of ['position-changed', 'registration-changed']) {
    if (issue === 'registration-changed') {
      state.blocks.delete(last.cid);
      first.registration = null;
    }
    assert.deepEqual(await w.next(draft), { status: 'blocked', reasons: [issue] });
    const latest = await w.resume(draft);
    assert.ok(latest.reasons.includes(issue));
    await assert.rejects(w.resume(draft, latest.consent), /review/);
    assert.equal(state.signed, 2);
    assert.equal(state.actions.length, 2);
  }
});

test('an earlier held review must accept the term budget, even with no send pending', async t => {
  const { draft, state, w, path } = await fixture(t);
  const p = await w.review(draft, six);
  await w.review(draft, six, p.consent);
  const before = JSON.parse(await readFile(path, 'utf8'));
  delete before.open.budget;
  await writeFile(path, JSON.stringify(before));
  assert.deepEqual(await w.next(draft), { status: 'blocked', reasons: ['term-review-required'] });
  assert.equal(state.signed, 0);
  const fresh = await w.resume(draft);
  assert.ok(fresh.term.operations > p.operations);
  await w.resume(draft, fresh.consent);
  assert.equal((await w.next(draft)).status, 'confirmed');
});

test('a fully signed draft stays pending if capacity drops before the final coverage check', async t => {
  const { draft, state, w, port, writer } = await fixture(t);
  const p = await w.review(draft, six);
  await w.review(draft, six, p.consent);
  const n = p.stores + p.prepayments;
  for (let i = 0; i < n; ++i) assert.equal((await w.next(draft)).status, 'confirmed');
  const current = await w.resume(draft);
  assert.equal(current.completed, n);
  assert.equal(current.term.laterOperations, p.term.laterOperations);
  const delayed = writer({
    ...port,
    observe: async plan => {
      const report = await port.observe(plan);
      state.head++;
      state.grant.remainingRenewBytes = (BigInt(current.term.renewBytes) - 1n).toString();
      return report;
    }
  });
  assert.equal((await delayed.next(draft)).status, 'review-changed');
  assert.equal((await w.resume(draft)).completed, n);
  assert.deepEqual(await w.next(draft), { status: 'blocked', reasons: ['term-renew-bytes'] });
  await assert.rejects(w.portfolio(), /withdraw/);
  state.grant.remainingRenewBytes = current.term.renewBytes;
  assert.equal((await w.next(draft)).status, 'covered');
  assert.equal(state.signed, n);
  assert.equal(state.actions.length, n);
});

test('a late February start covers the calendar term at nominal completion', async t => {
  const { state, draft, w } = await fixture(t);
  const dayBlocks = 14_400;
  const setup = 2 * parts(draft).length;
  state.clock = Date.UTC(2027, 1, 28, 23, 59, 58);
  state.grant.expiresAt = state.head + 181 * dayBlocks + setup + 1;
  const price = await w.review(draft, six);
  assert.deepEqual(price.reasons, ['term-grant-ending']);
  assert.equal(price.term.throughBlock, state.head + 184 * dayBlocks + setup);
  assert.equal((await w.review(draft, six, price.consent)).held, false);
  assert.equal(state.signed, 0);
  state.grant.expiresAt = price.term.throughBlock + 1;
  assert.ok((await w.review(draft, six, price.consent)).held);
  assert.equal((await w.next(draft)).status, 'confirmed');
  state.clock += 3000;
  assert.equal((await w.next(draft)).status, 'confirmed');
});

for (const stage of ['wallet', 'finalizedHead']) {
  test('a longer term during ' + stage + ' needs another decision before broadcast', async t => {
    const { state, draft, w, port, writer } = await fixture(t);
    state.clock = Date.UTC(2027, 1, 28, 23, 45);
    const earlier = await w.review(draft, six);
    assert.ok((await w.review(draft, six, earlier.consent)).held);
    const delayed = writer({
      ...port,
      [stage]: async (...args) => {
        const result = await port[stage](...args);
        // Still February. Even immediate responses now end in March.
        state.clock = Date.UTC(2027, 1, 28, 23, 59, 58);
        return result;
      }
    });
    const result = await delayed.next(draft);
    if (stage === 'wallet') assert.deepEqual(result, { status: 'blocked', reasons: ['term-review-required'] });
    else assert.equal(result.status, 'review-changed');
    assert.equal(state.signed, 1);
    assert.equal(state.actions.length, 0);
    const revised = await w.resume(draft);
    assert.equal(revised.reconciling, false);
    assert.ok(revised.term.operations > earlier.term.operations);
    await w.resume(draft, revised.consent);
    assert.equal((await w.next(draft)).status, 'confirmed');
    assert.equal(state.actions.length, 1);
  });
}

test('an earlier fixed term does not gain setup time, including on an overdue review', () => {
  const earlier = { cid: 'prior', bytes: 3, expiresAt: 7, registration: { paid: false } };
  const draft = { cid: 'current', bytes: 2, expiresAt: null, registration: null };
  const dayBlocks = 14400;
  const view = { head: 5, retention: 200, blocks: [earlier, draft] };
  const now = start + 60000;
  const previous = { until: now - 1, sources: [{ blocks: [earlier] }] };
  const program = [
    { op: 'store', index: 0 },
    { op: 'enable', index: 0 }
  ];
  const budget = projectTerm(view, [previous], [draft], 6, now, program);
  assert.equal(budget.continuing, Math.ceil((budget.span - 2) / view.retention));
  previous.until = termEnd(start, 12);
  const longer = projectTerm(view, [previous], [draft], 6, start, program);
  assert.equal(longer.span, 365 * dayBlocks);
});

test('a lost reply at the exact limit shows progress only until the paid store is reconciled', async t => {
  const { state, w, draft } = await fixture(t);
  const p = await w.review(draft, six);
  state.grant.remainingStoreBytes = p.storeBytes;
  state.grant.remainingRenewBytes = p.term.renewBytes;
  state.grant.remainingTransactions = p.term.operations;
  assert.ok((await w.review(draft, six, p.consent)).held);
  state.disconnect = true;
  assert.equal((await w.next(draft)).status, 'reconcile');
  state.disconnect = false;
  const pending = await w.resume(draft);
  assert.ok(pending.reconciling);
  assert.equal(pending.completed, 0);
  for (const field of ['reasons', 'consent', 'term', 'operations', 'storeBytes', 'renewBytes']) assert.ok(!(field in pending));
  await assert.rejects(w.resume(draft, p.consent), /Reconcile/);
  assert.equal((await w.next(draft)).status, 'confirmed');
  const q = await w.resume(draft);
  assert.deepEqual(q.reasons, []);
  assert.equal(q.stores, p.stores - 1);
  assert.equal(state.signed, 1);
});

test('a later six-month recording keeps the previous annual deadline even at the exact grant boundary', async t => {
  const { state, w, draft, who, path } = await fixture(t);
  const { draft: second } = await makeDraft(dirname(dirname(path)), who, 3);
  const annual = await w.review(draft, year);
  assert.ok((await w.review(draft, year, annual.consent)).held);
  for (let i = 0; i < annual.stores + annual.prepayments; i++) assert.equal((await w.next(draft)).status, 'confirmed');
  const end = await w.next(draft);
  assert.equal(end.status, 'covered');
  const offer = await w.review(second, six);
  assert.equal(offer.term.throughBlock, state.head + Math.ceil((end.until - state.clock) / 6000));
  state.grant.expiresAt = offer.term.throughBlock + 1;
  state.grant.remainingTransactions = offer.term.operations;
  state.grant.remainingRenewBytes = offer.term.renewBytes;
  // A nominal confirmation delay shortens the remaining time. It does
  // not change the artist's choice, the amount or the earlier date.
  state.clock += 6000;
  const held = await w.review(second, six, offer.consent);
  assert.ok(held.held);
  const actions = offer.stores + offer.prepayments;
  for (let i = 0; i < actions; i++) {
    assert.equal((await w.next(second)).status, 'confirmed');
    state.clock += 6000;
  }
  assert.equal((await w.next(second)).status, 'covered');
  assert.equal(state.signed, end.actions + actions);
  const portfolio = await w.portfolio();
  assert.equal(portfolio.tracks[0].until, end.until);
  assert.equal(portfolio.tracks[1].until, termEnd(state.clock, 6));
});
