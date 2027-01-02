import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import Fastify from 'fastify';
import { capturePublishedBulletinArchive } from '../../src/services/bulletinPublishedArchive.ts';
import { retainedFree, retainedFreeRoutes, toneScope } from '../../src/scripts/retainedFree.fixture.ts';
import { prepareStandardReadback, reopenStandardGraph } from '../../src/scripts/standardReadback.fixture.ts';
import { buildBulletinDirectoryGraph } from '../../src/services/bulletinGraph.ts';
import { agreementHold, encodeNode, readNode, rehearse } from '../../src/scripts/storageComparison.fixture.ts';

const archive = Buffer.from('archive');
const copy = Buffer.alloc(256 * 1024, 17);
const graph = await buildBulletinDirectoryGraph(
  [
    { path: 'manifest.json', bytes: copy },
    { path: 'archive', bytes: archive }
  ],
  new AbortController().signal
);
const cidFor = bytes => graph.blocks.find(b => Buffer.from(b.bytes).equals(bytes)).cid;
const descriptor = { root: graph.root, playbackBlockCids: [graph.root, cidFor(copy)], archiveBlockCids: [cidFor(archive)] };
const fixture = {
  schema: 'dotify.synthetic-bulletin-codec.v1',
  keyHex: '47'.repeat(32),
  scope: { chainId: 1, runtimeAddress: 'synthetic', contentHash: 'tone', keyVersion: 'v1' },
  graphs: { standard: descriptor, compact: descriptor },
  blocks: Object.fromEntries(graph.blocks.map(({ cid, bytes }) => [cid, Buffer.from(bytes).toString('base64')]))
};

test('a provider chunk must also match the original graph and the exact binary response', () => {
  const cid = cidFor(copy);
  const { data, hash, bucket_id } = encodeNode(cid, copy);
  assert.equal(bucket_id, 42);
  assert.equal(hash, '0xa5b10a82c6422dd530230b32cbcd3b3e50b51a0cb2a511c65bdcc9bf2dcd4435');
  assert.deepEqual(readNode(cid, hash, { hash, data }), copy);
  assert.throws(() => encodeNode(cid, Buffer.alloc(262145)), /node size/);
  assert.throws(() => readNode(cidFor(archive), hash, { hash, data }), /CID/);
  assert.throws(() => readNode(cid, hash, { hash, data, children: [] }), /response/);
  assert.throws(() => readNode(cid, hash, { hash, data: data.slice(0, -1) }), /mismatch/);
  assert.throws(() => readNode(cid, hash, { hash: '0x00', data }), /response/);
});

test('one verified replica survives outage and a replacement can restore every exact block', () => {
  for (const fault of ['none', 'offline', 'corrupt', 'recovered']) {
    const mirror = rehearse(fixture, 'capacity', fault);
    assert.equal(mirror.info.blocks, graph.blocks.length);
    assert.equal(mirror.info.bytes, graph.bytes);
    assert.equal(mirror.info.primaryNodeWrites, graph.blocks.length);
    assert.ok(mirror.info.nodeUploadJsonBytes > graph.bytes);
    for (const block of graph.blocks) assert.deepEqual(mirror.read(block.cid), Buffer.from(block.bytes));
    assert.equal(mirror.info.counts.replicaReads, fault === 'offline' ? graph.blocks.length : fault === 'corrupt' ? 1 : 0);
    assert.equal(mirror.info.counts.payload, graph.bytes);
  }
});
test('never silently substitute original bytes on lost or expired agreements', () => {
  for (const layout of ['standard', 'compact', 'capacity']) {
    const expired = rehearse(fixture, layout, 'expired');
    assert.throws(() => expired.read(graph.root), /expired/);
    assert.equal(expired.info.counts.payload, 0);
  }
  const lost = rehearse(fixture, 'capacity', 'both');
  assert.throws(() => lost.read(graph.root), /No verified copy/);
  assert.equal(lost.info.counts.failed, 2);
  const empty = structuredClone(fixture);
  delete empty.blocks[cidFor(archive)];
  assert.throws(() => rehearse(empty, 'capacity', 'none'), /Missing block/);
  const swapped = structuredClone(fixture);
  swapped.graphs.compact.playbackBlockCids[1] = cidFor(archive);
  swapped.graphs.compact.archiveBlockCids[0] = cidFor(copy);
  assert.throws(() => rehearse(swapped, 'capacity', 'none'), /inventory mismatch/);
  assert.throws(() => rehearse({ ...fixture, keyHex: '00'.repeat(32) }, 'capacity', 'none'), /Generated fixture/);
});
test('agreement storage is charged on reserved bytes with integer prices and explicit duration', () => {
  const terms = { usedBytes: 3n, maxBytes: 1000000000n, minBytes: 5n, blocks: 2628000n, unitsPerByteBlock: 123456n };
  assert.equal(agreementHold(terms), 324442368000000000000n);
  for (const bad of [
    { usedBytes: terms.maxBytes + 1n },
    { maxBytes: 4n },
    { blocks: 0n },
    { blocks: 3.2 },
    { unitsPerByteBlock: -1n },
    { unitsPerByteBlock: 1n << 127n }
  ]) {
    assert.throws(() => agreementHold({ ...terms, ...bad }));
  }
});

test('a standard recording reopens from a verified archive after the original store is lost', async () => {
  const source = structuredClone(fixture);
  const original = source.blocks;
  const bind = await prepareStandardReadback(source);
  const scope = { ...fixture.scope, chainId: fixture.scope.chainId + 1 };
  const graphs = structuredClone(fixture.graphs);
  graphs.standard.playbackBlockCids.pop();
  assert.throws(() => bind({ ...fixture, scope }), /Catalogue scope changed/);
  assert.throws(() => bind({ ...fixture, graphs }), /Standard graph changed/);
  const open = bind(fixture);
  // Replacing a reference would leave earlier aliases to the source usable.
  assert.equal(Object.keys(original).length, 0);
  assert.equal(Object.keys(source.blocks).length, 0);
  const first = open();
  assert.equal(first.info.archiveVerified, true);
  assert.equal(first.info.fault, 'recovered');
  assert.equal(first.info.blocks, graph.blocks.length);
  assert.equal(first.info.bytes, graph.bytes);
  for (const block of graph.blocks) {
    const bytes = first.read(block.cid);
    assert.deepEqual(bytes, Buffer.from(block.bytes));
    bytes.fill(0);
  }
  assert.throws(() => first.read('missing'), /Missing block/);
  const second = open();
  assert.equal(second.info.counts.reads, 0);
  assert.deepEqual(second.read(cidFor(copy)), copy);
  assert.equal(second.info.counts.replicaReads, 0);
  // A normal in-memory store cannot declare a recovery without verification.
  assert.throws(() => rehearse(fixture, 'standard', 'recovered'));
});

test('a wrong pin, another title or a missing archive-only dependency stops readback before listening', async t => {
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'dotify-readback-test-')));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const signal = AbortSignal.timeout(10_000);
  const destination = join(temp, 'archive');
  const { manifestSha256 } = await capturePublishedBulletinArchive({
    root: descriptor.root,
    destination,
    readBlock: async cid => Buffer.from(fixture.blocks[cid], 'base64'),
    signal
  });
  const reopen = (digest = manifestSha256, expected = descriptor) => reopenStandardGraph(destination, digest, expected, signal);
  await assert.rejects(reopen('0'.repeat(64)), /manifest changed/);
  await assert.rejects(reopen(manifestSha256, { ...descriptor, root: cidFor(copy) }), /Different published recording/);
  const object = createHash('sha256').update(archive).digest('hex') + '.bin';
  await unlink(join(destination, 'objects', object));
  await assert.rejects(reopen(), /Missing or unexpected archive blocks/);
});

// Use a tiny graph to exercise identity and permission changes. The browser
// comparison supplies the actual independently encoded tone and tests sound.
const standard = { ...descriptor, ref: `dotify:enc:v3:key-v2:ipfs://${descriptor.root}` };
const tone = { ...fixture, scope: toneScope, graphs: { ...fixture.graphs, standard } };
const release = {
  releaseId: `${toneScope.runtimeAddress}:${toneScope.contentHash}`,
  artistAddress: '0x' + '34'.repeat(20),
  runtimeAddress: toneScope.runtimeAddress,
  audioRef: standard.ref,
  keyVersion: toneScope.keyVersion
};
const url = `/api/tracks/${toneScope.contentHash}/free-key`;

test('fixture startup isolates the API from inherited settings and .env before loading routes', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'dotify-codec-startup-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await writeFile(join(cwd, '.env'), 'SESSION_SECRET=invalid-for-test\n');
  // No fixture argument means the actual server entry stops before opening
  // a port. A premature API import would exit on either invalid setting.
  const check = `
    import assert from 'node:assert/strict';
    const cwd = process.cwd(), env = process.env;
    await assert.rejects(import(${JSON.stringify(new URL('../../src/scripts/compactMediaServer.test.ts', import.meta.url))}), /Explicit synthetic fixture required/);
    const { config } = await import(${JSON.stringify(new URL('../../src/config.ts', import.meta.url))});
    assert.equal(process.cwd(), cwd);
    assert.equal(process.env, env);
    assert.equal(process.env.STATE_STORE, 'invalid-for-test');
    assert.equal(config.NODE_ENV, 'test');
    assert.equal(config.STATE_STORE, 'local');
    assert.equal(config.SESSION_EPOCH, undefined);
  `;
  await promisify(execFile)(process.execPath, ['--import', import.meta.resolve('tsx'), '--input-type=module', '--eval', check], {
    cwd,
    env: { STATE_STORE: 'invalid-for-test', SESSION_EPOCH: 'synthetic-epoch-only' },
    timeout: 15_000
  });
});

test('the same writer grant expires as the head advances while every standard playback block remains readable', () => {
  const trial = retainedFree(tone);
  assert.deepEqual(trial.info.retained, {
    writerBefore: 'allowed',
    writerAfter: 'expired',
    playbackBlocks: 2,
    retainedBlocks: 2,
    writes: 0,
    freeKeyRequests: 0
  });
  assert.equal(trial.info.counts.reads, 0);
  for (const cid of standard.playbackBlockCids) assert.deepEqual(trial.read(cid), Buffer.from(fixture.blocks[cid], 'base64'));
  assert.throws(() => trial.read(cidFor(archive)), /Outside retained playback inventory/);
  assert.equal(trial.info.counts.reads, 2);
  assert.throws(() => retainedFree({ ...tone, keyHex: '00'.repeat(32) }), /Generated fixture/);
  assert.throws(() => retainedFree({ ...tone, scope: { ...toneScope, chainId: 1 } }), /public test tone/);
  assert.throws(() => retainedFree({ ...tone, graphs: { ...tone.graphs, standard: { ...standard, ref: standard.ref + 'x' } } }), /Standard reference/);
  for (const layout of ['standard', 'compact', 'capacity']) assert.throws(() => rehearse(tone, layout, 'retained'));
});

test('anonymous delivery follows the selected release and current policy even with a warm Free verdict', async t => {
  let latest = 'free';
  let trial = retainedFree(tone, () => {
    if (!latest) throw Error('Synthetic reader disconnected');
    return latest;
  });
  const app = Fastify();
  t.after(() => app.close());
  await app.register(
    retainedFreeRoutes(() => trial),
    { prefix: '/api/tracks' }
  );
  const post = (payload, path = url) => app.inject({ method: 'POST', url: path, payload });
  const allowed = await post(release);
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.headers['cache-control'], 'no-store');
  assert.deepEqual(allowed.json(), { access: 'allowed', playbackMode: 'full', runtime: toneScope.runtimeAddress, contentKey: '0x' + fixture.keyHex });
  assert.equal(trial.info.retained.freeKeyRequests, 1);
  // A signed-in request must never count as evidence for anonymous playback.
  for (const extra of [
    { headers: { cookie: 'synthetic=only' } },
    { headers: { authorization: 'Bearer fixture-only' } },
    { payload: { ...release, sessionToken: 'fixture-only' } }
  ]) {
    const response = await app.inject({ method: 'POST', url, payload: release, ...extra });
    assert.equal(response.statusCode, 400);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(Object.hasOwn(response.json(), 'contentKey'), false);
  }
  assert.equal(trial.info.retained.freeKeyRequests, 1);
  const expectDenial = response => {
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().access, 'denied');
    assert.equal(Object.hasOwn(response.json(), 'contentKey'), false);
  };
  expectDenial(await post({}));
  expectDenial(await post(release, '/api/tracks/0x' + 'aa'.repeat(32) + '/free-key'));
  for (const changed of [
    { releaseId: 'other' },
    { artistAddress: '0x' + 'aa'.repeat(20) },
    { runtimeAddress: '0x' + 'aa'.repeat(20) },
    { audioRef: standard.ref.replace('ipfs', 'bulletin-pack-v1') },
    { keyVersion: 'dotify-content-key-v3' }
  ])
    expectDenial(await post({ ...release, ...changed }));
  const session = { purpose: 'room_host', sessionToken: 'disabled-session' };
  const signed = {
    purpose: 'individual',
    requester: release.artistAddress,
    chainId: toneScope.chainId,
    expiresAt: '2030-01-01T00:00:00.000Z',
    nonce: 'disabled-signature',
    signature: '0x00'
  };
  for (const response of [
    await post(signed, url.replace('free-key', 'key-request')),
    await post(session, url.replace('free-key', 'key-request')),
    await post({ ...session, tracks: [{ ...release, contentHash: toneScope.contentHash }] }, '/api/tracks/keys/prepare')
  ]) {
    assert.equal(response.statusCode, 401);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(Object.hasOwn(response.json(), 'contentKey'), false);
  }
  latest = undefined;
  const disconnected = await post(release);
  expectDenial(disconnected);
  assert.equal(disconnected.json().reason, 'RPC_UNAVAILABLE');
  latest = 'classic';
  const changed = await post(release);
  expectDenial(changed);
  assert.equal(changed.json().reason, 'NOT_FREE');
  assert.deepEqual(trial.read(cidFor(copy)), copy);
  trial = undefined;
  expectDenial(await post(release));
});

test('a late Free response cannot issue a key after reset, even for the same recording', async t => {
  let trial = retainedFree(tone);
  const app = Fastify();
  t.after(() => app.close());
  await app.register(
    retainedFreeRoutes(() => trial),
    { prefix: '/api/tracks' }
  );
  const started = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const check = trial.checkPublicAccess;
  trial.checkPublicAccess = async request => {
    const verdict = await check(request);
    started.resolve();
    await finish.promise;
    return verdict;
  };
  const request = () => app.inject({ method: 'POST', url, payload: release });
  const pending = request().then(response => response.json());
  await started.promise;
  trial = retainedFree(tone);
  finish.resolve();
  const stale = await pending;
  assert.equal(stale.access, 'denied');
  assert.equal(Object.hasOwn(stale, 'contentKey'), false);
  assert.equal(trial.info.retained.freeKeyRequests, 0);
  assert.equal((await request()).json().access, 'allowed');
  assert.equal(trial.info.retained.freeKeyRequests, 1);
});
