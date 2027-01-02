import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, realpath, writeFile, rm, symlink, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openConservationSocket } from './conservationSocket.js';
import { bulletinHex } from './bulletinReceipt.js';
import { codecs, fixture, rpcFixture } from './bulletinTransport.fixture.js';
import { readBulletinConservation, readTimedConservation } from './bulletinConservationRpc.js';
import { conservationPlanSchema } from './bulletinConservation.js';
import { observeHealth } from './conservationHealth.js';
const run = promisify(execFile);
const script = new URL('../scripts/checkBulletinConservation.ts', import.meta.url).pathname;
const canary = 'synthetic-signing-environment-must-never-be-read-or-printed';
async function invoke(args: string[]) {
  try {
    const result = await run(process.execPath, ['--import', 'tsx', script, ...args], {
      timeout: 10_000,
      env: { PATH: process.env.PATH, LANG: 'C', MNEMONIC: canary }
    });
    return { ...result, code: 0 };
  } catch (error: any) {
    return { stdout: String(error.stdout), stderr: String(error.stderr), code: error.code };
  }
}
test('offline operator contract: green/warning/critical/incomplete exits and private input boundaries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'dotify-conservation-cli-'));
  const plan = {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: fixture.identity,
    retainedReserve: { transactions: 1, bytes: '117' },
    warningBlocks: 500,
    criticalBlocks: 100,
    sources: [{ id: 'diagnostic:marker', kind: 'diagnostic', root: fixture.query.cid, blocks: [{ cid: fixture.query.cid, bytes: 117 }] }]
  };
  const planFile = join(directory, 'plan.json'),
    snapshotFile = join(directory, 'snapshot.json');
  const state = await readBulletinConservation(plan, rpcFixture().request, new AbortController().signal);
  const save = (file: string, value: unknown) => writeFile(file, JSON.stringify(value), { mode: 0o600 });
  try {
    await save(planFile, plan);
    await save(snapshotFile, state);
    const result = await invoke(['--snapshot', planFile, snapshotFile]);
    assert.equal(result.code, 0);
    assert.equal(JSON.parse(result.stdout).writes, 0);
    state.authorization!.expiresAt = state.head + 300;
    await save(snapshotFile, state);
    assert.equal((await invoke(['--snapshot', planFile, snapshotFile])).code, 2);
    state.authorization!.expiresAt = state.head;
    await save(snapshotFile, state);
    assert.equal((await invoke(['--snapshot', planFile, snapshotFile])).code, 3);
    await chmod(snapshotFile, 0o644);
    const insecure = await invoke(['--snapshot', planFile, snapshotFile]);
    assert.equal(insecure.code, 1);
    assert.equal(insecure.stdout, '');
    await chmod(snapshotFile, 0o600);
    await symlink(snapshotFile, join(directory, 'link.json'));
    assert.equal((await invoke(['--snapshot', planFile, join(directory, 'link.json')])).code, 1);
    const invalid = await invoke([planFile, 'wss://user:private-provider-secret@example.invalid']);
    assert.equal(invalid.code, 1);
    for (const args of [
      ['--renewal-account', canary, planFile, 'wss://example.invalid'],
      ['--renewal-account', fixture.identity.account, planFile, snapshotFile],
      ['--renewal-account', fixture.identity.account, planFile, 'wss://user:private-provider-secret@example.invalid']
    ]) {
      const failed = await invoke(args);
      assert.equal(failed.code, 1);
      assert.equal(failed.stdout, '');
      assert.doesNotMatch(failed.stderr, /private-provider-secret|synthetic-signing/);
    }
    assert.equal(invalid.stdout, '');
    assert.ok(![result, insecure, invalid].some(r => (r.stdout + r.stderr).includes(canary) || (r.stdout + r.stderr).includes('private-provider-secret')));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('health is a private per-plan summary and a failed check retires an earlier pass', async t => {
  const parent = await realpath(await mkdtemp(join(tmpdir(), 'dotify-conservation-health-')));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const directory = await mkdtemp(join(parent, 'health-'));
  await mkdir(join(parent, 'plans'), { mode: 0o700 });
  const planFile = join(parent, 'plans', 'plan.json');
  const plan = conservationPlanSchema.parse({
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: fixture.identity,
    retainedReserve: { transactions: 1, bytes: '117' },
    warningBlocks: 500,
    criticalBlocks: 100,
    sources: [{ id: 'private-test-product', kind: 'application', root: fixture.query.cid, blocks: [{ cid: fixture.query.cid, bytes: 117 }] }]
  });
  const save = async () => writeFile(planFile, JSON.stringify(plan), { mode: 0o600 });
  const check = async (mode: string, code: number, ...args: string[]) => {
    const result = await invoke([mode, planFile, directory, ...args]);
    assert.equal(result.code, code);
    for (const secret of [parent, canary, 'private-test-product', fixture.identity.account, fixture.query.cid, 'private-provider-secret']) {
      assert.equal((result.stdout + result.stderr).includes(secret), false);
    }
    return result.stdout ? JSON.parse(result.stdout) : null;
  };

  await save();
  assert.equal((await check('--init-health', 0)).reason, 'unobserved');
  assert.equal((await check('--health', 1)).severity, 'unknown');
  const blockTime = Date.now();
  // Exercise the actual JSON-RPC session and captured runtime codecs. Only
  // the socket below is a double. No deployment configuration is inherited.
  const read = async (malformed = false) => {
    const owner = new AbortController();
    const provider = rpcFixture();
    const clock = codecs.builder.buildStorage('Timestamp', 'Now');
    provider.state.values.set(clock.keys.enc(), bulletinHex(clock.value.enc(BigInt(blockTime))));
    class LocalSocket extends EventEmitter {
      send(data: string, done: (error?: Error) => void) {
        const { method, params, id } = JSON.parse(data);
        done();
        void provider.request(method, params, owner.signal).then(
          result => {
            const message = malformed ? canary : JSON.stringify({ jsonrpc: '2.0', id, result });
            this.emit('message', Buffer.from(message), false);
          },
          () => this.emit('error', new Error(canary))
        );
      }
      terminate() {
        this.emit('close');
      }
    }
    const socket = new LocalSocket();
    const opening = openConservationSocket('wss://example.invalid', owner.signal, () => socket);
    socket.emit('open');
    const session = await opening;
    try {
      return await readTimedConservation(plan, session.request, session.signal);
    } finally {
      session.close();
    }
  };
  const observed = await observeHealth(directory, plan, read);
  assert.equal(observed.severity, 'ok');
  assert.deepEqual(await check('--health', 0), observed);
  assert.equal(await check('--init-health', 1), null);
  await symlink(parent, join(parent, 'alias'));
  const aliased = await invoke(['--health', join(parent, 'alias', 'plans', 'plan.json'), directory]);
  assert.equal(aliased.code, 1);
  assert.equal(aliased.stdout, '');
  const interrupted = await observeHealth(directory, plan, () => read(true));
  assert.equal(interrupted.reason, 'check-failed');
  assert.deepEqual(await check('--health', 1), interrupted);
  assert.equal((await observeHealth(directory, plan, read)).severity, 'ok');
  const omitted = await check('--observe', 1);
  assert.equal(omitted.reason, 'check-failed');
  assert.deepEqual(await check('--health', 1), omitted);
  assert.equal((await observeHealth(directory, plan, read)).severity, 'ok');
  const failed = await check('--observe', 1, 'wss://user:private-provider-secret@example.invalid');
  assert.equal(failed.reason, 'check-failed');
  assert.equal(failed.severity, 'unknown');
  assert.deepEqual(await check('--health', 1), failed);

  // A plan change requires a new private state directory.
  plan.warningBlocks++;
  await save();
  assert.equal(await check('--health', 1), null);
});
