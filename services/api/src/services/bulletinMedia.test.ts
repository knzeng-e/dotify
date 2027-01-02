import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import * as dagPB from '@ipld/dag-pb';
import fsPromises from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp, readFile, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blake2b } from '@noble/hashes/blake2';
import { randomBytes, randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { encodeStreamingRelease } from './streamingEncoder.js';
import { initializeStreamingNonceLedger, StreamingNonceLedger } from './streamingNonces.js';
import { verifyStreamingManifest, parseStreamingManifest, decryptStreamingObject, type StreamingScope } from './streamingFormat.js';
import { buildBulletinMediaGraph, verifyBulletinBlock, type BulletinBlock } from './bulletinGraph.js';
import { buildBulletinCompactMediaGraph } from './bulletinCompactGraph.js';
import { bulletinInventoryLayout, jobSchema } from './bulletinMediaState.js';
import {
  createBulletinMediaStore,
  initializeBulletinMediaStore,
  type BulletinMediaTransport,
  type BulletinWriteIntent,
  type BulletinReceipt,
  type BulletinSubmissionReceipt
} from './bulletinMedia.js';
import { getTxCreator } from 'polkadot-api/tx-creator';
import { serializeStoreAdmission } from './bulletinStoreAdmission.js';
import { PublicationCapacityError } from './publicationAdmission.js';
import { createPapiMediaTransport } from './bulletinPapiTransport.js';
import { createBulletinMediaReader } from './bulletinReader.js';
import { createMediaRoutes } from '../routes/media.js';
import type { CatalogSnapshot } from './catalog/types.js';

const identity = { genesis: `0x${'11'.repeat(32)}`, account: 'explicit-test-storage-account' };
const budget = { maxBytes: 8 * 1024 * 1024, maxTransactions: 4096, minimumLifetimeBlocks: 100 };
const signal = () => new AbortController().signal;
class Storage implements BulletinMediaTransport {
  genesis = identity.genesis;
  account = identity.account;
  writable = true;
  head = 1000;
  authorization = { expiresAt: 100000, remainingBytes: 16 * 1024 * 1024, remainingTransactions: 8192, remainingRenewBytes: 16 * 1024 * 1024 };
  stored = new Map<string, { block: BulletinBlock; receipt: BulletinReceipt }>();
  nonce = 10;
  submissions = new Map<number, BulletinSubmissionReceipt>();
  async nextNonce() {
    return { nonce: this.nonce, head: this.head };
  }
  async lookupSubmission({ nonce }: { nonce: number }) {
    return this.submissions.get(nonce) ?? null;
  }
  writes: string[] = [];
  reads: string[] = [];
  async status() {
    return { head: this.head, authorization: { ...this.authorization } };
  }
  async lookup(cid: string) {
    const value = this.stored.get(cid);
    return value && value.receipt.expiresAt > this.head ? { ...value.receipt } : null;
  }
  async readBlock(cid: string) {
    this.reads.push(cid);
    const block = this.stored.get(cid);
    assert.ok(block && block.receipt.expiresAt > this.head, 'Unavailable block');
    return Buffer.from(block.block.bytes);
  }
  async store(block: BulletinBlock, intent: BulletinWriteIntent): Promise<BulletinSubmissionReceipt> {
    verifyBulletinBlock(block.cid, block.bytes);
    this.head++;
    const receipt: BulletinReceipt = {
      cid: block.cid,
      bytes: block.bytes.length,
      block: this.head,
      index: this.writes.length,
      expiresAt: this.head + 50000,
      finalized: true
    };
    assert.ok(!this.submissions.has(intent.nonce), 'Duplicate nonce');
    const submission = { ...receipt, account: this.account, nonce: intent.nonce };
    this.submissions.set(intent.nonce, submission);
    while (this.submissions.has(this.nonce)) this.nonce++;
    this.writes.push(block.cid);
    this.authorization.remainingTransactions--;
    this.authorization.remainingBytes -= block.bytes.length;
    this.stored.set(block.cid, { block, receipt });
    return { ...submission };
  }
}
async function fixture(t: TestContext, segments = 2, segmentBytes = 48, masterBytes = 1024) {
  const root = await mkdtemp(join(tmpdir(), 'dotify-bulletin-adapter-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ledger = join(root, 'nonces');
  await initializeStreamingNonceLedger(ledger);
  const key = randomBytes(32);
  t.after(() => key.fill(0));
  const master = Buffer.alloc(masterBytes, 5);
  const scope: StreamingScope = {
    chainId: 420420417,
    runtimeAddress: `0x${'22'.repeat(20)}`,
    contentHash: `0x${Buffer.from(blake2b(master, { dkLen: 32 })).toString('hex')}`,
    keyVersion: 'dotify-content-key-v2'
  };
  // Structural/crypto fixture, not playable AAC. The protected research suite
  // separately exercises this adapter with the real FFmpeg encoder and decoder.
  const encoded = await encodeStreamingRelease({
    master,
    key,
    scope,
    ledger: new StreamingNonceLedger(ledger),
    transcode: async () => ({
      durationSeconds: segments * 3,
      integratedLufs: -18,
      gainDb: 2,
      renditions: ([96, 160, 320] as const).map(bitrateKbps => ({
        bitrateKbps,
        init: Buffer.from('synthetic init'),
        segments: Array.from({ length: segments }, (_, i) => Buffer.alloc(segmentBytes, i + 1))
      }))
    })
  });
  const files = encoded.files.map(f => ({ path: f.name, bytes: f.bytes }));
  const graph = await buildBulletinMediaGraph(files, signal());
  const directory = join(root, 'publications');
  await initializeBulletinMediaStore(directory, identity);
  const transport = new Storage();
  const options = { directory, identity, transport, budget };
  const store = createBulletinMediaStore(options);
  return { root, key, scope, files, graph, directory, transport, options, store, job: `stream-${randomUUID()}` };
}

function mockDeadlineClock(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(AbortSignal, 'timeout', (milliseconds: number) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException('Deadline exceeded', 'TimeoutError')), milliseconds);
    return controller.signal;
  });
}

test('custody waits past its short read deadline for one exact signed store', async t => {
  const c = await fixture(t);
  mockDeadlineClock(t);
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  let waiting: AbortSignal | undefined;
  const actualStore = c.transport.store.bind(c.transport);
  const transport: BulletinMediaTransport = Object.assign(Object.create(c.transport), {
    async store(block: BulletinBlock, intent: BulletinWriteIntent, bounded: AbortSignal) {
      if (!waiting) {
        waiting = bounded;
        await gate;
        bounded.throwIfAborted();
      }
      return actualStore(block, intent);
    }
  });
  let settled = false;
  const writing = createBulletinMediaStore({ ...c.options, transport }).pin(c.files, c.job, signal());
  void writing.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    }
  );
  while (!waiting) await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(40_000);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(waiting.aborted, false);
  assert.equal(settled, false);
  release();
  assert.equal(await writing, c.graph.root);
  assert.equal((await c.store.inventory(c.job)).ready, true);
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
});

test('an unresponsive store still expires at two minutes and preserves both pending nonces', async t => {
  const c = await fixture(t);
  mockDeadlineClock(t);
  const submitted: AbortSignal[] = [];
  const transport: BulletinMediaTransport = Object.assign(Object.create(c.transport), {
    store(_block: BulletinBlock, _intent: { nonce: number }, bounded: AbortSignal) {
      submitted.push(bounded);
      return new Promise(() => {});
    }
  });
  const store = createBulletinMediaStore({ ...c.options, transport });
  const writing = assert.rejects(store.pin(c.files, c.job, signal()), { name: 'TimeoutError' });
  while (submitted.length < 2) await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(120_000);
  await writing;
  assert.ok(submitted.every(s => s.aborted));
  const inventory = await store.inventory(c.job);
  assert.equal(inventory.ready, false);
  assert.equal(inventory.attemptedStores, 2);
  assert.equal(Object.keys(inventory.pending).length, 2);
  assert.equal(Object.keys(inventory.receipts).length, 0);
  await assert.rejects(store.pin(c.files, c.job, signal()), /unresolved/i);
  assert.equal(submitted.length, 2, 'Unknown transactions are not resubmitted after a longer deadline');
});

test('complete release exceeds canary file/block limits and retains inventory after restart', async t => {
  const c = await fixture(t, 45);
  assert.ok(c.files.length > 64 && c.graph.blocks.length > 128);
  const root = await c.store.pin(c.files, c.job, signal());
  assert.equal(root, c.graph.root);
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  const reopened = createBulletinMediaStore(c.options);
  const inventory = await reopened.inventory(c.job);
  assert.equal(inventory.ready, true);
  assert.equal(inventory.blocks.length, c.graph.blocks.length);
  assert.equal(Object.keys(inventory.receipts).length, inventory.blocks.length);
  assert.deepEqual(inventory.scope, c.scope);
  assert.equal(inventory.attemptedStores, c.graph.blocks.length);
  assert.equal(inventory.attemptedBytes, c.graph.bytes);
  const child = execFileSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--input-type=module',
      '-e',
      `
    import { createBulletinMediaStore } from ${JSON.stringify(new URL('./bulletinMedia.ts', import.meta.url).href)};
    const store = createBulletinMediaStore({ directory: process.argv[1], identity: ${JSON.stringify(identity)}, budget: ${JSON.stringify(budget)}, transport: ${JSON.stringify(identity)} });
    const job = await store.inventory(process.argv[2]);
    console.log(JSON.stringify({ root: job.root, ready: job.ready, blocks: job.blocks.length }));
  `,
      c.directory,
      c.job
    ],
    { encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 20_000 }
  );
  assert.deepEqual(JSON.parse(child), { root, ready: true, blocks: c.graph.blocks.length });
  const bytes = await readFile(join(c.directory, `${c.job}.json`));
  assert.ok(!bytes.includes(c.key) && !bytes.includes(Buffer.from(c.key.toString('hex'))));
  await reopened.pin([...c.files].reverse(), c.job, signal());
  assert.equal(c.transport.writes.length, c.graph.blocks.length, 'Verified existing graph must not be stored twice');
});

test('lost acknowledgement reconciles the same job; another job cannot reuse the uncertain account', async t => {
  const c = await fixture(t);
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    const receipt = await store(block, intent);
    if (c.transport.writes.length === 3) throw new Error('Lost acknowledgement');
    return receipt;
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Lost acknowledgement/);
  assert.equal((await c.store.inventory(c.job)).ready, false);
  assert.ok(Object.keys((await c.store.inventory(c.job)).pending).length);
  await assert.rejects(c.store.pin(c.files, `stream-${randomUUID()}`, signal()), /needs reconciliation/);
  c.transport.store = store;
  const reopened = createBulletinMediaStore(c.options);
  await reopened.pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  assert.equal(new Set(c.transport.writes).size, c.transport.writes.length);
  assert.deepEqual((await reopened.inventory(c.job)).pending, {});
});

test('missing uncertain writes are not replayed, even for an untrusted definitelyNotSubmitted flag', async t => {
  const c = await fixture(t);
  let calls = 0;
  c.transport.store = async () => {
    calls++;
    throw Object.assign(new Error('Unknown broadcast outcome'), { definitelyNotSubmitted: true });
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()));
  const before = await c.store.inventory(c.job);
  const attempted = calls;
  await assert.rejects(createBulletinMediaStore(c.options).pin(c.files, c.job, signal()), /Submission unresolved/);
  assert.equal(calls, attempted);
  assert.ok(before.attemptedStores >= attempted, 'Never-invoked reservations also conservatively consume attempt budget');
  assert.ok(Object.keys(before.pending).length);
});

test('journal binding rejects changed ciphertext, job scope, budget, account and network without further writes', async t => {
  const c = await fixture(t);
  await c.store.pin(c.files, c.job, signal());
  const count = c.transport.writes.length;
  const changed = c.files.map(f => ({ ...f, bytes: Buffer.from(f.bytes) }));
  changed.find(f => f.path === '96/segment-000.bin')!.bytes[0] ^= 1;
  await assert.rejects(c.store.pin(changed, c.job, signal()), /identity, budget or pipeline changed/);
  await assert.rejects(
    createBulletinMediaStore({ ...c.options, budget: { ...budget, maxTransactions: 4095 } }).pin(c.files, c.job, signal()),
    /identity, budget or pipeline changed/
  );
  assert.throws(() => createBulletinMediaStore({ ...c.options, identity: { ...identity, account: 'other' } }), /identity mismatch/);
  assert.throws(() => createBulletinMediaStore({ ...c.options, identity: { ...identity, genesis: `0x${'44'.repeat(32)}` } }), /identity mismatch/);
  await assert.rejects(c.store.pin(c.files, '../escape', signal()));
  assert.equal(c.transport.writes.length, count);
});

test('missing ownership/journals, unsafe state permissions and stale writer locks fail closed', async t => {
  const c = await fixture(t);
  await c.store.pin(c.files, c.job, signal());
  await assert.rejects(initializeBulletinMediaStore(c.directory, identity), /EEXIST/);
  await writeFile(join(c.directory, 'writer.lock'), 'operator must reconcile crashed writer', { mode: 0o600 });
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /EEXIST/);
  await rm(join(c.directory, 'writer.lock')); // Controlled test operator, never automatic recovery.
  await rm(join(c.directory, `${c.job}.json`));
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /journal is missing/);
  await chmod(join(c.directory, 'owner.json'), 0o644);
  await assert.rejects(c.store.inventory(c.job), /state file/);
  await rm(join(c.directory, 'owner.json'));
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /ENOENT/);
});

test('quota/authorization and all-children retention are checked before readiness', async t => {
  const c = await fixture(t);
  const available = { ...c.transport.authorization };
  c.transport.authorization.remainingTransactions = c.graph.blocks.length * 2 - 1;
  c.transport.authorization.remainingBytes = c.graph.bytes - 2;
  c.transport.authorization.remainingRenewBytes = c.graph.bytes - 3;
  await assert.rejects(c.store.pin(c.files, c.job, signal()), {
    code: 'STREAMING_PUBLICATION_CAPACITY',
    capacity: { ...identity, kind: 'bulletin-quota', transactions: 1, storageBytes: '2', renewalBytes: '3' }
  });
  assert.equal(c.transport.writes.length, 0);
  c.transport.authorization = { ...available, expiresAt: c.transport.head + 50 };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), {
    code: 'STREAMING_PUBLICATION_CAPACITY',
    capacity: { ...identity, kind: 'bulletin-authorization', minimumExpiryBlock: c.transport.head + budget.minimumLifetimeBlocks + 1 }
  });
  assert.equal(c.transport.writes.length, 0);
  c.transport.authorization = available;
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    const receipt = await store(block, intent);
    if (block.cid === c.graph.root) c.transport.stored.values().next().value!.receipt.expiresAt = c.transport.head + 50;
    return receipt;
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /retention/);
  assert.equal((await c.store.inventory(c.job)).ready, false);
});

test('unfinalized receipts and corrupt raw bytes cannot produce a ready directory', async t => {
  const c = await fixture(t);
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => ({ ...(await store(block, intent)), finalized: false }) as unknown as BulletinSubmissionReceipt;
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /finalized|readback differs/i);
  assert.equal((await c.store.inventory(c.job)).ready, false);
  const d = await fixture(t);
  const read = d.transport.readBlock.bind(d.transport);
  d.transport.readBlock = async cid => {
    const bytes = await read(cid);
    bytes[0] ^= 1;
    return bytes;
  };
  await assert.rejects(d.store.pin(d.files, d.job, signal()), /CID does not match/);
  assert.equal((await d.store.inventory(d.job)).ready, false);
});

test('exclusive writer and cancellation do not turn an in-flight broadcast into a retry', async t => {
  const c = await fixture(t);
  let started!: () => void;
  const entered = new Promise<void>(resolve => (started = resolve));
  c.transport.store = async () => {
    started();
    return new Promise(() => undefined);
  };
  const abort = new AbortController();
  const first = c.store.pin(c.files, c.job, abort.signal);
  const rejected = assert.rejects(first, { name: 'AbortError' });
  await entered;
  await assert.rejects(createBulletinMediaStore(c.options).pin(c.files, c.job, signal()), /EEXIST/);
  abort.abort();
  await rejected;
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Submission unresolved/);
});

test('Web route delivers verified ciphertext selectively, denies arbitrary paths and rechecks the active catalog', async t => {
  const c = await fixture(t, 2, 256 * 1024 + 17);
  await c.store.pin(c.files, c.job, signal());
  c.transport.reads.length = 0;
  const reader = createBulletinMediaReader(cid => c.transport.readBlock(cid));
  const app = Fastify();
  t.after(() => app.close());
  let active = true;
  const catalog = {
    getSnapshot: () => ({ releases: [{ active, encrypted: true, audioRef: `dotify:enc:v3:key-v2:ipfs://${c.graph.root}` }] }) as CatalogSnapshot
  };
  await app.register(createMediaRoutes({ catalog, reader }));
  const prefix = `/api/media/${c.graph.root}/stream/`;
  const manifestResponse = await app.inject(prefix + 'manifest.json');
  assert.equal(manifestResponse.statusCode, 200);
  const manifest = parseStreamingManifest(manifestResponse.rawPayload);
  verifyStreamingManifest(manifest, c.key, c.scope);
  const object = manifest.renditions[0].segments[0];
  const response = await app.inject(prefix + object.path);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(response.rawPayload, c.files.find(f => f.path === object.path)!.bytes);
  assert.equal(decryptStreamingObject(response.rawPayload, c.key, manifest, object).length, 256 * 1024 + 17);
  const reads = c.transport.reads.length;
  for (const path of ['archive/master.bin', '96/segment-256.bin', 'manifest.json?key=secret', '../manifest.json'])
    assert.equal((await app.inject(prefix + path)).statusCode, 404);
  assert.equal((await app.inject({ url: prefix + object.path, headers: { range: 'bytes=0-1' } })).statusCode, 404);
  active = false;
  assert.equal((await app.inject(prefix + object.path)).statusCode, 404);
  assert.equal(c.transport.reads.length, reads, 'Denied route must not read any block');
  const master = c.files.find(file => file.path === 'archive/master.bin')!.bytes;
  const archiveBlock = c.graph.blocks.find(block => block.codec === 0x55 && Buffer.from(block.bytes).equals(master));
  assert.ok(archiveBlock, 'Fixture archive must resolve to a raw block');
  assert.ok(!c.transport.reads.includes(archiveBlock.cid), 'Streaming must not read the archive raw block');
});

test('Web reader rejects corruption and bounds concurrent/aborted reads even for an unresponsive transport', async t => {
  const c = await fixture(t);
  await c.store.pin(c.files, c.job, signal());
  const corrupt = createBulletinMediaReader(async cid => {
    const bytes = await c.transport.readBlock(cid);
    bytes[0] ^= 1;
    return bytes;
  });
  await assert.rejects(corrupt.read(`${c.graph.root}/manifest.json`), /could not/);
  const abort = new AbortController();
  const reader = createBulletinMediaReader(() => new Promise(() => undefined));
  const a = reader.read(`${c.graph.root}/manifest.json`, abort.signal),
    b = reader.read(`${c.graph.root}/96/init.bin`, abort.signal);
  const cancelled = [assert.rejects(a, { name: 'AbortError' }), assert.rejects(b, { name: 'AbortError' })];
  await assert.rejects(reader.read(`${c.graph.root}/160/init.bin`), /busy/);
  abort.abort();
  await Promise.all(cancelled);
  await assert.rejects(reader.read(`${c.graph.root}/archive/master.bin`), /could not/);
});

test('manifest layout validation rejects plaintext extras, missing objects and cancelled graph creation', async t => {
  const c = await fixture(t);
  await assert.rejects(buildBulletinMediaGraph([...c.files, { path: 'key.bin', bytes: c.key }], signal()), /Unexpected/);
  await assert.rejects(
    buildBulletinMediaGraph(
      c.files.filter(f => f.path !== 'archive/master.bin'),
      signal()
    ),
    /files|missing/
  );
  await assert.rejects(buildBulletinMediaGraph([...c.files.slice(0, -1), c.files[0]], signal()), /Duplicate/);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(buildBulletinMediaGraph(c.files, abort.signal), { name: 'AbortError' });
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => {
    resolve = r;
  });
  return { promise, resolve };
}

test('two writes overlap only after fsynced nonce intents; parents verify children and root is last', { timeout: 20000 }, async t => {
  const c = await fixture(t, 4, 4096);
  const gate = deferred(),
    entered = deferred();
  t.after(() => gate.resolve());
  const store = c.transport.store.bind(c.transport);
  let active = 0,
    peak = 0,
    bytes = 0,
    peakBytes = 0;
  const nonces: number[] = [];
  c.transport.store = async (block, intent) => {
    nonces.push(intent.nonce);
    const [journal, owner] = await Promise.all([readFile(join(c.directory, `${c.job}.json`), 'utf8'), readFile(join(c.directory, 'owner.json'), 'utf8')]);
    const state = JSON.parse(journal),
      account = JSON.parse(owner);
    assert.equal(state.pending[block.cid].nonce, intent.nonce);
    assert.ok(state.nextNonce > intent.nonce && account.nextNonce > intent.nonce);
    assert.equal(account.activeJob, c.job);
    active++;
    bytes += block.bytes.length;
    peak = Math.max(peak, active);
    peakBytes = Math.max(peakBytes, bytes);
    if (active === 2) entered.resolve();
    await gate.promise;
    if (block.codec === dagPB.code) {
      for (const link of dagPB.decode(block.bytes).Links) assert.ok(await c.transport.lookup(link.Hash.toString()), 'No unconfirmed child');
    }
    if (block.cid === c.graph.root) assert.equal(c.transport.stored.size, c.graph.blocks.length - 1);
    try {
      return await store(block, intent);
    } finally {
      active--;
      bytes -= block.bytes.length;
    }
  };
  const writing = c.store.pin(c.files, c.job, signal());
  await entered.promise;
  assert.equal(Object.keys((await c.store.inventory(c.job)).pending).length, 2);
  gate.resolve();
  await writing;
  assert.equal(peak, 2);
  assert.ok(peakBytes <= 512 * 1024);
  assert.deepEqual(
    nonces,
    c.graph.blocks.map((_, index) => 10 + index)
  );
  assert.equal(c.transport.writes.at(-1), c.graph.root);
});

test('out-of-order confirmation and a lost acknowledgement drain the sibling before failure, then resume', { timeout: 20000 }, async t => {
  const c = await fixture(t);
  const entered = deferred(),
    failed = deferred(),
    release = deferred();
  t.after(() => release.resolve());
  const store = c.transport.store.bind(c.transport);
  let calls = 0,
    settled = false;
  c.transport.store = async (block, intent) => {
    const index = calls++;
    if (index === 0) {
      await entered.promise;
      const receipt = await store(block, intent);
      failed.resolve();
      throw new Error(`Lost acknowledgement for ${receipt.nonce}`);
    }
    entered.resolve();
    await release.promise;
    return store(block, intent);
  };
  const writing = c.store.pin(c.files, c.job, signal()).finally(() => {
    settled = true;
  });
  const rejected = assert.rejects(writing, /Lost acknowledgement/);
  await failed.promise;
  await new Promise(r => setImmediate(r));
  assert.equal(settled, false);
  await assert.rejects(createBulletinMediaStore(c.options).pin(c.files, c.job, signal()), /EEXIST/);
  release.resolve();
  await rejected;
  assert.equal(calls, 2);
  const state = await c.store.inventory(c.job);
  assert.equal(Object.keys(state.pending).length, 1);
  assert.equal(Object.keys(state.receipts).length, 1);
  c.transport.store = store;
  await createBulletinMediaStore(c.options).pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
  assert.equal(new Set(c.transport.submissions.keys()).size, c.graph.blocks.length);
});

test('a CID stored elsewhere cannot resolve our pending sender/nonce; stale or external nonce progress fails closed', async t => {
  const c = await fixture(t);
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    await store(block, intent);
    throw new Error('Lost acknowledgement');
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Lost acknowledgement/);
  const state = await c.store.inventory(c.job);
  const calls = c.transport.writes.length;
  const lookup = c.transport.lookupSubmission.bind(c.transport);
  c.transport.lookupSubmission = async () => null;
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Submission unresolved/);
  c.transport.lookupSubmission = async intent => ({ ...(await lookup(intent))!, account: 'other-sender' });
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /identity mismatch/);
  c.transport.lookupSubmission = lookup;
  c.transport.nonce++;
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /nonce differs/);
  assert.equal(c.transport.writes.length, calls);
  assert.ok(Object.keys(state.pending).length);
  const d = await fixture(t);
  d.transport.nextNonce = async () => ({ nonce: 10, head: d.transport.head - 1 });
  await assert.rejects(d.store.pin(d.files, d.job, signal()), /stale/);
  assert.equal(d.transport.writes.length, 0);
});

test('account cursor rejects reuse but accepts finalized DotNS progress between fully settled jobs', async t => {
  const c = await fixture(t);
  await c.store.pin(c.files, c.job, signal());
  const count = c.transport.writes.length;
  const changed = c.files.map(f => ({ ...f, bytes: Buffer.from(f.bytes) }));
  changed.find(f => f.path === '96/segment-000.bin')!.bytes[0] ^= 1;
  c.transport.nonce--;
  const nextJob = `stream-${randomUUID()}`;
  await assert.rejects(c.store.pin(changed, nextJob, signal()), /nonce differs/);
  assert.equal(c.transport.writes.length, count);
  c.transport.nonce++;
  await c.store.pin(changed, nextJob, signal());
  assert.equal(c.transport.nonce, 10 + c.transport.writes.length);
  c.transport.nonce += 2; // Two finalized DotNS operations while no job is active.
  changed.find(f => f.path === '96/segment-001.bin')!.bytes[0] ^= 1;
  await c.store.pin(changed, `stream-${randomUUID()}`, signal());
  assert.equal(c.transport.nonce, 12 + c.transport.writes.length);
});

test('pipeline byte limits, immutable settings and nonce exhaustion reject before additional stores', async t => {
  const c = await fixture(t, 2, 4096);
  for (const pipeline of [{ concurrency: 0 }, { concurrency: 5 }, { maxInFlightBytes: 2 * 1024 * 1024 }]) {
    assert.throws(() => createBulletinMediaStore({ ...c.options, pipeline }));
  }
  await assert.rejects(createBulletinMediaStore({ ...c.options, pipeline: { maxInFlightBytes: 100 } }).pin(c.files, c.job, signal()), /in-flight/);
  assert.equal(c.transport.writes.length, 0);
  const cap = Math.max(...c.graph.blocks.map(b => b.bytes.length));
  let active = 0,
    activeBytes = 0,
    peakBytes = 0;
  const waves = new Map<number, { bytes: number; count: number }>();
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    // The finalized pre-submission head identifies this fixture's wave even
    // when disk writes let an earlier sibling finish before another enters.
    const { afterBlock } = intent as Parameters<BulletinMediaTransport['store']>[1];
    assert.ok(Number.isSafeInteger(afterBlock));
    const wave = waves.get(afterBlock) ?? { bytes: 0, count: 0 };
    wave.bytes += block.bytes.length;
    wave.count++;
    waves.set(afterBlock, wave);
    assert.ok(wave.bytes <= cap && wave.count <= 4, 'Assigned wave exceeds its byte or concurrency limit');
    active++;
    activeBytes += block.bytes.length;
    peakBytes = Math.max(peakBytes, activeBytes);
    try {
      // Four small siblings may fit. Check the actual byte bound at EVERY
      // entry instead of inferring it from a timing-dependent call count.
      assert.ok(active <= 4, 'Store concurrency exceeds its configured limit');
      assert.ok(activeBytes <= cap, 'In-flight store bytes exceed their configured limit');
      await new Promise(r => setImmediate(r));
      return await store(block, intent);
    } finally {
      active--;
      activeBytes -= block.bytes.length;
    }
  };
  await createBulletinMediaStore({ ...c.options, pipeline: { concurrency: 4, maxInFlightBytes: cap } }).pin(c.files, c.job, signal());
  assert.equal(active, 0);
  assert.equal(activeBytes, 0);
  assert.equal(peakBytes, cap, 'Exercise the full byte cap without exceeding it');
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /pipeline changed/);
  const d = await fixture(t);
  d.transport.nonce = 0xffffffff;
  await assert.rejects(d.store.pin(d.files, d.job, signal()), /range exhausted/);
  assert.equal(d.transport.writes.length, 0);
});

test('cancellation with two in-flight stores keeps both nonces and blocks another job even after a late commit', { timeout: 20000 }, async t => {
  const c = await fixture(t);
  const entered = deferred(),
    release = deferred(),
    late = deferred();
  t.after(() => release.resolve());
  const store = c.transport.store.bind(c.transport);
  let calls = 0,
    done = 0;
  c.transport.store = async (block, intent) => {
    if (++calls === 2) entered.resolve();
    await release.promise; // Model an uncooperative, already-broadcast transport.
    const result = await store(block, intent);
    if (++done === 2) late.resolve();
    return result;
  };
  const abort = new AbortController();
  const rejected = assert.rejects(c.store.pin(c.files, c.job, abort.signal), { name: 'AbortError' });
  await entered.promise;
  abort.abort();
  await rejected;
  const inventory = await c.store.inventory(c.job);
  assert.equal(Object.keys(inventory.pending).length, 2);
  await assert.rejects(c.store.pin(c.files, `stream-${randomUUID()}`, signal()), /needs reconciliation/);
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Submission unresolved/);
  release.resolve();
  await late.promise;
  assert.deepEqual((await c.store.inventory(c.job)).pending, inventory.pending, 'Late tasks do not mutate the journal');
  c.transport.store = store;
  await c.store.pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
});

test('failure while persisting a sibling intent stops admission and preserves conservative attempt accounting', { timeout: 20000 }, async t => {
  const c = await fixture(t);
  const paused = deferred(),
    release = deferred(),
    fail = deferred();
  t.after(() => {
    release.resolve();
    fail.resolve();
  });
  const original = fsPromises.open;
  let pausedOnce = false,
    calls = 0;
  const mock = t.mock.method(fsPromises, 'open', async (...args: Parameters<typeof fsPromises.open>) => {
    const handle = await original(...args);
    if (String(args[0]).startsWith(c.directory) && String(args[0]).endsWith('.tmp')) {
      const write = handle.writeFile.bind(handle);
      handle.writeFile = async (...values: Parameters<typeof handle.writeFile>) => {
        await write(...values);
        const data = JSON.parse(String(values[0]));
        if (!pausedOnce && data.pending && Object.values(data.pending).some(p => (p as { nonce: number }).nonce === 11)) {
          pausedOnce = true;
          paused.resolve();
          await release.promise;
        }
      };
    }
    return handle;
  });
  syncBuiltinESMExports();
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    calls++;
    await fail.promise;
    await store(block, intent);
    throw new Error('First submission interrupted');
  };
  try {
    const rejected = assert.rejects(c.store.pin(c.files, c.job, signal()), /First submission interrupted/);
    await paused.promise;
    fail.resolve();
    await new Promise(r => setImmediate(r));
    release.resolve();
    await rejected;
    assert.equal(calls, 1, 'Never submit the reserved sibling after a known failure');
    const state = await c.store.inventory(c.job);
    assert.deepEqual(
      Object.values(state.pending).map(p => p.nonce),
      [10]
    );
    assert.equal(state.nextNonce, 11);
    assert.equal(state.attemptedStores, 2, 'The never-invoked reservation still consumes allowance');
    c.transport.store = store;
    await c.store.pin(c.files, c.job, signal());
    assert.equal(c.transport.writes.length, c.graph.blocks.length);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test('a fresh process resolves multiple pending nonces and continues without duplicate remote stores', { timeout: 30000 }, async t => {
  const c = await fixture(t);
  const store = c.transport.store.bind(c.transport),
    entered = deferred();
  let calls = 0;
  c.transport.store = async (block, intent) => {
    if (++calls === 1) await entered.promise;
    else entered.resolve();
    await store(block, intent);
    throw new Error('Lost acknowledgement');
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Lost acknowledgement/);
  assert.equal(Object.keys((await c.store.inventory(c.job)).pending).length, 2);
  const snapshot = join(c.root, 'remote-model.json');
  await writeFile(
    snapshot,
    JSON.stringify({
      head: c.transport.head,
      nonce: c.transport.nonce,
      authorization: c.transport.authorization,
      submissions: [...c.transport.submissions],
      writes: c.transport.writes,
      stored: [...c.transport.stored].map(([cid, entry]) => [cid, { receipt: entry.receipt, bytes: Buffer.from(entry.block.bytes).toString('base64') }]),
      files: c.files.map(file => ({ path: file.path, bytes: Buffer.from(file.bytes).toString('base64') }))
    })
  );
  const result = execFileSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      '--input-type=module',
      '-e',
      `
    import assert from 'node:assert/strict';
    import { readFile } from 'node:fs/promises';
    import { createBulletinMediaStore } from ${JSON.stringify(new URL('./bulletinMedia.ts', import.meta.url).href)};
    globalThis.fetch = () => { throw new Error('Network forbidden in offline model'); };
    const model = JSON.parse(await readFile(process.argv[1], 'utf8'));
    const blocks = new Map(model.stored), submissions = new Map(model.submissions);
    const transport = {
      ...${JSON.stringify(identity)},
      async status() { return { head: model.head, authorization: model.authorization }; },
      async nextNonce() { return { nonce: model.nonce, head: model.head }; },
      async lookupSubmission({ nonce }) { return submissions.get(nonce) ?? null; },
      async lookup(cid) { return blocks.get(cid)?.receipt ?? null; },
      async readBlock(cid) { return Buffer.from(blocks.get(cid).bytes, 'base64'); },
      async store(block, { nonce }) {
        assert.ok(!submissions.has(nonce) && !blocks.has(block.cid), 'No repeated nonce or CID');
        model.head++;
        const receipt = { cid: block.cid, bytes: block.bytes.length, block: model.head, index: model.writes.length, expiresAt: model.head + 50000, finalized: true };
        model.writes.push(block.cid);
        blocks.set(block.cid, { receipt, bytes: Buffer.from(block.bytes).toString('base64') });
        const result = { ...receipt, nonce, account: this.account };
        submissions.set(nonce, result);
        while (submissions.has(model.nonce)) model.nonce++;
        model.authorization.remainingTransactions--;
        model.authorization.remainingBytes -= block.bytes.length;
        return result;
      }
    };
    const store = createBulletinMediaStore({ directory: process.argv[2], identity: ${JSON.stringify(identity)}, transport, budget: ${JSON.stringify(budget)} });
    const root = await store.pin(model.files.map(f => ({ ...f, bytes: Buffer.from(f.bytes, 'base64') })), process.argv[3], new AbortController().signal);
    const inventory = await store.inventory(process.argv[3]);
    console.log(JSON.stringify({ root, ready: inventory.ready, writes: model.writes.length, unique: new Set(model.writes).size, nonce: model.nonce }));
  `,
      snapshot,
      c.directory,
      c.job
    ],
    { encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 20000 }
  );
  assert.deepEqual(JSON.parse(result), {
    root: c.graph.root,
    ready: true,
    writes: c.graph.blocks.length,
    unique: c.graph.blocks.length,
    nonce: 10 + c.graph.blocks.length
  });
});

test('an explicit 16-write window persists every intent before sending and bounds all proof reads to two', { timeout: 30000 }, async t => {
  const c = await fixture(t, 12),
    gate = deferred();
  const pipeline = { concurrency: 2, maxInFlightBytes: 512 * 1024, writeWindow: { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 } };
  const store = c.transport.store.bind(c.transport),
    lookup = c.transport.lookup.bind(c.transport),
    read = c.transport.readBlock.bind(c.transport);
  let active = 0,
    peak = 0,
    entered = 0,
    reads = 0,
    peakReads = 0;
  const boundedRead = async <T>(run: () => Promise<T>) => {
    peakReads = Math.max(peakReads, ++reads);
    try {
      await new Promise<void>(r => setImmediate(r));
      return await run();
    } finally {
      reads--;
    }
  };
  c.transport.lookup = cid => boundedRead(() => lookup(cid));
  c.transport.readBlock = cid => boundedRead(() => read(cid));
  c.transport.store = async (block, intent) => {
    peak = Math.max(peak, ++active);
    const journal = JSON.parse(await readFile(join(c.directory, `${c.job}.json`), 'utf8'));
    assert.equal(journal.pending[block.cid].nonce, intent.nonce);
    const owner = JSON.parse(await readFile(join(c.directory, 'owner.json'), 'utf8'));
    assert(owner.nextNonce > intent.nonce && journal.nextNonce > intent.nonce);
    if (++entered === 16) gate.resolve();
    try {
      await gate.promise;
      return await store(block, intent);
    } finally {
      active--;
    }
  };
  t.after(() => gate.resolve());
  const media = createBulletinMediaStore({ ...c.options, pipeline });
  assert.equal(await media.pin(c.files, c.job, signal()), c.graph.root);
  assert.equal(peak, 16);
  assert(peakReads <= 2);
  assert.equal(c.transport.writes.at(-1), c.graph.root);
  assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
  const inventory = await media.inventory(c.job);
  assert(inventory.ready);
  assert.deepEqual(inventory.pipeline, pipeline);
  assert.deepEqual(inventory.pending, {});
  await assert.rejects(createBulletinMediaStore({ ...c.options }).pin(c.files, c.job, signal()), /pipeline changed/);
});

test('the live writer uses fewer dependency waves while retaining original journal order and ready-job reuse', { timeout: 30000 }, async t => {
  const c = await fixture(t, 23, 100, 2_302_865);
  const pipeline = { concurrency: 2, maxInFlightBytes: 524288, writeWindow: { concurrency: 16, maxInFlightBytes: 4194304 } };
  const nonce = c.transport.nextNonce.bind(c.transport),
    store = c.transport.store.bind(c.transport),
    waves = new Set<number>();
  let boundary = 0;
  c.transport.nextNonce = async () => {
    boundary++;
    return nonce();
  };
  c.transport.store = async (block, intent) => {
    const journal = JSON.parse(await readFile(join(c.directory, `${c.job}.json`), 'utf8'));
    assert.equal(journal.pending[block.cid].nonce, intent.nonce);
    const children =
      block.cid === c.graph.root
        ? c.graph.blocks.filter(b => b.cid !== block.cid).map(b => b.cid)
        : block.codec === dagPB.code
          ? dagPB.decode(block.bytes).Links.map(l => l.Hash.toString())
          : [];
    assert(
      children.every(cid => journal.receipts[cid]),
      'Every dependency is proven before the parent is submitted'
    );
    waves.add(boundary);
    return store(block, intent);
  };
  const media = createBulletinMediaStore({ ...c.options, pipeline });
  assert.equal(await media.pin(c.files, c.job, signal()), c.graph.root);
  assert.equal(c.graph.blocks.length, 88);
  assert.equal(waves.size, 8);
  const inventory = await media.inventory(c.job);
  assert.deepEqual(
    inventory.blocks,
    c.graph.blocks.map(b => ({ cid: b.cid, bytes: b.bytes.length }))
  );
  assert.deepEqual(inventory.pending, {});
  const count = c.transport.writes.length;
  assert.equal(await createBulletinMediaStore({ ...c.options, pipeline }).pin(c.files, c.job, signal()), c.graph.root);
  assert.equal(c.transport.writes.length, count, 'Reopening the ready job does not retune or replay writes');
});

test('a wide-window lost acknowledgement reconciles without resending, while a missing nonce blocks new writes', { timeout: 30000 }, async t => {
  for (const included of [true, false]) {
    const c = await fixture(t, 12),
      gate = deferred(),
      original = c.transport.store.bind(c.transport);
    const pipeline = { concurrency: 2, maxInFlightBytes: 512 * 1024, writeWindow: { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 } };
    let entered = 0;
    c.transport.store = async (block, intent) => {
      const first = ++entered === 1;
      if (entered === 16) gate.resolve();
      await gate.promise;
      if (first) {
        if (included) await original(block, intent);
        throw new Error('Unknown first outcome');
      }
      return original(block, intent);
    };
    t.after(() => gate.resolve());
    const media = createBulletinMediaStore({ ...c.options, pipeline });
    await assert.rejects(media.pin(c.files, c.job, signal()), /Unknown first outcome/);
    const failed = await media.inventory(c.job);
    assert(!failed.ready);
    assert.equal(Object.keys(failed.pending).length, 1);
    assert(!c.transport.stored.has(c.graph.root));
    c.transport.store = original;
    const restart = createBulletinMediaStore({ ...c.options, pipeline }),
      writes = c.transport.writes.length;
    if (included) {
      assert.equal(await restart.pin(c.files, c.job, signal()), c.graph.root);
      assert.equal(c.transport.writes.length, c.graph.blocks.length);
      assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
    } else {
      await assert.rejects(restart.pin(c.files, c.job, signal()), /Submission unresolved/);
      assert.equal(c.transport.writes.length, writes);
      assert.deepEqual((await restart.inventory(c.job)).pending, failed.pending);
    }
  }
});

test('cancelling sixteen outstanding stores preserves every unknown intent and refuses a blind retry', { timeout: 30000 }, async t => {
  const c = await fixture(t, 12),
    controller = new AbortController(),
    reason = new Error('Synthetic operator cancellation');
  const pipeline = { concurrency: 2, maxInFlightBytes: 512 * 1024, writeWindow: { concurrency: 16, maxInFlightBytes: 4 * 1024 * 1024 } };
  let submitted = 0;
  const transport: BulletinMediaTransport = Object.assign(Object.create(c.transport), {
    store: async (_block: BulletinBlock, _intent: unknown, bounded: AbortSignal) =>
      new Promise((_resolve, reject) => {
        bounded.addEventListener('abort', () => reject(bounded.reason), { once: true });
        if (++submitted === 16) controller.abort(reason);
        if (bounded.aborted) reject(bounded.reason);
      })
  });
  const media = createBulletinMediaStore({ ...c.options, transport, pipeline });
  await assert.rejects(media.pin(c.files, c.job, controller.signal), e => e === reason);
  const inventory = await media.inventory(c.job);
  assert.equal(submitted, 16);
  assert.equal(Object.keys(inventory.pending).length, 16);
  assert(!inventory.ready);
  assert.equal(new Set(Object.values(inventory.pending).map(p => p.nonce)).size, 16);
  await assert.rejects(media.pin(c.files, c.job, signal()), /Submission unresolved/);
  assert.equal(submitted, 16);
});

test('a failed journal rename drains started writes and keeps the unsent nonce conservative', { timeout: 20000 }, async t => {
  const c = await fixture(t),
    entered = deferred(),
    release = deferred(),
    failedSave = deferred();
  t.after(() => release.resolve());
  const originalRename = fsPromises.rename;
  let injected = false,
    calls = 0,
    settled = false;
  const mock = t.mock.method(fsPromises, 'rename', async (...args: Parameters<typeof fsPromises.rename>) => {
    const [from, to] = args;
    if (!injected && String(to) === join(c.directory, `${c.job}.json`)) {
      const state = JSON.parse(await readFile(from, 'utf8'));
      if (Object.values(state.pending).some(p => (p as { nonce: number }).nonce === 11)) {
        injected = true;
        failedSave.resolve();
        throw new Error('Disk rename failed');
      }
    }
    return originalRename(from, to);
  });
  syncBuiltinESMExports();
  const store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    calls++;
    entered.resolve();
    await release.promise;
    return store(block, intent);
  };
  try {
    const writing = c.store.pin(c.files, c.job, signal()).finally(() => {
      settled = true;
    });
    const rejected = assert.rejects(writing, /Disk rename failed/);
    await entered.promise;
    await failedSave.promise;
    assert.equal(settled, false);
    await assert.rejects(c.store.pin(c.files, c.job, signal()), /EEXIST/);
    release.resolve();
    await rejected;
    assert.equal(calls, 1);
    assert.equal((await c.store.inventory(c.job)).nextNonce, 12);
    await assert.rejects(c.store.pin(c.files, c.job, signal()), /Submission unresolved/);
    assert.ok(!c.transport.stored.has(c.graph.root));
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
});

test('null failures and duplicate or malformed nonce journals never authorize a retry', async t => {
  const c = await fixture(t);
  c.transport.store = async () => {
    throw null;
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Unknown Bulletin publication failure/);
  const file = join(c.directory, `${c.job}.json`);
  const state = JSON.parse(await readFile(file, 'utf8'));
  const nonce = Object.values(state.pending)[0] as { nonce: number };
  const another = c.graph.blocks.find(block => !state.pending[block.cid])!;
  state.pending[another.cid] = { ...nonce };
  await writeFile(file, JSON.stringify(state));
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Duplicate pending nonce/);
});

test('v1 inventories are preserved and rejected rather than silently reset or upgraded', async t => {
  const c = await fixture(t);
  const file = join(c.directory, 'owner.json');
  const old = JSON.parse(await readFile(file, 'utf8'));
  old.schema = 'dotify.bulletin.media-owner.v1';
  delete old.nextNonce;
  const bytes = JSON.stringify(old);
  await writeFile(file, bytes);
  await assert.rejects(c.store.pin(c.files, c.job, signal()));
  await assert.rejects(initializeBulletinMediaStore(c.directory, identity), /EEXIST/);
  assert.equal(await readFile(file, 'utf8'), bytes);
  assert.equal(c.transport.writes.length, 0);
});

test('later nonce confirmation may finish first without admitting a parent or reusing its sequence number', { timeout: 20000 }, async t => {
  const c = await fixture(t),
    second = deferred();
  const store = c.transport.store.bind(c.transport);
  let calls = 0;
  c.transport.store = async (block, intent) => {
    const index = calls++;
    if (index === 0) await second.promise;
    const result = await store(block, intent);
    if (index === 1) {
      assert.equal(c.transport.nonce, 10, 'A later nonce cannot consume the missing earlier nonce');
      assert.equal(calls, 2, 'No next wave before both results are verified');
      assert.ok(!c.transport.stored.has(c.graph.root));
      second.resolve();
    }
    return result;
  };
  await c.store.pin(c.files, c.job, signal());
  assert.equal(c.transport.nonce, 10 + c.graph.blocks.length);
  assert.equal(c.transport.writes.at(-1), c.graph.root);
});

test('read-only recovery can finish a fully committed graph but cannot publish missing blocks', async t => {
  const c = await fixture(t),
    store = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    const result = await store(block, intent);
    if (block.cid === c.graph.root) throw new Error('Root acknowledgement lost');
    return result;
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /Root acknowledgement lost/);
  c.transport.writable = false;
  c.transport.store = async () => {
    throw new Error('No signing in read-only mode');
  };
  await c.store.pin(c.files, c.job, signal());
  assert.equal((await c.store.inventory(c.job)).ready, true);
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
  const d = await fixture(t);
  d.transport.writable = false;
  await assert.rejects(d.store.pin(d.files, d.job, signal()), /read-only/);
  assert.equal(d.transport.writes.length, 0);
});

test('an exact store allowance publishes all 16 blocks and permits a read-only repeat while reserving renewals', async t => {
  const c = await fixture(t);
  assert.equal(c.graph.blocks.length, 16);
  const options = { ...c.options, budget: { ...budget, maxTransactions: 16, maxBytes: c.graph.bytes } };
  const store = createBulletinMediaStore(options);
  c.transport.authorization.remainingTransactions = 32;
  c.transport.authorization.remainingBytes = c.graph.bytes;
  c.transport.authorization.remainingRenewBytes = c.graph.bytes;
  await store.pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, 16);
  assert.equal(c.transport.authorization.remainingTransactions, 16);
  assert.equal((await store.inventory(c.job)).attemptedStores, 16);
  await createBulletinMediaStore(options).pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, 16, 'A completed repeat must not replenish or consume store attempts');
  assert.equal((await store.inventory(c.job)).ready, true);
});

test('store allowance and live renewal quota each refuse admission before a write', async t => {
  for (const short of ['allowance', 'renewal-quota'] as const) {
    const c = await fixture(t);
    const store = createBulletinMediaStore({ ...c.options, budget: { ...budget, maxTransactions: c.graph.blocks.length - (short === 'allowance' ? 1 : 0) } });
    c.transport.authorization.remainingTransactions = c.graph.blocks.length * 2 - (short === 'renewal-quota' ? 1 : 0);
    await assert.rejects(store.pin(c.files, c.job, signal()), short === 'allowance' ? /allowance exhausted/ : /quota including renewal reserve/);
    assert.equal(c.transport.writes.length, 0);
    const inventory = await store.inventory(c.job);
    assert.equal(inventory.attemptedStores, 0);
    assert.deepEqual(inventory.pending, {});
  }
});

const shortage = () => new PublicationCapacityError({ kind: 'bulletin-quota', ...identity, transactions: 1, storageBytes: '0', renewalBytes: '0' });

const ownerOf = async (directory: string) => JSON.parse(await readFile(join(directory, 'owner.json'), 'utf8'));

function unsignedSession(t: TestContext, getUnsafeApi?: Parameters<typeof createPapiMediaTransport>[0]['client']['getUnsafeApi']) {
  let prompts = 0;
  const session = createPapiMediaTransport({
    client: {
      _request: async () => {
        throw Error('Offline test');
      },
      destroy() {},
      getUnsafeApi: () => {
        prompts++;
        if (getUnsafeApi) return getUnsafeApi();
        throw Error('Refused before transaction creation');
      }
    },
    identity,
    budget,
    signer: {
      account: identity.account,
      createTransaction: getTxCreator(new Uint8Array(32), 'Sr25519', () => {
        throw Error('No signature expected');
      })
    }
  });
  t.after(() => session.close());
  return { session, prompts: () => prompts };
}

for (const delayed of [false, true]) {
  test(
    delayed
      ? 'a finalized debit ahead of its watcher can resume at exact capacity without refilling or repeating a store'
      : 'final storage admission counts each outstanding sibling once at exact graph capacity',
    async t => {
      const c = await fixture(t);
      const original = c.transport.store.bind(c.transport);
      const ordered = new Map<number, () => Promise<BulletinSubmissionReceipt>>();
      const both = deferred(),
        debited = deferred();
      c.transport.authorization.remainingTransactions = c.graph.blocks.length * 2;
      c.transport.authorization.remainingBytes = c.graph.bytes;
      c.transport.authorization.remainingRenewBytes = c.graph.bytes;
      // Feed the real reservation queue and finality observer from the offline
      // ledger. Delay either the debit or just its notification to the watcher.
      const fakeApi = () => ({
        tx: {
          TransactionStorage: {
            store_with_cid_config: () => ({
              createSubmitAndWatch: (_signer: unknown, { nonce }: { nonce: number }) => ({
                subscribe(observer: { next(event: unknown): void; error(error: unknown): void }) {
                  if (nonce === 11) both.resolve();
                  const gate = nonce === 10 && !delayed ? both.promise : Promise.resolve();
                  void gate
                    .then(() => ordered.get(nonce)!())
                    .then(
                      async receipt => {
                        if (nonce === 10 && delayed) {
                          debited.resolve();
                          await both.promise;
                        }
                        observer.next({
                          type: 'finalized',
                          ok: true,
                          block: { number: receipt.block },
                          events: [{ type: 'TransactionStorage', value: { type: 'Stored', value: { index: receipt.index } } }]
                        });
                      },
                      error => observer.error(error)
                    );
                  return { unsubscribe() {} };
                }
              })
            })
          }
        }
      });
      const openSession = () => {
        const { session } = unsignedSession(t, fakeApi as unknown as Parameters<typeof createPapiMediaTransport>[0]['client']['getUnsafeApi']);
        let reads = 0;
        session.transport.status = async () => {
          if (delayed && ++reads === 2) await debited.promise;
          return c.transport.status();
        };
        session.transport.lookup = async cid => c.transport.lookup(cid);
        c.transport.store = async (block, intent) => {
          ordered.set(intent.nonce, () => original(block, intent));
          try {
            return await session.transport.store(block, intent, signal());
          } finally {
            if (intent.nonce === 11) both.resolve();
          }
        };
        return session;
      };
      let session = openSession();
      if (delayed) {
        // A grant snapshot can show the charge before the matching receipt.
        // The writer must first account for the earlier send and release only
        // unsigned siblings. A fresh session should need no additional quota.
        await assert.rejects(c.store.pin(c.files, c.job, signal()), PublicationCapacityError);
        assert.equal(session.attemptedTransactions, 1);
        assert.equal((await ownerOf(c.directory)).activeJob, null);
        const saved = await c.store.inventory(c.job);
        assert.equal(saved.nextNonce, 11);
        assert.deepEqual(saved.pending, {});
        assert.equal(Object.keys(saved.receipts).length, 1);
        session.close();
        session = openSession();
      }
      assert.equal(await c.store.pin(c.files, c.job, signal()), c.graph.root);
      assert.equal(session.attemptedTransactions, c.graph.blocks.length - Number(delayed));
      assert.equal(c.transport.writes.length, c.graph.blocks.length);
      assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
      assert.equal(c.transport.authorization.remainingTransactions, c.graph.blocks.length);
      assert.equal(c.transport.authorization.remainingBytes, 0);
      assert.equal(c.transport.authorization.remainingRenewBytes, c.graph.bytes);
    }
  );
}

test('progress reporting cannot strand a clean refusal between the two cursor saves', async t => {
  const c = await fixture(t);
  const admit = serializeStoreAdmission();
  let refused = false,
    observed = false;
  c.transport.store = async (_block, intent) => {
    await admit(intent, async () => {
      refused = true;
      throw shortage();
    });
    return assert.fail('quota was withdrawn');
  };
  const writer = createBulletinMediaStore({
    ...c.options,
    onProgress: () => {
      if (refused) {
        observed = true;
        throw Error('Progress unavailable');
      }
    }
  });
  await assert.rejects(writer.pin(c.files, c.job, signal()), PublicationCapacityError);
  assert.equal(observed, true);
  const owner = await ownerOf(c.directory);
  assert.equal(owner.activeJob, null);
  assert.equal(owner.nextNonce, 10);
  assert.deepEqual((await writer.inventory(c.job)).pending, {});
});

test('a late quota refusal cannot be replayed against a second call at the same nonce', async t => {
  const c = await fixture(t);
  const error = await serializeStoreAdmission()({ nonce: 10, afterBlock: c.transport.head }, async () => {
    throw shortage();
  }).catch(reason => reason);
  c.transport.store = async () => {
    throw error;
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), PublicationCapacityError);
  const saved = await c.store.inventory(c.job);
  assert.deepEqual(
    Object.values(saved.pending).map(p => p.nonce),
    [10]
  );
  assert.equal((await ownerOf(c.directory)).activeJob, c.job);
  await assert.rejects(createBulletinMediaStore(c.options).pin(c.files, c.job, signal()), /Submission unresolved/);
});

test('a late quota refusal cannot release a writer interrupted between the two cursor saves', async t => {
  const c = await fixture(t);
  const original = fsPromises.rename;
  const admit = serializeStoreAdmission();
  c.transport.store = async (_block, intent) => {
    await admit(intent, async () => {
      throw shortage();
    });
    return assert.fail('quota was withdrawn');
  };
  let interrupted = false;
  const mock = t.mock.method(fsPromises, 'rename', async (...args: Parameters<typeof fsPromises.rename>) => {
    const [from, to] = args;
    if (!interrupted && String(to) === join(c.directory, 'owner.json')) {
      const state = JSON.parse(await readFile(from, 'utf8'));
      if (state.activeJob === c.job && state.nextNonce === 10) {
        interrupted = true;
        throw Error('Could not commit the account cursor');
      }
    }
    return original(from, to);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(c.store.pin(c.files, c.job, signal()), /Could not commit/);
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(interrupted, true);
  const restart = createBulletinMediaStore(c.options);
  const owner = await ownerOf(c.directory);
  assert.equal(owner.activeJob, c.job);
  assert.ok(owner.nextNonce > 10, 'owner must retain its old barrier');
  assert.equal((await restart.inventory(c.job)).nextNonce, 10);
  await assert.rejects(restart.pin(c.files, c.job, signal()), /cursors differ/);
  await assert.rejects(restart.pin(c.files, `stream-${randomUUID()}`, signal()), /reconciliation/);
  assert.equal(c.transport.writes.length, 0);
});

test('a late quota refusal beside a timeout preserves exactly the outstanding submission through restart', async t => {
  const c = await fixture(t);
  mockDeadlineClock(t);
  const admit = serializeStoreAdmission();
  const original = c.transport.store.bind(c.transport);
  const rejected = deferred(),
    complete = deferred(),
    late = deferred();
  c.transport.store = async (block, intent) => {
    await admit(intent, async () => {
      if (intent.nonce === 11) {
        rejected.resolve();
        throw shortage();
      }
    });
    await complete.promise;
    const answer = await original(block, intent);
    late.resolve();
    return answer;
  };
  const writing = assert.rejects(c.store.pin(c.files, c.job, signal()), PublicationCapacityError);
  await rejected.promise;
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(120_000);
  await writing;
  const saved = await c.store.inventory(c.job);
  assert.deepEqual(
    Object.values(saved.pending).map(p => p.nonce),
    [10]
  );
  assert.equal(saved.attemptedStores, 1);
  assert.equal(saved.nextNonce, 11);
  assert.equal((await ownerOf(c.directory)).activeJob, c.job);
  complete.resolve();
  await late.promise;
  assert.deepEqual(await c.store.inventory(c.job), saved);
  c.transport.store = original;
  assert.equal(await createBulletinMediaStore(c.options).pin(c.files, c.job, signal()), c.graph.root);
  assert.equal(c.transport.writes.length, c.graph.blocks.length);
});

for (const mode of ['renewals', 'storage', 'only one store', 'closed'] as const) {
  test(`rechecks final storage admission for the whole graph before signing: ${mode}`, async t => {
    const c = await fixture(t);
    const { session, prompts } = unsignedSession(t);
    session.transport.status = async () => {
      const status = await c.transport.status();
      if (mode === 'renewals') status.authorization.remainingRenewBytes = c.graph.bytes - 1;
      if (mode === 'storage') status.authorization.remainingBytes = c.graph.bytes - 1;
      if (mode === 'only one store') status.authorization.remainingTransactions = 1;
      if (mode === 'closed') session.close();
      return status;
    };
    c.transport.store = async (block, intent) => session.transport.store(block, intent, signal());
    const rejected =
      mode === 'closed'
        ? /closed/i
        : {
            capacity: {
              ...identity,
              kind: 'bulletin-quota',
              transactions: mode === 'only one store' ? 2 * c.graph.blocks.length - 1 : 0,
              storageBytes: mode === 'storage' ? '1' : '0',
              renewalBytes: mode === 'renewals' ? '1' : '0'
            }
          };
    await assert.rejects(c.store.pin(c.files, c.job, signal()), rejected);
    assert.equal(prompts(), 0);
    assert.equal(session.attemptedTransactions, 0);
    const job = await c.store.inventory(c.job);
    if (mode === 'closed') assert.ok(Object.keys(job.pending).length > 0, 'An interrupted call cannot prove why its receipt is absent');
    else {
      assert.equal(job.attemptedStores, 0);
      assert.equal(job.attemptedBytes, 0);
      assert.equal((await ownerOf(c.directory)).activeJob, null);
    }
  });
}

test('a finalized watcher advances the grant floor before its CID lookup completes', async t => {
  const c = await fixture(t);
  const [first, second] = c.graph.blocks;
  const wave = c.transport.head;
  const reading = deferred(),
    release = deferred();
  const api = () => ({
    tx: {
      TransactionStorage: {
        store_with_cid_config: () => ({
          createSubmitAndWatch: (_: unknown, { nonce }: { nonce: number }) => ({
            subscribe(observer: { next(event: unknown): void }) {
              assert.equal(nonce, 10, 'older grant reached transaction creation');
              observer.next({
                type: 'finalized',
                ok: true,
                block: { number: wave + 5 },
                events: [{ type: 'TransactionStorage', value: { type: 'Stored', value: { index: 0 } } }]
              });
              return { unsubscribe() {} };
            }
          })
        })
      }
    }
  });
  const { session, prompts } = unsignedSession(t, api as unknown as Parameters<typeof createPapiMediaTransport>[0]['client']['getUnsafeApi']);
  session.transport.lookup = async cid => {
    reading.resolve();
    await release.promise;
    return { cid, block: wave + 5, index: 0, bytes: first.bytes.length, expiresAt: wave + 50000, finalized: true };
  };
  let reads = 0;
  session.transport.status = async () => {
    const status = await c.transport.status();
    if (++reads === 2) {
      await reading.promise;
      status.head = wave + 1;
      status.authorization.expiresAt = wave + budget.minimumLifetimeBlocks + 2;
    }
    return status;
  };
  const sent = session.transport.store(first, { nonce: 10, afterBlock: wave }, signal());
  try {
    await assert.rejects(session.transport.store(second, { nonce: 11, afterBlock: wave }, signal()), /stale store authorization/i);
    assert.equal(prompts(), 1);
    assert.equal(session.attemptedTransactions, 1);
  } finally {
    release.resolve();
    assert.equal((await sent).block, wave + 5);
  }
});

test('a late quota refusal holds all queued PAPI siblings before signing even when the grant rebounds', async t => {
  const c = await fixture(t);
  let reads = 0;
  const { session, prompts } = unsignedSession(t);
  let release!: () => void;
  const paused = new Promise<void>(resolve => {
    release = resolve;
  });
  session.transport.status = async () => {
    const observed = await c.transport.status();
    if (++reads === 1) {
      await paused;
      observed.authorization.remainingTransactions = 0;
    }
    return observed;
  };
  const writes = c.graph.blocks.slice(0, 2).map((block, i) => session.transport.store(block, { nonce: 10 + i, afterBlock: 1000 }, signal()));
  release();
  const results = await Promise.allSettled(writes);
  assert.equal(prompts(), 0);
  assert.equal(session.attemptedTransactions, 0);
  assert.equal(reads, 1);
  assert.ok(
    results.every(x => x.status === 'rejected' && x.reason instanceof PublicationCapacityError),
    'All already queued siblings must stop at the refused nonce'
  );
});

for (const mode of ['first', 'after one', 'lost reply', 'readback', 'cursor change'] as const) {
  test(`a late quota refusal preserves the exact graph and only releases an unsigned suffix: ${mode}`, async t => {
    const c = await fixture(t);
    const original = c.transport.store.bind(c.transport);
    const options = { ...c.options, budget: { ...budget, maxTransactions: c.graph.blocks.length, maxBytes: c.graph.bytes } };
    const store = createBulletinMediaStore(options);
    const accepted = mode === 'first' || mode === 'cursor change' ? 0 : 1;
    const ambiguous = mode === 'lost reply' || mode === 'readback';
    const admit = serializeStoreAdmission();
    let queued!: () => void;
    const second = new Promise<void>(resolve => {
      queued = resolve;
    });
    c.transport.store = async (block, intent) => {
      await admit(intent, async () => {
        if (intent.nonce === 10 + accepted) {
          queued();
          if (mode === 'cursor change') c.transport.nonce++;
          throw shortage();
        }
      });
      const receipt = await original(block, intent);
      if (ambiguous) await second;
      if (mode === 'lost reply') throw shortage();
      return receipt;
    };
    const read = c.transport.readBlock.bind(c.transport);
    if (mode === 'readback')
      c.transport.readBlock = async () => {
        throw shortage();
      };
    await assert.rejects(store.pin(c.files, c.job, signal()), mode === 'cursor change' ? /nonce/i : PublicationCapacityError);
    const state = await store.inventory(c.job);
    const owner = await ownerOf(c.directory);
    assert.equal(state.ready, false);
    assert.equal(state.attemptedStores, accepted);
    assert.equal(state.attemptedBytes, accepted ? c.transport.stored.get(c.transport.writes[0])!.block.bytes.length : 0);
    assert.deepEqual(
      Object.values(state.pending).map(p => p.nonce),
      ambiguous ? [10] : []
    );
    assert.equal(owner.nextNonce, 10 + accepted);
    assert.equal(state.nextNonce, owner.nextNonce);
    assert.equal(owner.activeJob, ambiguous || mode === 'cursor change' ? c.job : null);
    assert.equal(c.transport.writes.length, accepted);
    if (owner.activeJob) await assert.rejects(store.pin(c.files, `stream-${randomUUID()}`, signal()), /reconciliation/);
    if (mode === 'cursor change') return;
    c.transport.store = original;
    c.transport.readBlock = read;
    assert.equal(await createBulletinMediaStore(options).pin(c.files, c.job, signal()), c.graph.root);
    assert.equal(c.transport.writes.length, c.graph.blocks.length);
    assert.equal(new Set(c.transport.writes).size, c.graph.blocks.length);
    assert.equal((await store.inventory(c.job)).attemptedBytes, c.graph.bytes);
    assert.equal((await ownerOf(c.directory)).activeJob, null);
  });
}

test('exact account quota covers a bounded pipeline; changing quota halts before another wave', async t => {
  const c = await fixture(t);
  c.transport.authorization.remainingTransactions = 2 * c.graph.blocks.length;
  c.transport.authorization.remainingBytes = c.graph.bytes;
  c.transport.authorization.remainingRenewBytes = c.graph.bytes;
  await c.store.pin(c.files, c.job, signal());
  assert.equal(c.transport.authorization.remainingTransactions, c.graph.blocks.length);
  assert.equal(c.transport.authorization.remainingBytes, 0);
  const d = await fixture(t),
    store = d.transport.store.bind(d.transport);
  d.transport.store = async (block, intent) => {
    const result = await store(block, intent);
    d.transport.authorization.remainingTransactions = d.graph.blocks.length;
    return result;
  };
  await assert.rejects(d.store.pin(d.files, d.job, signal()), /quota/);
  assert.ok(d.transport.writes.length <= 2);
  assert.ok(!d.transport.stored.has(d.graph.root));
  assert.equal((await ownerOf(d.directory)).activeJob, null, 'a completed wave must not block other artists on a refill');
  d.transport.store = store;
  d.transport.authorization.remainingTransactions = 2 * d.graph.blocks.length;
  assert.equal(await createBulletinMediaStore(d.options).pin(d.files, d.job, signal()), d.graph.root);
  assert.equal(d.transport.writes.length, d.graph.blocks.length);
});

test('the last nonce observation cannot advance readiness past child retention expiry', async t => {
  const c = await fixture(t),
    nonce = c.transport.nextNonce.bind(c.transport);
  c.transport.nextNonce = async () => {
    if (c.transport.stored.size === c.graph.blocks.length) c.transport.head += 60000;
    return nonce();
  };
  await assert.rejects(c.store.pin(c.files, c.job, signal()), /retention/);
  assert.equal((await c.store.inventory(c.job)).ready, false);
});

test('complete release waves outlive the pilot deadline and report durable receipts, not pending attempts', async t => {
  const c = await fixture(t, 20);
  mockDeadlineClock(t);
  const updates: Array<{ storedBlocks: number; totalBlocks: number }> = [];
  const actualStore = c.transport.store.bind(c.transport);
  c.transport.store = async (block, intent) => {
    t.mock.timers.tick(10_000);
    return actualStore(block, intent);
  };
  const root = await createBulletinMediaStore({ ...c.options, publicationTimeoutMs: 2 * 60 * 60_000, onProgress: progress => updates.push(progress) }).pin(
    c.files,
    c.job,
    signal()
  );
  assert.equal(root, c.graph.root);
  assert.ok(c.transport.writes.length > 30, 'Synthetic waves must exceed five minutes');
  assert.equal(updates[0].storedBlocks, 0);
  assert.ok(updates.some(value => value.storedBlocks > 0 && value.storedBlocks < value.totalBlocks));
  assert.deepEqual(updates.at(-1), { storedBlocks: c.graph.blocks.length, totalBlocks: c.graph.blocks.length });
  assert.equal((await c.store.inventory(c.job)).ready, true);
});

test('compact layout is durable before the first intent and a lost acknowledgement resumes without another generation or nonce', async t => {
  const c = await fixture(t, 5, 1000);
  const buildGraph = buildBulletinCompactMediaGraph;
  const compact = await buildGraph(c.files, signal());
  const originalStore = c.transport.store.bind(c.transport);
  let first = true;
  t.mock.method(c.transport, 'store', async (block: BulletinBlock, intent: BulletinWriteIntent) => {
    const saved = jobSchema.parse(JSON.parse(await readFile(join(c.directory, c.job + '.json'), 'utf8')));
    assert.equal(saved.schema, 'dotify.bulletin.media-job.v3');
    assert.equal(bulletinInventoryLayout(saved), 'rendition-pack-v1');
    assert.equal(saved.root, compact.root);
    assert.equal(saved.generation, compact.generation);
    assert.equal(saved.pending[block.cid].nonce, intent.nonce);
    assert(saved.attemptedStores > 0);
    const receipt = await originalStore(block, intent);
    if (first) {
      first = false;
      throw new Error('lost compact acknowledgement');
    }
    return receipt;
  });
  const store = createBulletinMediaStore({ ...c.options, buildGraph });
  await assert.rejects(store.pin(c.files, c.job, signal()), /lost compact/);
  const pending = await store.inventory(c.job);
  assert(Object.keys(pending.pending).length > 0);
  const before = c.transport.writes.length;
  const pendingBytes = await readFile(join(c.directory, c.job + '.json'));
  await assert.rejects(
    createBulletinMediaStore({ ...c.options, buildGraph: async () => ({ ...compact, layout: 'unixfs-files-v1' }) }).pin(c.files, c.job, signal()),
    /storage layout changed/
  );
  assert.equal(c.transport.writes.length, before);
  assert.deepEqual(await readFile(join(c.directory, c.job + '.json')), pendingBytes);
  // A process restart reconstructs the same physical graph, and reconciles the
  // already broadcast nonce instead of storing those blocks a second time.
  const restarted = createBulletinMediaStore({ ...c.options, buildGraph });
  assert.equal(await restarted.pin(c.files, c.job, signal()), compact.root);
  const ready = await restarted.inventory(c.job);
  assert.equal(ready.generation, pending.generation);
  // A trailing reservation cancelled before broadcast stays charged under the
  // existing conservative budget rule. Restart must not refund that attempt.
  assert.equal(ready.attemptedStores, pending.attemptedStores + compact.blocks.length - before);
  assert.deepEqual(ready.pending, {});
  assert.equal(new Set(c.transport.writes).size, compact.blocks.length);
  assert.equal(c.transport.writes.length, compact.blocks.length);
  assert(before > 0);
  await restarted.pin(c.files, c.job, signal());
  assert.equal(c.transport.writes.length, compact.blocks.length);
});

test('saved compact and legacy jobs cannot switch layouts, even with otherwise identical graph bindings', async t => {
  for (const compact of [false, true]) {
    const c = await fixture(t);
    const buildGraph = compact ? buildBulletinCompactMediaGraph : buildBulletinMediaGraph;
    const graph = await buildGraph(c.files, signal());
    const store = createBulletinMediaStore({ ...c.options, buildGraph });
    await store.pin(c.files, c.job, signal());
    const journal = await readFile(join(c.directory, c.job + '.json'));
    const before = c.transport.writes.length;
    const changed = createBulletinMediaStore({
      ...c.options,
      buildGraph: async () => ({ ...graph, layout: compact ? 'unixfs-files-v1' : 'rendition-pack-v1' })
    });
    await assert.rejects(changed.pin(c.files, c.job, signal()), /storage layout changed/);
    assert.equal(c.transport.writes.length, before);
    assert.deepEqual(await readFile(join(c.directory, c.job + '.json')), journal);
    if (!compact) {
      const state = JSON.parse(journal.toString());
      assert.equal(state.schema, 'dotify.bulletin.media-job.v2');
      assert(!Object.hasOwn(state, 'layout'));
    }
  }
});
