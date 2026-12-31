import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { archiveFixture } from './artistTrialAudit.fixture.js';
import { auditArtistTrial } from './artistTrialAudit.js';
import { prepareTrialReview, type TrialCheckpoint } from './artistTrialRecord.js';
import type { BulletinRpc } from './bulletinTransport.js';

const trial = (checkpoint: TrialCheckpoint, fault?: Parameters<typeof archiveFixture>[1]) => {
  const { policy, record, rpc } = archiveFixture(checkpoint, fault);
  return { review: prepareTrialReview(policy, record), rpc };
};
const signal = new AbortController().signal;
for (const [checkpoint, active, signed, prepaidDelivered, recurringCharged] of [
  ['registered', 5, 10, 0, 0],
  ['prepaid-delivered', 5, 10, 5, 0],
  ['recurring-charged', 5, 10, 5, 5],
  ['first-retired', 3, 12, 5, 5],
  ['closed', 0, 15, 5, 5]
] as const) {
  test('archive replay at ' + checkpoint + ' checks the paying account, retained graph and scope of retirement', async () => {
    const { review, rpc } = trial(checkpoint);
    const report = await auditArtistTrial(review, rpc, signal);
    assert.deepEqual(report, { result: 'archive-observed', checkpoint, blocks: 5, active, signed, prepaidDelivered, recurringCharged });
    for (const secret of [review.approved.owner, review.approved.account, review.approved.id, review.graph[0].hash, review.receipts[0].tx])
      assert.ok(!JSON.stringify(report).includes(secret));
  });
}
for (const fault of [
  'wrong account',
  'wrong nonce',
  'body changed',
  'no success',
  'wrong index',
  'wrong content',
  'short bytes',
  'paid twice',
  'free recurrence',
  'different payer',
  'missed',
  'elsewhere',
  'other payment',
  'flag',
  'premature cleanup',
  'short cap'
] as const) {
  test('no receipt when archive reports ' + fault, async () => {
    const { review, rpc } = trial('first-retired', fault);
    await assert.rejects(auditArtistTrial(review, rpc, signal));
  });
}
test('rejects a wrong owner, narrower bounds, mismatched graph, pending journal, changed receipt order or unexpected field before any RPC', () => {
  const { record, policy } = archiveFixture('closed');
  for (const entry of [
    { ...policy, owner: '0x' + '82'.repeat(20) },
    { ...policy, after: 103 },
    { ...policy, through: 570 },
    { ...policy, checkpoint: 'registered' },
    { ...policy, id: '91'.repeat(16) },
    { ...policy, key: 'private' }
  ])
    assert.throws(() => prepareTrialReview(entry, record));
  for (const entry of [
    { ...record, blocks: record.blocks.slice().reverse() },
    { ...record, account: '0x' + '21'.repeat(32) },
    { ...record, network: '0x' + '34'.repeat(32) },
    { ...record, lyrics: '...' },
    ...[
      { confirmed: record.book.receipts[1] },
      { pending: record.book.receipts[1] },
      { receipts: record.book.receipts.slice().reverse() },
      { receipts: record.book.receipts.slice(0, 12) }
    ].map(changes => ({ ...record, book: { ...record.book, ...changes } }))
  ])
    assert.throws(() => prepareTrialReview(policy, entry));
});
test('refuses a premature checkpoint, invented snapshot or mismatched capabilities after a valid shape check', async () => {
  const { record, policy, rpc } = archiveFixture('registered');
  await assert.rejects(auditArtistTrial(prepareTrialReview({ ...policy, checkpoint: 'prepaid-delivered' }, record), rpc, signal));
  const item = record.blocks[0];
  assert.ok(item);
  for (const change of [{ ops: 42 }, { store: '333' }, { renew: '401' }, { grantEnd: 2027 }, { shared: '101' }, { at: '0x' + '48'.repeat(32) }]) {
    await assert.rejects(auditArtistTrial(prepareTrialReview(policy, { ...record, snapshot: { ...record.snapshot, ...change } }), rpc, signal));
  }
  record.snapshot.inventory[Object.keys(record.snapshot.inventory)[0]].registration = 'ongoing';
  await assert.rejects(auditArtistTrial(prepareTrialReview(policy, record), rpc, signal));
});
test('requires a canonical finalized archive with an unchanged runtime and complete encoded data', async () => {
  const { review, rpc } = trial('registered');
  for (const change of [
    'chain_getFinalizedHead',
    'chain_getHeader',
    'chain_getBlockHash',
    'state_getStorageHash',
    'state_getRuntimeVersion',
    'state_call',
    'state_getStorage',
    'chain_getBlock'
  ]) {
    const altered: BulletinRpc = async (method, params, s) => {
      const value = await rpc(method, params, s);
      if (method !== change) return value;
      if (method === 'chain_getFinalizedHead') return review.receipts[1].at;
      if (method === 'chain_getHeader') return { ...(value as object), parentHash: '0x' + 'a5'.repeat(32) };
      if (method === 'state_getStorageHash') return params[1] === review.snapshot.at ? value : '0x' + 'a5'.repeat(32);
      if (method === 'state_getRuntimeVersion') return { specVersion: 2006000 };
      if (method === 'state_call' || method === 'state_getStorage') return String(value) + '00';
      return null;
    };
    await assert.rejects(auditArtistTrial(review, altered, signal), change);
  }
});
test('aborting an archive that ignores cancellation terminates the review before another request', async () => {
  const { review } = trial('registered');
  const controller = new AbortController();
  let calls = 0;
  const verification = auditArtistTrial(
    review,
    () => {
      calls++;
      controller.abort();
      return new Promise(() => {});
    },
    controller.signal
  );
  await assert.rejects(verification, { name: 'AbortError' });
  assert.equal(calls, 1);
});
test('CLI makes offline shape validation visibly inconclusive, refuses unsafe files and never echoes private values', async () => {
  const { policy, record } = archiveFixture('registered');
  const directory = await mkdtemp(join(tmpdir(), 'dotify-test-receipt-'));
  try {
    const first = join(directory, 'a.json'),
      second = join(directory, 'b.json');
    await writeFile(first, JSON.stringify(policy), { mode: 0o600 });
    await writeFile(second, JSON.stringify(record), { mode: 0o600 });
    const run = (...args: string[]) => {
      const out = spawnSync(process.execPath, ['--import', 'tsx', 'src/scripts/auditArtistTrial.ts', ...args], { encoding: 'utf8', timeout: 15000 });
      for (const value of [policy.id, policy.account, record.blocks[0], record.account, first, second, 'secret-pass'])
        assert.ok(!(out.stdout + out.stderr).includes(value));
      return out;
    };
    const shape = run('--offline', first, second);
    assert.equal(shape.status, 2, shape.stderr);
    assert.deepEqual(JSON.parse(shape.stdout), { result: 'shape-only', archiveRead: false, checkpoint: 'registered', blocks: 5, signed: 10 });
    assert.equal(run('--offline', first, second, 'extra').status, 1);
    assert.equal(run('--verify', first, second, 'wss://person:secret-pass@example.invalid').status, 1);
    const link = join(directory, 'link');
    await symlink(first, link);
    assert.equal(run('--offline', link, second).status, 1);
    await chmod(second, 0o644);
    assert.equal(run('--offline', first, second).status, 1);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});
