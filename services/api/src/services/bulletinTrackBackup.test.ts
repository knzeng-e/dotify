import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, link, mkdtemp, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import files from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as dagPB from '@ipld/dag-pb';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { buildBulletinCatalogPlan } from './bulletinCatalogPlan.js';
import { checkpointHash } from './bulletinCheckpointFiles.js';
import { assessBulletinConservation, type ConservationPlan } from './bulletinConservation.js';
import { buildBulletinDirectoryGraph } from './bulletinGraph.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { tree } from './bulletinPreparedRecovery.fixture.js';
import { capturePublishedBulletinArchive } from './bulletinPublishedArchive.js';
import { checkBulletinTrackBackup as check } from './bulletinTrackBackup.js';

const signal = new AbortController().signal;
const runtimeAddress = '0x' + 'Ab'.repeat(20);
const hash = '0x' + 'Cd'.repeat(32);
const otherHash = '0x' + '34'.repeat(32);
type Graph = Awaited<ReturnType<typeof buildBulletinDirectoryGraph>>;

async function save(file: string, value: unknown) {
  const raw = JSON.stringify(value);
  await writeFile(file, raw, { mode: 0o600 });
  return checkpointHash(raw);
}

// An intact CID and an intact archive can still carry an inaccurate Tsize.
function misstateLeafSize(graph: Graph) {
  const root = graph.blocks.find(b => b.cid === graph.root)!;
  const node = dagPB.decode(root.bytes);
  assert.ok(node.Links[0].Tsize);
  node.Links[0].Tsize++;
  const bytes: unknown = dagPB.encode(node);
  assert.ok(bytes instanceof Uint8Array);
  root.bytes = bytes;
  root.cid = CID.createV1(dagPB.code, create(0xb220, blake2b(bytes, { dkLen: 32 }))).toString();
  graph.root = root.cid;
}

async function fixture(t: TestContext, packed = false, inaccurateSize = false) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dotify-track-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const graph = (paths: string[], tag = 'A') =>
    buildBulletinDirectoryGraph(
      paths.map(path => {
        // A multi-chunk master, plus a shared leaf across two roles.
        if (path.endsWith('master.bin')) return { path, bytes: Buffer.alloc(560000, tag) };
        const shared = path === 'cover/64.webp' || path === 'manifest.json';
        return { path, bytes: Buffer.from(shared ? 'shared' : tag + path) };
      }),
      signal
    );
  const audioPaths = [
    'manifest.json',
    'archive/master.bin',
    ...(packed ? ['layout.json'] : []),
    ...['96', '160', '320'].flatMap(rate => ['init.bin', 'segment-000.bin', packed ? 'pack.bin' : 'segment-001.bin'].map(name => rate + '/' + name))
  ];
  const audio = await graph(audioPaths);
  const otherAudio = await graph(audioPaths, 'B');
  const cover = await graph(['cover/original.jpg', ...['placeholder', '64', '160', '320', '640'].map(size => 'cover/' + size + '.webp')]);
  const metadata = await graph(['release.json'], 'A');
  if (inaccurateSize) misstateLeafSize(metadata);
  const other = await graph(['release.json'], 'B');
  const prefix = packed ? 'dotify:enc:v3:key-v6:bulletin-pack-v1://' : 'dotify:enc:v3:key-v5:ipfs://';
  const item = {
    runtimeAddress,
    hash,
    encrypted: true,
    audioRef: prefix + audio.root,
    imageRef: 'ipfs://' + cover.root + '/cover/640.webp',
    coverVariants: ['ipfs://' + cover.root + '/cover/64.webp'],
    metadataRef: 'ipfs://' + metadata.root + '/release.json',
    bulletinRef: ''
  };
  const items = [item, { ...item, hash: otherHash, audioRef: prefix + otherAudio.root, metadataRef: 'ipfs://' + other.root + '/release.json' }];
  const template: ConservationPlan = {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { genesis: BULLETIN_MEDIA_GENESIS, account: 'private-test-writer' },
    warningBlocks: 1600,
    criticalBlocks: 480,
    retainedReserve: { transactions: 700, bytes: '75111222' },
    sources: []
  };
  const selected = [audio, cover, metadata].flatMap(g => g.blocks);
  const unique = new Map(selected.map(b => [b.cid, b.bytes.length]));
  const source = new Map([...selected, ...otherAudio.blocks, ...other.blocks].map(b => [b.cid, b.bytes]));
  const readBlock = async (cid: string) => {
    const bytes = source.get(cid);
    assert.ok(bytes);
    return bytes;
  };
  const plan = await buildBulletinCatalogPlan(template, { items, pagination: { total: 2, nextCursor: null } }, readBlock, signal);
  // Neither order nor the presence of a second recording assigns a role.
  plan.sources.reverse();
  for (const s of plan.sources) s.blocks.reverse();
  const capture = async (kind: string, graph: Graph, name = kind) => {
    const directory = join(dir, name);
    const { manifestSha256 } = await capturePublishedBulletinArchive({ root: graph.root, destination: directory, readBlock, signal });
    return { kind, directory, manifestSha256 };
  };
  const archives = [await capture('metadata', metadata), await capture('audio', audio), await capture('cover', cover)];
  const alternative = [await capture('metadata', other, 'other-metadata'), await capture('audio', otherAudio, 'other-audio'), archives[2]];
  source.clear();
  const planFile = join(dir, 'plan.json');
  const file = join(dir, 'descriptor.json');
  const descriptor = { schema: 'dotify.bulletin.track-backup.v1', planFile, expectedPlanSha256: await save(planFile, plan), runtimeAddress, hash, archives };
  await save(file, descriptor);
  const summary = {
    audioBlocks: audio.blocks.length,
    coverBlocks: cover.blocks.length,
    metadataBlocks: metadata.blocks.length,
    uniqueBlocks: unique.size,
    uniqueBytes: [...unique.values()].reduce((sum, size) => sum + size, 0)
  };
  const leaf = metadata.blocks.find(b => b.codec === 0x55)!;
  const object = join(archives[0].directory, 'objects', checkpointHash(leaf.bytes) + '.bin');
  return { dir, plan, file, descriptor, summary, alternative, object, leaf };
}

for (const packed of [false, true])
  test('offline inventory after simulated content expiry, shared cover, packed=' + packed, async t => {
    const { dir, file, plan, summary } = await fixture(t, packed);
    const expired = assessBulletinConservation(plan, {
      schema: 'dotify.bulletin.conservation-snapshot.v1',
      identity: plan.identity,
      head: 100,
      blockHash: '0x' + '12'.repeat(32),
      authorization: { expiresAt: 9000, remainingTransactions: 1000, remainingRenewBytes: '80000000' },
      observations: Object.fromEntries(
        plan.sources.flatMap(s => s.blocks).map((b, index) => [b.cid, { ...b, state: 'present', block: 1, index, expiresAt: 100 }])
      )
    });
    assert.equal(expired.authorizationState, 'active');
    assert.ok(expired.sources.every(s => s.severity === 'critical' && s.counts.expired > 0));
    assert.ok(summary.uniqueBlocks < summary.audioBlocks + summary.coverBlocks + summary.metadataBlocks);
    const before = await tree(dir);
    assert.deepEqual(await check(file, signal), summary);
    assert.deepEqual(await tree(dir), before);
  });

test('only the exact recording and its three independently pinned archives may pass', async t => {
  const { file, descriptor, alternative, summary } = await fixture(t);
  const [metadata, audio, cover] = descriptor.archives;
  const [otherMetadata, otherAudio] = alternative;
  for (const invalid of [
    { runtimeAddress: '0x' + '34'.repeat(20) },
    { hash: otherHash },
    { key: 'unexpected' },
    { expectedPlanSha256: '0'.repeat(64) },
    { archives: [audio, cover] },
    { archives: [metadata, otherMetadata, audio] },
    { archives: [{ ...metadata, manifestSha256: '0'.repeat(64) }, audio, cover] },
    { archives: [{ ...cover, kind: 'metadata' }, audio, { ...metadata, kind: 'cover' }] },
    { archives: [otherMetadata, audio, cover] },
    { archives: [otherAudio, metadata, cover] },
    { archives: alternative }
  ]) {
    await save(file, { ...descriptor, ...invalid });
    await assert.rejects(check(file, signal));
  }
  await save(file, { ...descriptor, archives: alternative, hash: otherHash });
  assert.deepEqual(await check(file, signal), summary, 'The same valid archives belong to the other recording');
});

test('even a re-pinned plan must declare exactly one original source per role and the complete CID to byte map', async t => {
  const { plan, descriptor, file } = await fixture(t);
  type Source = ConservationPlan['sources'][number];
  const changes: ((p: ConservationPlan, chosen: Source, other: Source) => void)[] = [
    p => (p.identity.genesis = '0x' + '00'.repeat(32)),
    (p, s) => p.sources.splice(p.sources.indexOf(s), 1),
    (p, s) => p.sources.push(s),
    (p, s) => p.sources.push({ ...s, id: s.id.toUpperCase() }),
    (_, s) => (s.kind = 'cover'),
    (_, s) => (s.blocks = s.blocks.filter(b => b.cid === s.root)),
    (_, s, other) => s.blocks.push(other.blocks[0]),
    (_, s, other) => (s.blocks = [s.blocks.find(b => b.cid === s.root)!, other.blocks.find(b => b.cid !== other.root)!]),
    (_, s) => {
      s.blocks[0].bytes++;
      s.blocks[1].bytes--;
    }
  ];
  for (const change of changes) {
    const copy = structuredClone(plan);
    const [chosen, other] = [hash, otherHash].map(h => copy.sources.find(s => s.kind === 'metadata' && s.id.endsWith(h.toLowerCase()))!);
    change(copy, chosen, other);
    await save(file, { ...descriptor, expectedPlanSha256: await save(descriptor.planFile, copy) });
    await assert.rejects(check(file, signal));
  }
});

test('a pinned catalog and archive agreeing on a false raw leaf size still refuse', async t => {
  const { file } = await fixture(t, false, true);
  await assert.rejects(check(file, signal), /Archived leaf length/);
});

test('loss, corruption, interruption and unsafe inputs produce no partial result or mutation', async t => {
  const { dir, file, descriptor, object, leaf } = await fixture(t);
  const before = await tree(dir);
  const controller = new AbortController();
  const pending = check(file, controller.signal);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(await tree(dir), before);
  const displaced = join(dir, 'missing.bin');
  await rename(object, displaced);
  await assert.rejects(check(file, signal));
  await rename(displaced, object);
  await writeFile(object, Buffer.alloc(leaf.bytes.length, 7));
  const damaged = await tree(dir);
  await assert.rejects(check(file, signal));
  assert.deepEqual(await tree(dir), damaged);
  await writeFile(object, leaf.bytes);
  const alias = join(dir, 'alias');
  await symlink(file, alias);
  await assert.rejects(check(alias, signal));
  await chmod(file, 0o644);
  await assert.rejects(check(file, signal));
  await chmod(file, 0o600);
  await link(descriptor.planFile, join(dir, 'extra-plan'));
  await assert.rejects(check(file, signal));
});

test('a later archive must not hide a change to the first while checking the same track', async t => {
  const { dir, file, descriptor, object } = await fixture(t);
  const marker = join(descriptor.archives[2].directory, 'archive.json');
  const open = files.open;
  let changed = false;
  const hook = t.mock.method(files, 'open', async (...args: Parameters<typeof open>) => {
    if (!changed && args[0] === marker) {
      changed = true;
      await rename(object, join(dir, 'lost-object.bin'));
    }
    return open(...args);
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(check(file, signal));
    assert.ok(changed, 'Removal should happen while opening the last archive');
  } finally {
    hook.mock.restore();
    syncBuiltinESMExports();
  }
});

test('operator inputs accept formatted JSON and refuse malformed UTF-8 even if the decoded filename exists', async t => {
  const { dir, file, descriptor, summary } = await fixture(t);
  await writeFile(file, JSON.stringify(descriptor, null, 2) + '\n');
  assert.deepEqual(await check(file, signal), summary);
  const planFile = join(dir, 'plan-\uFFFD.json');
  await rename(descriptor.planFile, planFile);
  const raw = Buffer.from(JSON.stringify({ ...descriptor, planFile }));
  const i = raw.indexOf(Buffer.from('\uFFFD'));
  assert.ok(i >= 0);
  await writeFile(file, Buffer.concat([raw.subarray(0, i), Buffer.from([255]), raw.subarray(i + 3)]));
  await assert.rejects(check(file, signal));
});

test('CLI reports counts only and hides even filesystem and parse failures', async t => {
  const { file, descriptor, summary } = await fixture(t);
  const script = new URL('../scripts/bulletinTrackBackup.ts', import.meta.url).pathname;
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', 'tsx', '--import', 'data:text/javascript,globalThis.fetch=()=>process.exit(41)', script, ...args], {
      encoding: 'utf8',
      timeout: 15000,
      env: { PATH: process.env.PATH, MNEMONIC: 'synthetic-only' }
    });
  const ok = run(file);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr, '');
  assert.deepEqual(JSON.parse(ok.stdout), summary);
  const refused = (...args: string[]) => {
    const result = run(...args);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, 'BULLETIN_TRACK_BACKUP_INCOMPLETE. Check the private descriptor, pinned plan and all three archives.\n');
  };
  refused(file, 'extra');
  await writeFile(file, '{"hash":"' + otherHash + '",' + JSON.stringify(descriptor).slice(1));
  refused(file);
  await save(file, { ...descriptor, planFile: file + '-private-missing' });
  refused(file);
  await writeFile(file, 'malformed-private-json');
  refused(file);
});
