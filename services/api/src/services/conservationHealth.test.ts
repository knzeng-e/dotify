import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import type { ConservationPlan, ConservationSnapshot } from './bulletinConservation.js';
import { HEALTH_MAX_AGE_MS, initializeHealth, observeHealth, readHealth } from './conservationHealth.js';

const hash = (n: number) => '0x' + n.toString(16).padStart(64, '0');
const cid = (n: number) => CID.createV1(0x55, create(n === 1 ? 0x12 : 0xb220, new Uint8Array(32).fill(n))).toString();
const app = cid(1);
const audio = cid(2);
const child = cid(3);
const identity = { account: 'synthetic-private-account', genesis: hash(999) };
function snapshot(head = 100): ConservationSnapshot {
  return {
    schema: 'dotify.bulletin.conservation-snapshot.v1',
    identity: { ...identity },
    head,
    blockHash: hash(head),
    authorization: { expiresAt: 900, remainingTransactions: 10, remainingStoreBytes: '1000', remainingRenewBytes: '1000' },
    observations: Object.fromEntries(
      [app, audio, child].map((cid, index) => [cid, { state: 'present' as const, cid, bytes: 42, block: 1, index, expiresAt: 800 }])
    )
  };
}
function reading(data = snapshot(), blockTime = Math.max(1, data.head - 99)) {
  return { snapshot: data, blockTime };
}

async function setup(t: TestContext, initialize = true) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'dotify-health-')));
  t.after(() => rm(root, { force: true, recursive: true }));
  const directory = join(root, 'private');
  await mkdir(directory, { mode: 0o700 });
  const plan: ConservationPlan = {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { ...identity },
    warningBlocks: 50,
    criticalBlocks: 10,
    retainedReserve: { transactions: 10, bytes: '1000' },
    sources: [
      { id: 'private-app', kind: 'application', root: app, blocks: [{ cid: app, bytes: 42 }] },
      {
        id: 'private-audio',
        kind: 'audio',
        root: audio,
        blocks: [
          { cid: audio, bytes: 42 },
          { cid: child, bytes: 42 }
        ]
      }
    ]
  };
  if (initialize) await initializeHealth(directory, plan);
  const observe = (now: number, data = snapshot(), blockTime?: number) =>
    observeHealth(
      directory,
      plan,
      async () => reading(data, blockTime),
      () => now
    );
  const read = (now: number) => readHealth(directory, plan, () => now);
  return { directory, plan, observe, read, root, file: join(directory, 'health.json'), lock: join(directory, 'health.lock') };
}

test('operator must explicitly initialize one empty, canonical, private directory', async t => {
  const { directory, root, plan, file, read, observe } = await setup(t, false);
  await assert.rejects(read(1));
  await assert.rejects(observe(1));
  await assert.rejects(initializeHealth(join(root, 'absent'), plan));
  await symlink(directory, join(root, 'alias'));
  await assert.rejects(initializeHealth(join(root, 'alias'), plan));
  await chmod(directory, 0o755);
  await assert.rejects(initializeHealth(directory, plan));
  await chmod(directory, 0o700);
  await assert.rejects(initializeHealth(directory, { ...plan, sources: [] }));
  assert.deepEqual(await readdir(directory), []);
  await writeFile(join(directory, 'unrelated'), 'private');
  await assert.rejects(initializeHealth(directory, plan));
  await unlink(join(directory, 'unrelated'));
  const init = await initializeHealth(directory, plan);
  assert.deepEqual(init, {
    schema: 'dotify.bulletin.conservation-health.v1',
    severity: 'unknown',
    reason: 'unobserved',
    checkedAt: null,
    advancedAt: null,
    head: null,
    issues: []
  });
  assert.deepEqual(await read(0), init);
  await assert.rejects(initializeHealth(directory, plan));
  assert.equal((await lstat(file)).mode & 0o777, 0o600);
});

test('plan binding covers identity, both thresholds, both floors and each declared dependency', async t => {
  const { directory, plan, file, observe } = await setup(t);
  const fresh = await observe(1);
  const before = await readFile(file, 'utf8');
  let calls = 0;
  for (const patch of [
    { identity: { ...identity, account: 'different' } },
    { identity: { ...identity, genesis: hash(1234) } },
    { warningBlocks: 51 },
    { criticalBlocks: 11 },
    { retainedReserve: { ...plan.retainedReserve, bytes: '999' } },
    { retainedReserve: { ...plan.retainedReserve, transactions: 9 } },
    { sources: plan.sources.slice(1) },
    { sources: [plan.sources[0], { ...plan.sources[1], blocks: plan.sources[1].blocks.slice(0, 1) }] },
    { sources: [...plan.sources].reverse() }
  ]) {
    const changed = { ...plan, ...patch };
    await assert.rejects(readHealth(directory, changed));
    await assert.rejects(observeHealth(directory, changed, async () => reading(snapshot(++calls))));
  }
  assert.equal(calls, 0);
  assert.equal(await readFile(file, 'utf8'), before);
  assert.deepEqual(await readHealth(directory, { ...plan, identity: { genesis: identity.genesis, account: identity.account } }, () => 1), fresh);
});

test('fresh assessments preserve critical dependency, authorization and reserve signals independently', async t => {
  const { observe, read } = await setup(t);
  assert.equal((await observe(1)).severity, 'ok');
  const appWarning = snapshot(101);
  appWarning.observations[app] = { state: 'present', cid: app, index: 0, bytes: 42, block: 1, expiresAt: 151 };
  const warning = await observe(2, appWarning);
  assert.equal(warning.severity, 'warning');
  assert.deepEqual(warning.issues, ['dependencies']);
  const grant = snapshot(102);
  grant.authorization!.expiresAt = 150;
  const near = await observe(3, grant);
  assert.equal(near.severity, 'warning');
  assert.deepEqual(near.issues, ['authorization']);
  let height = 103;
  for (const state of ['missing', 'unavailable', 'omitted'] as const) {
    const damaged = snapshot(height++);
    if (state === 'omitted') delete damaged.observations[child];
    else damaged.observations[child] = { state };
    const critical = await observe(height, damaged);
    assert.equal(critical.severity, 'critical');
    assert.deepEqual(critical.issues, ['dependencies']);
    assert.deepEqual(await read(height), critical);
  }
  for (const patch of [{ remainingRenewBytes: '999' }, { remainingTransactions: 9 }]) {
    const low = snapshot(height++);
    Object.assign(low.authorization!, patch);
    const critical = await observe(height, low);
    assert.equal(critical.severity, 'critical');
    assert.deepEqual(critical.issues, ['reserve']);
  }
  for (const absent of [true, false]) {
    const denied = snapshot(height++);
    denied.authorization = null;
    if (absent) denied.authorizationAbsent = true;
    const critical = await observe(height, denied);
    assert.equal(critical.severity, 'critical');
    assert.deepEqual(critical.issues, ['authorization']);
  }
  const combined = snapshot(height++);
  combined.observations[child] = { state: 'missing' };
  combined.authorization!.expiresAt = combined.head + 5;
  combined.authorization!.remainingTransactions = 0;
  assert.deepEqual((await observe(height, combined)).issues, ['dependencies', 'authorization', 'reserve']);
});

test('both age limits are exclusive, a frozen finalized head stays stale across repeated checks and restarts', async t => {
  const { observe, read } = await setup(t);
  const limit = HEALTH_MAX_AGE_MS;
  assert.equal(limit, 30 * 60_000);
  const first = await observe(0);
  assert.deepEqual(await read(limit - 1), first);
  assert.equal((await read(limit)).reason, 'check-stale');
  for (const at of [limit, limit + 1, 2 * limit]) {
    const stalled = await observe(at);
    assert.equal(stalled.checkedAt, at);
    assert.equal(stalled.advancedAt, 0);
    assert.equal(stalled.reason, 'head-stalled');
    assert.equal(stalled.severity, 'unknown');
    assert.deepEqual(await read(at), stalled);
  }
  const recovered = await observe(4 * limit, snapshot(101), 4 * limit);
  assert.equal(recovered.severity, 'ok');
  assert.equal(recovered.advancedAt, 4 * limit);
  assert.deepEqual(await read(4 * limit), recovered);
});

test('a stale first block and a single delayed advance after two hours cannot refresh conservation', async t => {
  const { observe, read } = await setup(t);
  const now = 1_800_000_000_000;
  const old = now - HEALTH_MAX_AGE_MS;
  const initial = await observe(now, snapshot(), old);
  assert.equal(initial.reason, 'block-stale');
  assert.equal(initial.severity, 'unknown');
  assert.deepEqual(await read(now), initial);
  assert.equal((await observe(now + 1, snapshot(), old)).reason, 'block-stale');
  const fresh = await observe(now + 2, snapshot(101), now - 12_000);
  assert.equal(fresh.severity, 'ok');
  const expires = now - 12_000 + HEALTH_MAX_AGE_MS;
  assert.deepEqual(await read(expires - 1), fresh);
  assert.equal((await read(expires)).reason, 'block-stale');
  const later = now + 2 * 60 * 60_000;
  const lagging = await observe(later, snapshot(102), now - 6_000);
  assert.equal(lagging.reason, 'block-stale');
  assert.equal(lagging.severity, 'unknown');
  assert.deepEqual(await read(later), lagging);
  assert.equal((await observe(later, snapshot(103), later - 1_000)).severity, 'ok');
});

test('the block clock is checked at completion, with a one-minute bound on future timestamps', async t => {
  const { directory, plan, observe, read } = await setup(t);
  const now = 1_800_000_000_000;
  for (const invalid of [-1, 0, NaN, Infinity, now + 0.5, Number.MAX_SAFE_INTEGER + 1, now + 60_001]) {
    const result = await observe(now, snapshot(), invalid);
    assert.equal(result.severity, 'unknown');
    assert.equal(result.reason, 'clock-invalid');
    assert.equal(result.head, null);
    assert.deepEqual(await read(now + 60_001), result);
  }
  assert.equal((await observe(now, snapshot(), now + 60_000)).severity, 'ok');
  const next = now + 66_000;
  const times = [next + HEALTH_MAX_AGE_MS - 1, next + HEALTH_MAX_AGE_MS, next + HEALTH_MAX_AGE_MS];
  const delayed = await observeHealth(
    directory,
    plan,
    async () => reading(snapshot(101), next),
    () => times.shift()!
  );
  assert.equal(delayed.reason, 'block-stale');
  assert.equal(delayed.severity, 'unknown');
});

test('one timestamp per finalized height, with strictly increasing timestamps on progress', async t => {
  const { observe, read } = await setup(t);
  await observe(10, snapshot(), 5);
  assert.equal((await observe(11, snapshot(), 5)).severity, 'ok');
  for (const [head, blockTime] of [
    [100, 6],
    [101, 5],
    [102, 4]
  ]) {
    const conflict = await observe(12, snapshot(head), blockTime);
    assert.equal(conflict.reason, 'head-conflict');
    assert.equal(conflict.severity, 'unknown');
    assert.equal(conflict.head, 100);
    assert.deepEqual(await read(12), conflict);
    assert.deepEqual(await observe(12, snapshot(), 5), conflict);
  }
  assert.equal((await observe(13, snapshot(103), 11)).severity, 'ok');
});

test('a clock rollback neither hides a newly conflicting hash nor clears an existing finality alert', async t => {
  const { directory, plan, observe, read } = await setup(t);
  await observe(1);
  for (const [start, candidate] of [
    [10, { ...snapshot(), blockHash: hash(999) }],
    [12, snapshot(101)]
  ] as const) {
    const times = [start, start - 1];
    const rollback = await observeHealth(
      directory,
      plan,
      async () => reading(candidate),
      () => times.shift()!
    );
    assert.equal(rollback.reason, 'clock-invalid');
    assert.equal(rollback.severity, 'unknown');
    assert.deepEqual(await read(start), rollback);
    const replay = await observe(start + 1);
    assert.equal(replay.reason, 'head-conflict');
    assert.equal(replay.severity, 'unknown');
  }
  assert.equal((await observe(14, snapshot(101))).severity, 'ok');
});

test('two distinct present dependencies cannot claim one storage position, even on the first observation', async t => {
  const { observe, read } = await setup(t);
  for (const height of [100, 101]) {
    const data = snapshot(height);
    data.observations[child] = { state: 'present', cid: child, index: 0, bytes: 42, block: 1, expiresAt: 800 };
    const duplicate = await observe(height, data);
    assert.equal(duplicate.reason, 'check-failed');
    assert.equal(duplicate.severity, 'unknown');
    assert.deepEqual(await read(height), duplicate);
    data.observations[child].block = 2;
    assert.equal((await observe(height, data)).severity, 'ok');
  }
});

test('unordered responses are stable, conflicting finality blocks recovery until a newer head', async t => {
  const { observe, read } = await setup(t);
  await observe(1);
  const reordered = snapshot();
  reordered.observations = Object.fromEntries(Object.entries(reordered.observations).reverse());
  assert.equal((await observe(2, reordered)).severity, 'ok');
  const changedPosition = snapshot();
  changedPosition.observations[child] = { state: 'present', cid: child, index: 7, bytes: 42, block: 1, expiresAt: 800 };
  const changedCounter = snapshot();
  changedCounter.authorization!.remainingStoreBytes = '999';
  for (const data of [snapshot(99), { ...snapshot(), blockHash: hash(33) }, { ...snapshot(101), blockHash: hash(100) }, changedPosition, changedCounter]) {
    const conflict = await observe(3, data);
    assert.equal(conflict.reason, data.head < 100 ? 'head-regressed' : 'head-conflict');
    assert.equal(conflict.severity, 'unknown');
    assert.equal(conflict.head, 100);
    assert.equal(conflict.checkedAt, 2);
    assert.deepEqual(await read(3), conflict);
    assert.deepEqual(await observe(3), conflict);
  }
  assert.equal((await observe(4, snapshot(101))).severity, 'ok');
});

test('disconnect, cancellation, invalid reads and identity mismatch persist failure without disclosing input', async t => {
  const { directory, file, plan, read, observe } = await setup(t);
  const fresh = await observe(1);
  const secrets = [identity.account, identity.genesis, app, child, audio, ...plan.sources.map(s => s.id), 'private-provider-error'];
  for (const callback of [
    async () => {
      throw new Error('private-provider-error');
    },
    async () => {
      throw new DOMException('private-provider-error', 'AbortError');
    },
    async () => reading({ ...snapshot(), identity: { ...identity, account: 'other' } }),
    async () => reading({ ...snapshot(), head: -1 })
  ]) {
    const failed = await observeHealth(directory, plan, callback, () => 2);
    assert.equal(failed.reason, 'check-failed');
    assert.equal(failed.severity, 'unknown');
    assert.deepEqual(await read(2), failed);
    const saved = await readFile(file, 'utf8');
    for (const value of secrets) assert.ok(!(saved + JSON.stringify([fresh, failed])).includes(value));
  }
  assert.equal((await observe(3, snapshot(101))).severity, 'ok');
});

test('a pause during persistence cannot turn a stale observation into a fresh exit', async t => {
  const { directory, plan } = await setup(t);
  const times = [110, 111, 110 + HEALTH_MAX_AGE_MS];
  const delayed = await observeHealth(
    directory,
    plan,
    async () => reading(snapshot(), 110),
    () => times.shift()!
  );
  assert.equal(delayed.reason, 'check-stale');
  assert.equal(delayed.severity, 'unknown');
  assert.equal(delayed.checkedAt, 110);
});

test('invalid clocks, rollback before or during a read and slow responses cannot refresh health', async t => {
  const { directory, plan, observe, read } = await setup(t);
  await observe(100);
  let calls = 0;
  for (const bad of [99, -1, NaN, Infinity, 123.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await read(bad)).reason, 'clock-invalid');
    const invalid = await observeHealth(
      directory,
      plan,
      async () => reading(snapshot(++calls)),
      () => bad
    );
    assert.equal(invalid.reason, 'clock-invalid');
    assert.equal(invalid.severity, 'unknown');
    assert.deepEqual(await read(100), invalid);
  }
  assert.equal(calls, 0);
  const values = [105, 104];
  const rollback = await observeHealth(
    directory,
    plan,
    async () => reading(snapshot(101)),
    () => values.shift()!
  );
  assert.equal(rollback.reason, 'clock-invalid');
  assert.equal(rollback.head, 100);
  assert.deepEqual(await read(105), rollback);
  const times = [110, 110 + HEALTH_MAX_AGE_MS, 110 + HEALTH_MAX_AGE_MS];
  const slow = await observeHealth(
    directory,
    plan,
    async () => reading(snapshot(101)),
    () => times.shift()!
  );
  assert.equal(slow.reason, 'check-stale');
  assert.equal(slow.severity, 'unknown');
  assert.equal((await read(111)).reason, 'clock-invalid');
  assert.equal((await observe(120 + HEALTH_MAX_AGE_MS, snapshot(102), 120 + HEALTH_MAX_AGE_MS)).severity, 'ok');
});

test('a concurrent observer cannot enter, and a delayed response cannot overwrite a replacement writer', async t => {
  const { directory, file, lock, plan, observe, read } = await setup(t);
  await observe(1);
  let calls = 0;
  const result = await observeHealth(
    directory,
    plan,
    async () => {
      assert.equal(JSON.parse(await readFile(file, 'utf8')).state.reason, 'checking');
      assert.equal((await read(2)).reason, 'checking');
      await assert.rejects(
        observeHealth(
          directory,
          plan,
          async () => reading(snapshot(++calls)),
          () => 2
        )
      );
      return reading(snapshot(101));
    },
    () => 2
  );
  assert.equal(result.severity, 'ok');
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(directory), ['health.json']);

  // Simulate manual lock removal while the original request is outstanding.
  await assert.rejects(
    observeHealth(
      directory,
      plan,
      async () => {
        await unlink(lock);
        assert.equal((await read(3)).reason, 'checking');
        await observe(4, snapshot(103));
        await writeFile(lock, '', { flag: 'wx', mode: 0o600 });
        return reading(snapshot(102));
      },
      () => 3
    ),
    /Lost health lock/
  );
  const interrupted = await read(5);
  assert.equal(interrupted.reason, 'checking');
  assert.equal(interrupted.head, 103);
  await assert.rejects(observe(5, snapshot(104)));
});

test('crash mid-read leaves an exclusive lock and a stable incomplete result across restarts', async t => {
  const { directory, lock, plan, observe, read } = await setup(t);
  await observe(1);
  const service = new URL('./conservationHealth.ts', import.meta.url).href;
  const stop = `
    const { observeHealth } = await import(process.argv[1]);
    await observeHealth(process.argv[2], JSON.parse(process.argv[3]), async () => process.exit(71), () => 2);
  `;
  await assert.rejects(
    promisify(execFile)(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', stop, service, directory, JSON.stringify(plan)], {
      timeout: 10_000
    }),
    { code: 71 }
  );
  const interrupted = await read(3);
  assert.equal(interrupted.reason, 'checking');
  assert.equal(interrupted.severity, 'unknown');
  assert.deepEqual(await read(HEALTH_MAX_AGE_MS * 10), interrupted);
  await assert.rejects(observe(HEALTH_MAX_AGE_MS * 10, snapshot(102)));
  await assert.rejects(initializeHealth(directory, plan));
  assert.equal((await lstat(lock)).mode & 0o777, 0o600);
});

test('unsafe links, modes, missing files and malformed or corrupted state never auto-initialize', async t => {
  const { file, root, read, observe } = await setup(t);
  await observe(1);
  const original = await readFile(file, 'utf8');
  const alias = join(root, 'other');
  const denied = async () => {
    await assert.rejects(read(2));
    await assert.rejects(observe(2));
  };
  await chmod(file, 0o644);
  await denied();
  await chmod(file, 0o600);
  await link(file, alias);
  await denied();
  await unlink(file);
  await symlink(alias, file);
  await denied();
  await unlink(file);
  await denied();
  const tampered = JSON.parse(original);
  tampered.state.last.blockHash = hash(111);
  const invalid = (patch: object) => {
    const { state } = JSON.parse(original);
    Object.assign(state.last, patch);
    return JSON.stringify({ state, checksum: createHash('sha256').update(JSON.stringify(state)).digest('hex') });
  };
  for (const bad of [
    '{',
    '{}',
    original + ' '.repeat(2048),
    JSON.stringify(tampered),
    invalid({ advancedAt: 2 }),
    invalid({ blockTime: 0 }),
    invalid({ blockTime: 60_002 }),
    invalid({ issues: ['dependencies'] }),
    invalid({ issues: ['reserve'], severity: 'warning' }),
    invalid({ blocked: 'head-conflict' })
  ]) {
    await writeFile(file, bad, { mode: 0o600 });
    await denied();
    assert.equal(await readFile(file, 'utf8'), bad);
  }
});

test('a late read cannot silently recreate state lost while the observer was running', async t => {
  const { directory, plan, file, read, observe } = await setup(t);
  await observe(1);
  await assert.rejects(
    observeHealth(
      directory,
      plan,
      async () => {
        await unlink(file);
        return reading(snapshot(101));
      },
      () => 2
    )
  );
  await assert.rejects(read(3));
  await assert.rejects(observe(3));
  assert.deepEqual(await readdir(directory), ['health.lock']);
});
