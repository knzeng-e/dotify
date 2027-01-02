import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { blake2b } from '@noble/hashes/blake2';
import { initializeStreamingJobs, StreamingJobs, type StreamingJobDeps } from './streamingJobs.js';
import { decryptStreamingObject, parseStreamingManifest, verifyStreamingManifest } from './streamingFormat.js';
import { packStreamingBundle, unpackStreamingBundle } from './streamingBundle.js';
import type { PublicationTurn } from './streamingPublicationStore.js';
import { PinataError } from './pinata.js';
import { PublicationAdmissionError, PublicationBlockedError, PublicationCapacityError } from './publicationAdmission.js';
import { createStreamingWorkerClient } from './streamingWorkerClient.js';
const owner = `0x${'12'.repeat(20)}`,
  runtime = `0x${'34'.repeat(20)}`,
  cid = `Qm${'a'.repeat(44)}`;
function master() {
  const b = Buffer.alloc(48 * 1000 + 44);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(24000, 24);
  b.writeUInt32LE(48000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(b.length - 44, 40);
  return b;
}
const audio = master(),
  key = Buffer.alloc(32, 37);
const scope = {
  chainId: 420420417,
  runtimeAddress: runtime,
  contentHash: `0x${Buffer.from(blake2b(audio, { dkLen: 32 })).toString('hex')}`,
  keyVersion: 'dotify-content-key-v2'
};
const encoded = {
  durationSeconds: 1,
  integratedLufs: -20,
  gainDb: 1,
  renditions: ([96, 160, 320] as const).map(bitrateKbps => ({ bitrateKbps, init: Buffer.from('synthetic init'), segments: [Buffer.from('synthetic segment')] }))
};
async function fixture(work: (directory: string, deps: StreamingJobDeps) => Promise<void>) {
  const root = await mkdtemp(path.join(tmpdir(), 'dotify-jobs-test-')),
    directory = path.join(root, 'custody');
  try {
    await initializeStreamingJobs(directory);
    await work(directory, { directory, deriveKey: () => Buffer.from(key), authority: async () => true, transcode: async () => encoded, pin: async () => cid });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const input = { owner, scope, master: audio };
describe('durable streaming publications', () => {
  it('rejects unadmitted new work before key reservation, encoding or publication', async () =>
    fixture(async (directory, deps) => {
      const before = await readFile(path.join(directory, 'jobs.json'));
      const nonces = await readdir(path.join(directory, 'nonces'));
      const jobs = new StreamingJobs({
        ...deps,
        assertCanPrepare: async () => {
          throw new PublicationAdmissionError();
        },
        deriveKey: () => {
          throw new Error('must not derive a key');
        },
        transcode: async () => {
          throw new Error('must not encode');
        },
        pin: async () => {
          throw new Error('must not publish');
        }
      });
      await jobs.start(false);
      await assert.rejects(jobs.enqueue(input), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED' });
      assert.deepEqual(await readFile(path.join(directory, 'jobs.json')), before);
      assert.deepEqual(await readdir(path.join(directory, 'nonces')), nonces);
      assert.deepEqual(await readdir(path.join(directory, 'jobs')), []);
      await jobs.stop();
    }));

  it('retains admission failures across restart and refuses retry without changing saved ciphertext', async () =>
    fixture(async (directory, deps) => {
      const first = new StreamingJobs({
        ...deps,
        pin: async () => {
          throw new PublicationAdmissionError();
        }
      });
      await first.start(false);
      const job = await first.enqueue(input);
      await first.runNext();
      assert.equal(first.get(job.id, owner, scope.chainId)?.reason, 'PUBLICATION_NOT_ADMITTED');
      await first.stop();
      const before = await readFile(path.join(directory, 'jobs.json'));
      const restored = new StreamingJobs({
        ...deps,
        assertCanPrepare: async () => {
          throw new PublicationAdmissionError();
        }
      });
      await restored.start(false);
      assert.equal(restored.get(job.id, owner, scope.chainId)?.reason, 'PUBLICATION_NOT_ADMITTED');
      await assert.rejects(restored.retry(job.id, owner, scope.chainId), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED' });
      await assert.rejects(restored.enqueue(input), { code: 'STREAMING_PUBLICATION_NOT_ADMITTED' });
      assert.deepEqual(await readFile(path.join(directory, 'jobs.json')), before);
      assert((await readdir(path.join(directory, 'jobs', job.id))).length > 0);
      await restored.stop();
    }));
  it('retries after repeated quota failures without re-encoding or consuming the retry budget', async () =>
    fixture(async (_directory, deps) => {
      const capacity = {
        kind: 'bulletin-quota' as const,
        account: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
        genesis: `0x${'ab'.repeat(32)}`,
        transactions: 2,
        storageBytes: '0',
        renewalBytes: '255'
      };
      let refilled = false;
      let transcodes = 0;
      const jobs = new StreamingJobs({
        ...deps,
        transcode: async () => {
          transcodes++;
          return encoded;
        },
        pin: async () => {
          if (!refilled) throw new PublicationCapacityError(capacity);
          return cid;
        }
      });
      await jobs.start(false);
      try {
        const job = await jobs.enqueue(input);
        const view = () => jobs.get(job.id, owner, scope.chainId);
        for (let check = 0; check < 4; check++) {
          await jobs.runNext();
          assert.deepEqual(view()?.failure, { stage: 'storage', capacity });
          assert.equal(view()?.attempts, 0);
          assert.equal(jobs.get(job.id, runtime, scope.chainId), null);
          await jobs.retry(job.id, owner, scope.chainId);
        }
        refilled = true;
        await jobs.runNext();
        assert.equal(view()?.state, 'ready');
        assert.equal(transcodes, 1);
      } finally {
        await jobs.stop();
      }
    }));

  for (const route of ['retry', 'enqueue'] as const) {
    it(`yields to waiting artists on ${route} even across a restart and a repeated request`, async () =>
      fixture(async (directory, deps) => {
        const second = { owner: `0x${'56'.repeat(20)}`, scope: { ...scope, runtimeAddress: `0x${'78'.repeat(20)}` }, master: audio };
        const pinned: string[] = [];
        let encodes = 0;
        let refilled = false;
        const config: StreamingJobDeps = {
          ...deps,
          transcode: async () => {
            encodes++;
            return encoded;
          },
          pin: async (_files, name) => {
            if (!refilled && !pinned.length) {
              refilled = true;
              throw new PublicationCapacityError({ kind: 'release-slots', scope: 'artist' });
            }
            pinned.push(name);
            return cid;
          }
        };
        let queue = new StreamingJobs(config);
        await queue.start(false);
        try {
          const a = await queue.enqueue(input);
          const b = await queue.enqueue(second);
          await queue.runNext();
          assert.equal(queue.get(a.id, owner, scope.chainId)?.attempts, 0);
          const manifest = path.join(directory, 'jobs', a.id, 'output', 'manifest.json');
          const prepared = await readFile(manifest);
          const retry = () => (route === 'retry' ? queue.retry(a.id, owner, scope.chainId) : queue.enqueue(input));
          assert.equal((await retry()).id, a.id);
          const order = await readFile(path.join(directory, 'jobs.json'));
          // A duplicate while already queued must not move either artist again.
          assert.equal((await queue.enqueue(second)).id, b.id);
          assert.deepEqual(await readFile(path.join(directory, 'jobs.json')), order);
          assert.equal((await retry()).id, a.id);
          assert.deepEqual(await readFile(path.join(directory, 'jobs.json')), order);
          await queue.stop();
          queue = new StreamingJobs(config);
          await queue.start(false);
          await queue.runNext();
          assert.equal(queue.get(b.id, second.owner, scope.chainId)?.state, 'ready');
          assert.equal(queue.get(a.id, owner, scope.chainId)?.state, 'queued');
          assert.deepEqual(await readFile(manifest), prepared);
          await queue.runNext();
          assert.equal(queue.get(a.id, owner, scope.chainId)?.state, 'ready');
          assert.deepEqual(pinned, [`stream-${b.id}`, `stream-${a.id}`]);
          assert.equal(encodes, 2);
        } finally {
          await queue.stop();
        }
      }));
  }

  it('keeps queued work intact during a live write or an unrelated asset reconciliation', async () =>
    fixture(async (directory, deps) => {
      let turn: PublicationTurn = 'busy';
      let starts = 0;
      const queue = new StreamingJobs({
        ...deps,
        publicationTurn: async () => turn,
        authority: async () => {
          starts++;
          return true;
        }
      });
      await queue.start(false);
      try {
        const job = await queue.enqueue(input);
        const snapshot = () => readFile(path.join(directory, 'jobs.json'));
        const queued = await snapshot();
        const calls = starts;
        await queue.runNext();
        turn = { reconcile: 'cover-unresolved' };
        await queue.runNext();
        assert.equal(starts, calls);
        assert.deepEqual(await snapshot(), queued);
        turn = 'available';
        await queue.runNext();
        assert.equal(queue.get(job.id, owner, scope.chainId)?.state, 'ready');
      } finally {
        await queue.stop();
      }
    }));

  it('refunds only a blocked writer turn and keeps real storage failures with the same message', async () =>
    fixture(async (_directory, deps) => {
      const failures: unknown[] = [];
      const blocked = new PublicationBlockedError();
      let pins = 0;
      const queue = new StreamingJobs({
        ...deps,
        onFailure: failure => failures.push(failure),
        pin: async () => {
          if (++pins === 1) throw new Error(blocked.message);
          if (pins === 2) throw blocked;
          return cid;
        }
      });
      await queue.start(false);
      try {
        const job = await queue.enqueue(input);
        const read = () => queue.get(job.id, owner, scope.chainId)!;
        await queue.runNext();
        await queue.runNext();
        assert.equal(read().state, 'failed');
        assert.equal(pins, 1);
        await queue.retry(job.id, owner, scope.chainId);
        await queue.runNext();
        assert.equal(read().state, 'queued');
        assert.equal(read().attempts, 1);
        assert.deepEqual(failures, [{ jobId: job.id, stage: 'storage' }]);
        await queue.runNext();
        assert.equal(read().state, 'ready');
        assert.equal(read().attempts, 2);
      } finally {
        await queue.stop();
      }
    }));

  it('deduplicates admission, persists ciphertext only and publishes authenticated objects', async () =>
    fixture(async (directory, deps) => {
      let pins = 0;
      let files: Parameters<StreamingJobDeps['pin']>[0] = [];
      const jobs = new StreamingJobs({
        ...deps,
        pin: async value => {
          pins++;
          files = value;
          return cid;
        }
      });
      await jobs.start(false);
      const [a, b] = await Promise.all([
        jobs.enqueue(input),
        jobs.enqueue({ ...input, scope: { keyVersion: scope.keyVersion, contentHash: scope.contentHash, runtimeAddress: runtime, chainId: scope.chainId } })
      ]);
      assert.equal(a.id, b.id);
      assert.equal(jobs.get(a.id, `0x${'99'.repeat(20)}`, scope.chainId), null);
      assert.equal(jobs.get(a.id, owner, 1), null);
      const source = await readFile(path.join(directory, 'jobs', a.id, 'source.bin'));
      assert.notDeepEqual(source.subarray(0, 4), audio.subarray(0, 4));
      assert(!source.includes(key));
      assert(!(await readFile(path.join(directory, 'jobs.json'))).includes(key));
      await jobs.runNext();
      assert.equal(pins, 1);
      const result = jobs.get(a.id, owner, scope.chainId)!;
      assert.equal(result.state, 'ready');
      assert.equal(result.result?.ref, `dotify:enc:v3:key-v2:ipfs://${cid}`);
      const manifest = parseStreamingManifest(files.find(f => f.path === 'manifest.json')!.bytes);
      verifyStreamingManifest(manifest, key, scope);
      assert.deepEqual(decryptStreamingObject(files.find(f => f.path === 'archive/master.bin')!.bytes, key, manifest, manifest.master), audio);
      assert.deepEqual(await readdir(path.join(directory, 'jobs')), []);
      await jobs.stop();
    }));
  it('reuses an already-ready owner/scope after restart without new admission, encryption or publication', async () =>
    fixture(async (directory, deps) => {
      const first = new StreamingJobs(deps);
      await first.start(false);
      const admitted = await first.enqueue(input);
      await first.runNext();
      const ready = first.get(admitted.id, owner, scope.chainId);
      assert.equal(ready?.state, 'ready');
      await first.stop();
      const snapshot = async () => ({
        queue: await readFile(path.join(directory, 'jobs.json')),
        nonces: await readFile(path.join(directory, 'nonces', 'ledger.json')),
        sources: await readdir(path.join(directory, 'jobs'))
      });
      const before = await snapshot();
      const forbidden = () => {
        throw new Error('No new preparation allowed in this ready-job replay');
      };
      const restored = new StreamingJobs({
        ...deps,
        assertCanPrepare: async () => forbidden(),
        admitPreparation: async () => forbidden(),
        deriveKey: forbidden,
        authority: async () => forbidden(),
        transcode: async () => forbidden(),
        pin: async () => forbidden()
      });
      try {
        await restored.start(false);
        assert.deepEqual(await restored.enqueue(input), ready);
        await restored.runNext();
        assert.deepEqual(await snapshot(), before);
        for (const changed of [
          { ...input, owner: `0x${'99'.repeat(20)}` },
          { ...input, scope: { ...scope, runtimeAddress: `0x${'98'.repeat(20)}` } },
          { ...input, scope: { ...scope, contentHash: `0x${'97'.repeat(32)}` } },
          { ...input, scope: { ...scope, keyVersion: 'dotify-content-key-v3' } }
        ]) {
          await assert.rejects(restored.enqueue(changed), /No new preparation allowed/);
          assert.deepEqual(await snapshot(), before);
        }
      } finally {
        await restored.stop();
      }
    }));

  it('recovers a committed admission missing from its index and completes expiry tombstones', async () =>
    fixture(async (directory, deps) => {
      const first = new StreamingJobs(deps);
      await first.start(false);
      const job = await first.enqueue(input);
      await first.stop();
      const file = path.join(directory, 'jobs.json');
      const snapshot = JSON.parse(await readFile(file, 'utf8'));
      await writeFile(file, JSON.stringify({ ...snapshot, jobs: [] }));
      const restored = new StreamingJobs(deps);
      await restored.start(false);
      assert.equal(restored.get(job.id, owner, scope.chainId)?.state, 'queued');
      await restored.stop();
      const recovered = JSON.parse(await readFile(file, 'utf8'));
      recovered.jobs[0].state = 'expired';
      await writeFile(file, JSON.stringify(recovered));
      const cleanup = new StreamingJobs(deps);
      await cleanup.start(false);
      assert.equal(cleanup.get(job.id, owner, scope.chainId), null);
      assert.deepEqual(await readdir(path.join(directory, 'jobs')), []);
      await cleanup.stop();
      assert((await readdir(path.join(directory, 'nonces'))).length > 1);
    }));

  it('restores failed publishing and reuses ciphertext without invoking the encoder again', async () =>
    fixture(async (directory, deps) => {
      let calls = 0;
      const prepared: Buffer[] = [];
      const failures: unknown[] = [];
      const first = new StreamingJobs({
        ...deps,
        transcode: async () => {
          calls++;
          return encoded;
        },
        onFailure: failure => {
          failures.push(failure);
        },
        pin: async files => {
          prepared.push(Buffer.from(files.find(f => f.path === 'manifest.json')!.bytes));
          throw new PinataError('synthetic private provider body must not escape', 502, 403);
        }
      });
      await first.start(false);
      const job = await first.enqueue(input);
      await first.runNext();
      assert.equal(first.get(job.id, owner, scope.chainId)?.state, 'failed');
      await first.stop();
      assert.deepEqual(failures, [{ jobId: job.id, stage: 'storage', storageStatus: 403 }]);
      assert.deepEqual(first.get(job.id, owner, scope.chainId)?.failure, { stage: 'storage', storageStatus: 403 });
      const before = await readFile(path.join(directory, 'jobs', job.id, 'output', 'manifest.json'));
      const restored = new StreamingJobs({
        ...deps,
        transcode: async () => {
          throw new Error('must not encode twice');
        },
        pin: async files => {
          assert.deepEqual(Buffer.from(files.find(f => f.path === 'manifest.json')!.bytes), before);
          return cid;
        }
      });
      await restored.start(false);
      await restored.retry(job.id, owner, scope.chainId);
      await restored.runNext();
      assert.equal(restored.get(job.id, owner, scope.chainId)?.state, 'ready');
      assert.equal(restored.get(job.id, owner, scope.chainId)?.failure, undefined);
      assert.equal(calls, 1);
      assert.deepEqual(before, prepared[0]);
      await restored.stop();
    }));
  it('fails a stalled storage request at its deadline and retries the same ciphertext', async t =>
    fixture(async (directory, deps) => {
      t.mock.timers.enable({ apis: ['setTimeout'] });
      let encodes = 0,
        pins = 0;
      let manifest: Buffer | undefined;
      const jobs = new StreamingJobs({
        ...deps,
        publicationTimeoutMs: 5000,
        transcode: async () => {
          encodes++;
          return encoded;
        },
        pin: async (files, _name, signal) => {
          const bytes = Buffer.from(files.find(file => file.path === 'manifest.json')!.bytes);
          if (++pins === 1) {
            manifest = bytes;
            queueMicrotask(() => t.mock.timers.tick(5000));
            return new Promise<string>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
          }
          assert.deepEqual(bytes, manifest);
          return cid;
        }
      });
      await jobs.start(false);
      const job = await jobs.enqueue(input);
      await jobs.runNext();
      assert.equal(jobs.get(job.id, owner, scope.chainId)?.state, 'failed');
      t.mock.timers.reset();
      await jobs.retry(job.id, owner, scope.chainId);
      await jobs.runNext();
      assert.equal(jobs.get(job.id, owner, scope.chainId)?.state, 'ready');
      assert.equal(encodes, 1);
      assert.equal(pins, 2);
      await jobs.stop();
    }));
  it('rechecks authority, bounds admission and refuses lost nonce custody without recreating it', async () =>
    fixture(async (directory, deps) => {
      const jobs = new StreamingJobs({
        ...deps,
        authority: async () => false,
        pin: async () => {
          throw new Error('must not publish');
        }
      });
      await jobs.start(false);
      const job = await jobs.enqueue(input);
      await jobs.runNext();
      assert.equal(jobs.get(job.id, owner, scope.chainId)?.state, 'failed');
      for (let n = 1; n < 4; n++) await jobs.enqueue({ ...input, scope: { ...scope, runtimeAddress: `0x${String(n).repeat(40)}` } });
      await assert.rejects(jobs.enqueue({ ...input, scope: { ...scope, runtimeAddress: `0x${'5'.repeat(40)}` } }), /STREAMING_QUEUE_BUSY/);
      await jobs.stop();
      const another = path.join(path.dirname(directory), 'fresh');
      await initializeStreamingJobs(another);
      const missing = new StreamingJobs({ ...deps, directory: another });
      await missing.start(false);
      await rm(path.join(another, 'nonces', 'ledger.json'));
      await assert.rejects(missing.enqueue(input));
      assert.deepEqual(await readdir(path.join(another, 'nonces')), []);
      await missing.stop();
    }));
  it('retains encrypted input on shutdown and burns the interrupted generation before resuming', async () =>
    fixture(async (directory, deps) => {
      let entered!: () => void;
      const ready = new Promise<void>(resolve => (entered = resolve));
      const first = new StreamingJobs({
        ...deps,
        transcode: async (_master, signal) => {
          entered();
          return new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason), { once: true }));
        }
      });
      await first.start(false);
      const job = await first.enqueue(input);
      const running = first.runNext();
      await ready;
      await first.stop();
      await running;
      const folder = (await readdir(path.join(directory, 'nonces'))).find(name => name !== 'ledger.json')!;
      assert.equal((await readdir(path.join(directory, 'nonces', folder))).length, 2);
      const second = new StreamingJobs(deps);
      await second.start(false);
      await second.runNext();
      assert.equal(second.get(job.id, owner, scope.chainId)?.state, 'ready');
      assert.equal((await readdir(path.join(directory, 'nonces', folder))).length, 3);
      await second.stop();
    }));
});
describe('isolated encoder boundary', () => {
  it('bounds bundles and endpoints, refuses redirects and sends no content key to the parser', async () => {
    const bytes = packStreamingBundle(encoded);
    assert.deepEqual(unpackStreamingBundle(bytes), encoded);
    assert.throws(() => unpackStreamingBundle(Buffer.concat([bytes, Buffer.alloc(1)])));
    const malformed = Buffer.from(bytes);
    malformed.writeUInt32BE(50_000);
    assert.throws(() => unpackStreamingBundle(malformed));
    for (const url of ['http://example.org', 'https://example.org/private', 'https://user:pass@example.org', 'file:///tmp/encoder'])
      assert.throws(() => createStreamingWorkerClient(url, 'x'.repeat(32)));
    let options: RequestInit | undefined;
    const client = createStreamingWorkerClient('http://encoder.internal', 'x'.repeat(32), async (_url, init) => {
      options = init;
      return new Response(new Uint8Array(bytes));
    });
    assert.deepEqual(await client(audio), encoded);
    assert.equal(options?.redirect, 'error');
    assert(!JSON.stringify(options?.headers).includes(key.toString('hex')));
  });
});

it('exposes confirmed storage progress only to the owned publishing job, without treating all receipts as ready', async () =>
  fixture(async (_directory, deps) => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const seen = new Promise<void>(resolve => {
      started = resolve;
    });
    const jobs = new StreamingJobs({
      ...deps,
      pin: async (_files, _name, _signal, report) => {
        report!({ storedBlocks: 3, totalBlocks: 3 });
        started();
        await gate;
        return cid;
      }
    });
    await jobs.start(false);
    const saved = await jobs.enqueue(input);
    const work = jobs.runNext();
    await seen;
    assert.equal(jobs.get(saved.id, owner, scope.chainId)?.state, 'publishing');
    assert.deepEqual(jobs.get(saved.id, owner, scope.chainId)?.progress, { storedBlocks: 3, totalBlocks: 3 });
    assert.equal(jobs.get(saved.id, `0x${'99'.repeat(20)}`, scope.chainId), null);
    assert.equal(jobs.get(saved.id, owner, scope.chainId)?.result, undefined);
    release();
    await work;
    assert.equal(jobs.get(saved.id, owner, scope.chainId)?.state, 'ready');
    assert.equal(jobs.get(saved.id, owner, scope.chainId)?.progress, undefined);
    await jobs.stop();
  }));
