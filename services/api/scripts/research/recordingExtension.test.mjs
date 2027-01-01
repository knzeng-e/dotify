import assert from 'node:assert/strict';
import { watchRecordings } from '../../src/services/artistPublication/watch.ts';
import { test } from 'node:test';
import { writeFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artistHost, at, cap, makeDraft, start } from './recordingFixture.mjs';
import { termEnd } from '../../src/services/artistConservation.ts';
import { configuration } from '../../src/services/artistPublication/ledger.ts';
import { fingerprint } from '../../src/services/artistPublication/recording.ts';

const day = 86_400_000;
const six = { kind: 'publish', months: 6 };
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-review-period-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const h = artistHost(dir);
  await h.init();
  const { draft } = await makeDraft(dir, h.who);
  const { state } = h;
  state.retention = 201600;
  const w = h.writer();
  const p = await w.review(draft, six);
  assert.ok((await w.review(draft, six, p.consent)).held);
  for (let i = 0; i < p.stores + p.prepayments; i++) assert.equal((await w.next(draft)).status, 'confirmed');
  const end = await w.next(draft);
  assert.equal(end.status, 'covered');
  const { directory } = configuration(dir, h.who, cap);
  const journal = async (file = 'recordings') => JSON.parse(await readFile(join(directory, file + '.json'), 'utf8'));
  const advance = to => {
    while (state.clock + 6000 * (state.retention + 1) <= to) {
      h.cycle();
      state.clock += 6000 * (state.retention + 1);
    }
    state.clock = to;
  };
  return { ...h, dir, draft, w, advance, journal, end, content: draft.scope.contentHash };
}

test('the last 30 days permit one reviewed extension without storing, signing or moving receipts', async t => {
  const { state, w, writer, advance, content, end, journal, port, dir, who } = await setup(t);
  advance(end.until - 30 * day - 1);
  assert.ok((await w.extend(content, 12)).reasons.includes('review-too-early'));
  advance(end.until - 30 * day);
  const before = structuredClone(state.grant);
  const { signed } = state;
  const q = await w.extend(content, 12);
  assert.equal(q.updated, false);
  assert.equal(q.from, end.until);
  assert.equal(q.until, termEnd(end.until, 12));
  assert.equal(q.stores + q.prepayments + q.stops, 0);
  assert.ok(q.term.laterOperations > 0);
  assert.deepEqual(q.reasons, []);
  await assert.rejects(w.extend(content, 6, q), /extension changed/);
  const accepted = await writer().extend(content, 12, q);
  assert.equal(accepted.updated, true);
  assert.equal((await writer().extend(content, 12, q)).updated, false);
  const {
    tracks: [track]
  } = await writer().portfolio();
  assert.equal(track.start, start);
  assert.equal(track.until, q.until);
  assert.equal(track.receipts, end.receipts);
  assert.equal((await journal()).tracks[0].lastReview, q.consent);
  assert.equal(fingerprint(await journal(q.consent)), q.consent);
  assert.equal(state.signed, signed);
  assert.equal(state.actions.length, end.actions);
  assert.deepEqual(state.grant, before);
  const watch = () => watchRecordings(dir, who, cap, port, () => state.clock);
  const report = await watch();
  assert.equal(report.nextReviewAt, q.until);
  assert.equal(report.tracks[0].months, 12);
  assert.equal(report.reviewsDue, 0);
  const decision = await journal(q.consent);
  // A stale or edited decision cannot make a date look approved.
  await writeFile(join(configuration(dir, who, cap).directory, q.consent + '.json'), JSON.stringify({ ...decision, until: end.until }));
  await assert.rejects(watch(), /unavailable/);
  await assert.rejects(w.portfolio());
});

test('extension requires fresh consent, an unchanged registered owner and a healthy funded portfolio', async t => {
  const { state, w, port, writer, advance, content, end, journal } = await setup(t);
  advance(end.until - 7 * day);
  const q = await w.extend(content, 6);
  const original = state.grant.remainingTransactions;
  state.grant.remainingTransactions = q.term.operations - 1;
  const blocked = await w.extend(content, 6, q);
  assert.equal(blocked.updated, false);
  assert.deepEqual(blocked.reasons, ['term-operations']);
  state.grant.remainingTransactions = original;
  const part = state.blocks.values().next().value;
  part.registration.own = false;
  assert.ok((await w.extend(content, 6, q)).reasons.includes('check-renewals'));
  part.registration.own = true;
  const mismatch = writer({ ...port, finalizedHead: async () => at(state.head + 1) });
  await assert.rejects(mismatch.extend(content, 6, q), /latest quota/);
  const wrong = writer({ ...port, registered: async () => ({ ...state.registered, runtime: '0x' + 'fb'.repeat(20) }) });
  await assert.rejects(wrong.extend(content, 6, q), /changed/);
  state.clock += 600_000;
  await assert.rejects(w.extend(content, 6, q), /period again/);
  const fresh = await w.extend(content, 6);
  const delayed = writer({
    ...port,
    finalizedHead: async () => {
      state.clock += 600_000;
      return at(state.head);
    }
  });
  await assert.rejects(delayed.extend(content, 6, fresh), /period again/);
  const data = await journal();
  assert.equal(data.tracks[0].lastReview, undefined);
  assert.equal(data.tracks[0].until, end.until);
  assert.equal(state.actions.length, end.actions);
});

test('a late decision starts from a new review, with no promise for the intervening days', async t => {
  const { state, w, advance, content, end } = await setup(t);
  advance(end.until - 1);
  const q = await w.extend(content, 6);
  state.clock++;
  await assert.rejects(w.extend(content, 6, q), /period again/);
  advance(end.until + day);
  assert.ok((await w.portfolio()).tracks[0].reviewDue);
  const late = await w.extend(content, 6);
  assert.equal(late.from, state.clock);
  assert.equal(late.until, termEnd(state.clock, 6));
  assert.ok((await w.extend(content, 6, late)).updated);
  assert.equal((await w.portfolio()).tracks[0].reviewDue, false);
  assert.equal(state.actions.length, end.actions);
});
