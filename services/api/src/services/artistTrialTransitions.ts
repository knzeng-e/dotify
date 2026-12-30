import assert from 'node:assert/strict';
import { compactNumber } from '@polkadot-api/substrate-bindings';
import { z } from 'zod';
import { blockNumber, chainHash, trialDigest, type TrialItem, type TrialReceipt, type TrialReview } from './artistTrialRecord.js';
import type { TrialArchive } from './artistTrialRpc.js';
import { bulletinHex } from './bulletinReceipt.js';

export type Step = { height: number; item: TrialItem } & ({ kind: 'signed'; receipt: TrialReceipt } | { kind: 'prepaid' | 'recurring' });
export type Location = { height: number; index: number; paid: boolean | null };
type Counters = Awaited<ReturnType<TrialArchive['counters']>>;
const data = 'DataRenewal',
  store = 'TransactionStorage';
const row = z.object({
  hashing: z.object({ type: z.literal('Blake2b256') }),
  content_hash: chainHash,
  cid_codec: z.bigint(),
  size: blockNumber,
  extrinsic_index: blockNumber,
  meta: z.object({ type: z.enum(['Store', 'Renew']) })
});
const event = z.object({
  phase: z.object({ type: z.string(), value: z.unknown() }),
  event: z.object({ type: z.string(), value: z.object({ type: z.string(), value: z.unknown() }) })
});

export function schedule(review: TrialReview, period: number) {
  const {
    snapshot,
    graph,
    receipts,
    approved: { checkpoint }
  } = review;
  const steps: Step[] = receipts.map(receipt => ({ kind: 'signed', height: receipt.height, receipt, item: graph.find(x => x.hash === receipt.hash)! }));
  const cycles = checkpoint === 'registered' ? 0 : checkpoint === 'prepaid-delivered' ? 1 : 2;
  for (const { height, item } of steps.filter(step => step.kind === 'signed' && step.receipt.op === 'store')) {
    // The pinned runtime sweeps obsolete = n - (period + 1). The UI
    // conservatively stops using the block one height before the sweep.
    const delta = period + 1;
    assert.ok(receipts[9].height < height + period);
    for (let i = 1; i <= cycles; i++) {
      const due = blockNumber.parse(height + i * delta);
      assert.ok(due <= snapshot.head && (receipts.length === 10 || due < receipts[10].height));
      steps.push({ kind: i === 1 ? 'prepaid' : 'recurring', height: due, item });
    }
    assert.ok(snapshot.head < height + (cycles + 1) * delta - 1);
  }
  assert.equal(new Set(steps.map(s => s.height)).size, steps.length);
  if (receipts.length > 10) assert.ok(snapshot.head > receipts[receipts.length - 1].height);
  return steps.sort((a, b) => a.height - b.height);
}

export async function inspectLocation(api: TrialArchive, account: string, at: string, item: TrialItem, expected: Location | null) {
  const pos = await api.storage(at, store, 'TransactionByContentHash', item.hash);
  const reg = await api.storage(at, data, 'Renewals', item.hash);
  assert.deepEqual(reg, expected?.paid == null ? null : { account, paid: expected.paid, recurring: true });
  if (!expected) {
    assert.equal(pos, null);
    return null;
  }
  const { height, index } = expected;
  assert.deepEqual(pos, [height, index]);
  const rows = await api.storage(at, store, 'Transactions', height);
  assert.ok(Array.isArray(rows) && rows.length <= 4096);
  const info = row.parse(rows[index]);
  assert.equal(info.content_hash, item.hash);
  assert.equal(info.size, item.bytes.length);
  assert.equal(info.cid_codec, BigInt(item.cid.code));
  assert.equal(rows.filter(r => r?.content_hash === item.hash).length, 1);
  return info;
}

function debit(step: Step, before: Counters, after: Counters) {
  const op = step.kind === 'signed' ? step.receipt.op : step.kind;
  const size = BigInt(step.item.bytes.length);
  if (step.kind === 'signed') assert.equal(step.receipt.nonce, before.nonce);
  assert.deepEqual(after, {
    ...before,
    nonce: before.nonce + Number(step.kind === 'signed'),
    transactions_used: before.transactions_used + Number(op === 'store' || op === 'enable' || op === 'recurring'),
    bytes_used: before.bytes_used + (op === 'store' ? size : 0n),
    bytes_permanent_used: before.bytes_permanent_used + (op === 'enable' || op === 'recurring' ? size : 0n)
  });
}

function signed(api: TrialArchive, encoded: Uint8Array, account: string, item: TrialItem, receipt: TrialReceipt) {
  assert.equal(bulletinHex(trialDigest(encoded)), receipt.tx);
  const tx = api.codecs.decodeSigned(encoded);
  assert.ok(tx && tx.account === account && tx.nonce === receipt.nonce);
  // Pinned v15 signed v4: MultiAddress::Id, Sr25519, mortal era,
  // compact nonce, zero tip, metadata mode, then one direct call.
  const body = encoded.slice(compactNumber.enc(compactNumber.dec(encoded)).length);
  assert.ok(body[0] === 0x84 && body[1] === 0 && body[34] === 1 && body[99] !== 0);
  assert.equal(body[101 + compactNumber.enc(receipt.nonce).length], 0);
  if (receipt.op === 'store') {
    const call = z
      .object({
        type: z.literal(store),
        value: z.object({
          type: z.literal('store_with_cid_config'),
          value: z.object({ cid: z.object({ hashing: z.object({ type: z.literal('Blake2b256') }), codec: z.bigint() }), data: z.unknown() })
        })
      })
      .parse(tx.call);
    assert.equal(call.value.value.cid.codec, BigInt(item.cid.code));
    assert.equal(bulletinHex(call.value.value.data), bulletinHex(item.bytes));
  } else {
    assert.deepEqual(tx.call, {
      type: data,
      value: { type: receipt.op === 'enable' ? 'enable_auto_renew' : 'disable_auto_renew', value: { content_hash: item.hash } }
    });
  }
}

async function eventAt(api: TrialArchive, at: string, step: Step, account: string) {
  const events = z
    .array(event)
    .max(8192)
    .parse(await api.storage(at, 'System', 'Events'));
  const op = step.kind === 'signed' ? step.receipt.op : step.kind;
  const relevant = events.filter(
    ({ event: e }) => (e.type === data || e.type === store) && (e.value.value as { content_hash?: unknown } | undefined)?.content_hash === step.item.hash
  );
  assert.equal(relevant.length, 1);
  const {
    phase,
    event: { type, value }
  } = relevant[0];
  assert.equal(phase.type, 'ApplyExtrinsic');
  const index = blockNumber.parse(phase.value);
  const outcome = events.filter(
    r =>
      r.phase.type === 'ApplyExtrinsic' &&
      r.phase.value === index &&
      r.event.type === 'System' &&
      ['ExtrinsicSuccess', 'ExtrinsicFailed'].includes(r.event.value.type)
  );
  assert.equal(outcome.length, 1);
  assert.equal(outcome[0].event.value.type, 'ExtrinsicSuccess');
  const details = z
    .object({
      who: z.string().optional(),
      account: z.string().optional(),
      index: blockNumber.optional(),
      recurring: z.boolean().optional(),
      cid: z.unknown().optional()
    })
    .parse(value.value);
  assert.equal(type, op === 'store' ? store : data);
  if (step.kind === 'signed') {
    const { receipt: r } = step;
    assert.equal(at, r.at);
    assert.equal(index, r.index);
    signed(api, await api.body(at, step.height, index), account, step.item, r);
    if (op === 'store') {
      assert.equal(value.type, 'Stored');
      assert.equal(details.index, r.storageIndex);
      assert.equal(bulletinHex(details.cid), bulletinHex(step.item.cid.bytes));
    } else {
      assert.equal(details.who, account);
      assert.equal(value.type, op === 'enable' ? 'RenewalEnabled' : 'AutoRenewalDisabled');
      if (op === 'enable') assert.equal(details.recurring, true);
    }
  } else {
    // Inherent dispatched by the runtime. No wallet signature or nonce.
    assert.equal(value.type, 'DataRenewed');
    assert.equal(details.account, account);
  }
  return { index, position: details.index };
}

export async function transition(api: TrialArchive, account: string, step: Step, period: number, prior: Location | null, last?: Counters) {
  const { item, height } = step;
  const { at, parent } = await api.point(height);
  assert.equal(await api.period(parent), period);
  assert.equal(await api.period(at), period);
  const before = await api.counters(parent, height - 1);
  if (last) assert.deepEqual(before, last);
  const after = await api.counters(at, height);
  debit(step, before, after);
  const source = await inspectLocation(api, account, parent, item, prior);
  const { index, position } = await eventAt(api, at, step, account);
  let next: Location;
  if (step.kind === 'signed' && step.receipt.op !== 'store') {
    assert.ok(prior);
    const enable = step.receipt.op === 'enable';
    assert.equal(prior.paid, enable ? null : false);
    next = { ...prior, paid: enable ? true : null };
  } else {
    if (step.kind === 'signed') assert.equal(prior, null);
    else assert.equal(prior?.paid, step.kind === 'prepaid');
    next = { height, index: blockNumber.parse(position), paid: step.kind === 'signed' ? null : false };
  }
  const info = await inspectLocation(api, account, at, item, next);
  assert.ok(info);
  if (next.height !== height) assert.deepEqual(info, source);
  else {
    assert.equal(info.extrinsic_index, index);
    assert.equal(info.meta.type, step.kind === 'signed' ? 'Store' : 'Renew');
  }
  return { after, next };
}
