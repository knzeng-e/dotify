import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import * as dagPB from '@ipld/dag-pb';
import { UnixFS } from 'ipfs-unixfs';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { buildBulletinDirectoryGraph } from './bulletinGraph.js';
import { buildBulletinCatalogPlan } from './bulletinCatalogPlan.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { inventoryBulletinDirectory } from './bulletinDirectoryInventory.js';
import { conservationPlanSchema, MAX_SOURCES, type ConservationPlan } from './bulletinConservation.js';
import { artistInventory } from './artistConservation.js';

const signal = new AbortController().signal;
async function fixture(packed = false) {
  const template: ConservationPlan = {
    schema: 'dotify.bulletin.conservation-plan.v1',
    identity: { genesis: BULLETIN_MEDIA_GENESIS, account: 'operator-selected-writer' },
    warningBlocks: 1600,
    criticalBlocks: 480,
    retainedReserve: { transactions: 700, bytes: '75111222' },
    sources: []
  };
  const graph = (paths: string[]) =>
    buildBulletinDirectoryGraph(
      paths.map(path => ({
        path,
        bytes: path.endsWith('master.bin') ? Buffer.alloc(560000, 42) : Buffer.from(path)
      })),
      signal
    );
  const audio = await graph([
    'manifest.json',
    'archive/master.bin',
    ...(packed ? ['layout.json'] : []),
    ...['96', '160', '320'].flatMap(rate => ['init.bin', 'segment-000.bin', packed ? 'pack.bin' : 'segment-001.bin'].map(name => rate + '/' + name))
  ]);
  const cover = await graph(['cover/original.jpg', ...['placeholder', '64', '160', '320', '640'].map(size => 'cover/' + size + '.webp')]);
  const metadata = await graph(['release.json']);
  const imageRef = 'ipfs://' + cover.root + '/cover/640.webp';
  const item = {
    runtimeAddress: '0x' + 'Ab'.repeat(20),
    hash: '0x' + '12'.repeat(32),
    encrypted: true,
    active: false,
    title: 'Private label',
    audioRef: (packed ? 'dotify:enc:v3:key-v6:bulletin-pack-v1://' : 'dotify:enc:v3:key-v5:ipfs://') + audio.root,
    metadataRef: 'ipfs://' + metadata.root + '/release.json',
    imageRef,
    coverVariants: [imageRef],
    bulletinRef: ''
  };
  const catalog = { items: [item], pagination: { total: 1, nextCursor: null } };
  const graphs = { audio, cover, metadata };
  const indexes = new Map(Object.values(graphs).flatMap(g => g.blocks.filter(b => b.codec === dagPB.code).map(b => [b.cid, b.bytes] as const)));
  const reads: string[] = [];
  const read = async (id: string) => {
    reads.push(id);
    const bytes = indexes.get(id);
    assert.ok(bytes, 'Only index reads are allowed');
    return bytes;
  };
  return { template, catalog, item, graphs, indexes, read, reads };
}

for (const packed of [false, true]) {
  test('catalog inventory reproduces the publisher without reading leaves, packed=' + packed, async () => {
    const { template, catalog, item, graphs, indexes, read, reads } = await fixture(packed);
    catalog.items.push({ ...item, hash: '0x' + '34'.repeat(32), active: true });
    catalog.pagination.total++;
    const prior = graphs.metadata;
    template.sources.push({ id: 'older', kind: 'diagnostic', root: prior.root, blocks: prior.blocks.map(b => ({ cid: b.cid, bytes: b.bytes.length })) });
    const result = await buildBulletinCatalogPlan(template, catalog, read, signal);
    assert.equal(result.sources.length, 7);
    assert.deepEqual(result.sources[0], template.sources[0]);
    assert.deepEqual(result.retainedReserve, template.retainedReserve);
    assert.equal(template.sources.length, 1);
    assert.ok(!JSON.stringify(result).includes(item.title));
    assert.deepEqual(reads.sort(), [...indexes.keys()].sort(), 'Shared indexes read once');
    for (const source of result.sources.slice(1)) {
      const expected = graphs[source.kind as keyof typeof graphs];
      assert.equal(source.root, expected.root);
      assert.deepEqual(new Map(source.blocks.map(b => [b.cid, b.bytes])), new Map(expected.blocks.map(b => [b.cid, b.bytes.length])));
    }
    catalog.items.reverse();
    assert.deepEqual(await buildBulletinCatalogPlan(template, catalog, read, signal), result);
    assert.deepEqual(await buildBulletinCatalogPlan(result, catalog, read, signal), result, 'Safe to repeat with an identical plan');
    const changed = structuredClone(result);
    changed.sources[1].blocks.pop();
    await assert.rejects(buildBulletinCatalogPlan(changed, catalog, read, signal));
    changed.sources[1] = { ...changed.sources[0], id: changed.sources[1].id };
    await assert.rejects(buildBulletinCatalogPlan(changed, catalog, read, signal), /historical/);
  });
}

test('a generated cover needs only audio and explicitly marked metadata, alone or with uploaded artwork', async () => {
  const { template, catalog, item, graphs, indexes, read, reads } = await fixture(true);
  const hash = '0x' + 'ab'.repeat(32);
  const imageRef = 'dotify:cover:' + hash;
  const generated = { ...item, hash, imageRef, coverVariants: [imageRef], active: true };
  const key = item.runtimeAddress.toLowerCase() + ':' + hash;
  const single = { ...catalog, items: [generated] };
  const result = await buildBulletinCatalogPlan(template, single, read, signal);
  assert.deepEqual(
    result.sources.map(s => [s.id, s.kind, s.root]),
    [
      ['audio:' + key, 'audio', graphs.audio.root],
      ['metadata-no-cover:' + key, 'metadata', graphs.metadata.root]
    ]
  );
  const artwork = new Set(graphs.cover.blocks.map(b => b.cid));
  assert.deepEqual(reads.sort(), [...indexes.keys()].filter(id => !artwork.has(id)).sort());
  generated.coverVariants = [];
  assert.deepEqual(await buildBulletinCatalogPlan(result, single, read, signal), result);
  // Add a standard-layout track with uploaded artwork to the compact one.
  const uploaded = await fixture();
  for (const [cid, bytes] of uploaded.indexes) indexes.set(cid, bytes);
  reads.length = 0;
  const mixed = { items: [uploaded.item, generated], pagination: { total: 2, nextCursor: null } };
  const combined = await buildBulletinCatalogPlan(result, mixed, read, signal);
  assert.equal(combined.sources.length, 5);
  assert.deepEqual(combined.sources.slice(0, 2), result.sources);
  const inventory = artistInventory(combined);
  assert.equal(inventory.get(key)?.hasCover, false);
  assert.equal(inventory.get(uploaded.item.runtimeAddress.toLowerCase() + ':' + uploaded.item.hash)?.hasCover, true);
  assert.deepEqual(new Set(reads), new Set(indexes.keys()));
  assert.equal(reads.filter(id => id === uploaded.graphs.cover.root).length, 1);
  mixed.items.reverse();
  assert.deepEqual(await buildBulletinCatalogPlan(combined, mixed, read, signal), combined);
});

test('a mismatched generated cover or variant anywhere in the catalog fails before reading', async () => {
  const { template, item, read, reads } = await fixture();
  const hash = '0x' + 'ab'.repeat(32);
  const imageRef = 'dotify:cover:' + hash;
  const other = 'dotify:cover:' + item.hash;
  const generated = { ...item, hash, imageRef, coverVariants: [] };
  for (const fields of [
    { imageRef: other },
    { imageRef: 'dotify:cover:0x' + 'AB'.repeat(32) },
    { imageRef: imageRef + '/' },
    { coverVariants: [imageRef, imageRef] },
    { coverVariants: [other] },
    { coverVariants: [item.imageRef] },
    { imageRef: item.imageRef, coverVariants: [imageRef] }
  ]) {
    const catalog = { items: [item, { ...generated, ...fields }], pagination: { total: 2, nextCursor: null } };
    await assert.rejects(buildBulletinCatalogPlan(template, catalog, read, signal));
  }
  assert.deepEqual(reads, []);
});

test('conflicts with an earlier recording source stop the catalog before index reads', async () => {
  const { template, catalog, item, read, reads } = await fixture();
  const generated = { ...catalog, items: [{ ...item, imageRef: 'dotify:cover:' + item.hash, coverVariants: [] }] };
  const uploaded = await buildBulletinCatalogPlan(template, catalog, read, signal);
  const fallback = await buildBulletinCatalogPlan(template, generated, read, signal);
  const [audio, cover, metadata] = uploaded.sources;
  const marked = fallback.sources[1];
  reads.length = 0;
  for (const conflict of [
    cover,
    metadata,
    { ...marked, kind: 'cover' as const },
    { ...marked, id: marked.id.toUpperCase() },
    { ...cover, id: 'old:' + cover.id },
    { ...metadata, id: 'old:' + metadata.id.toUpperCase() },
    { ...cover, id: audio.id, kind: audio.kind },
    { ...cover, id: marked.id, kind: marked.kind }
  ]) {
    await assert.rejects(buildBulletinCatalogPlan({ ...template, sources: [conflict] }, generated, read, signal), /historical/);
  }
  await assert.rejects(buildBulletinCatalogPlan(uploaded, generated, read, signal), /historical/);
  await assert.rejects(buildBulletinCatalogPlan(fallback, catalog, read, signal), /historical/);
  const prior = Array.from({ length: MAX_SOURCES - 1 }, (_, n) => ({ ...metadata, id: 'historical-' + n }));
  await assert.rejects(buildBulletinCatalogPlan({ ...template, sources: prior }, generated, read, signal), /too large/);
  assert.deepEqual(reads, []);
  const unrelated = { ...cover, id: 'old:' + cover.id.replace(item.runtimeAddress.toLowerCase(), '0x' + '1a'.repeat(20)) };
  const retained = await buildBulletinCatalogPlan({ ...template, sources: [unrelated] }, generated, read, signal);
  assert.ok(retained.sources.some(s => s.id === unrelated.id));
});

test('truncated pages, duplicates, unknown roots, extra references and wrong networks fail before reading', async () => {
  const { template, catalog, item, read, reads, graphs } = await fixture();
  for (const invalid of [
    { ...catalog, pagination: { total: 2, nextCursor: null } },
    { ...catalog, pagination: { total: 1, nextCursor: 'more' } },
    { ...catalog, items: [] },
    { items: [item, { ...item, runtimeAddress: item.runtimeAddress.toLowerCase() }], pagination: { total: 2, nextCursor: null } },
    ...[
      { audioRef: 'https://example.invalid' },
      { metadataRef: '' },
      { bulletinRef: 'other' },
      { imageRef: 'ipfs://root/../cover' },
      { coverVariants: ['ipfs://' + graphs.audio.root + '/cover/64.webp'] },
      { audioRef: item.audioRef.split('://')[0] + '://' + graphs.audio.blocks[0].cid }
    ].map(fields => ({ ...catalog, items: [{ ...item, ...fields }] }))
  ])
    await assert.rejects(buildBulletinCatalogPlan(template, invalid, read, signal));
  await assert.rejects(buildBulletinCatalogPlan({ ...template, identity: { ...template.identity, genesis: '0x' + '00'.repeat(32) } }, catalog, read, signal));
  await assert.rejects(buildBulletinCatalogPlan(template, catalog, read, AbortSignal.abort()));
  assert.deepEqual(reads, []);
});

test('missing index, forged content, wrong layout or cancellation cannot produce partial coverage', async () => {
  const { template, catalog, graphs, item, read } = await fixture();
  await assert.rejects(
    buildBulletinCatalogPlan(template, catalog, async id => (id === graphs.metadata.root ? Buffer.from('other') : read(id)), signal),
    /does not match/
  );
  await assert.rejects(
    buildBulletinCatalogPlan(
      template,
      catalog,
      async id => {
        if (id === graphs.cover.root) throw new Error('unavailable');
        return read(id);
      },
      signal
    ),
    /unavailable/
  );
  const abort = new AbortController();
  await assert.rejects(
    buildBulletinCatalogPlan(
      template,
      catalog,
      async id => {
        abort.abort();
        return read(id);
      },
      abort.signal
    ),
    { name: 'AbortError' }
  );
  item.audioRef = item.audioRef.replace('ipfs://', 'bulletin-pack-v1://');
  await assert.rejects(buildBulletinCatalogPlan(template, catalog, read, signal), /layout/);
});

test('authenticated but contradictory link sizes and unsupported directory entries are rejected', async () => {
  const cid = (bytes: Uint8Array, code: number) => CID.createV1(code, create(0xb220, blake2b(bytes, { dkLen: 32 })));
  const raw = cid(Buffer.from('fixture'), 0x55);
  const link = { Name: 'entry', Hash: raw, Tsize: 7 };
  for (const Links of [
    [link, { ...link, Name: 'other', Tsize: 8 }],
    [link, link],
    [{ ...link, Name: '..' }],
    [{ ...link, Tsize: 0 }],
    [{ ...link, Tsize: 600000 }]
  ]) {
    const bytes: unknown = dagPB.encode(dagPB.prepare({ Data: new UnixFS({ type: 'directory' }).marshal(), Links }));
    assert.ok(bytes instanceof Uint8Array);
    const root = cid(bytes, dagPB.code).toString();
    await assert.rejects(
      inventoryBulletinDirectory(
        root,
        async id => {
          assert.equal(id, root);
          return bytes;
        },
        signal
      )
    );
  }
});

test('operator CLI writes a new private plan only, never prints the catalog or accepts credentialed endpoints', async t => {
  const { template, catalog, indexes, read, item } = await fixture();
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'dotify-plan-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const base = join(dir, 'template.json'),
    data = join(dir, 'catalog.json'),
    mock = join(dir, 'rpc.mjs'),
    output = join(dir, 'plan.json');
  await writeFile(base, JSON.stringify(template), { mode: 0o600 });
  await writeFile(data, JSON.stringify(catalog), { mode: 0o600 });
  // The subprocess can only resolve synthetic DAG-PB blocks. No network.
  await writeFile(
    mock,
    `
    const indexes = ${JSON.stringify(Object.fromEntries([...indexes].map(([key, b]) => [key, '0x' + Buffer.from(b).toString('hex')])))};
    globalThis.fetch=async (url,options)=>{
      const {id,method,params} = JSON.parse(options.body);
      const result = method==='chain_getBlockHash' ? '${BULLETIN_MEDIA_GENESIS}' : method==='bitswap_v1_get' ? indexes[params[0]] : null;
      if(!result)throw new Error('unexpected RPC');
      return Response.json({jsonrpc:'2.0', id, result});
    };
  `,
    { mode: 0o600 }
  );
  const script = new URL('../scripts/buildBulletinPlan.ts', import.meta.url).pathname;
  const run = (endpoint = 'https://example.invalid', target = output) =>
    promisify(execFile)(process.execPath, ['--import', 'tsx', '--import', mock, script, 'catalog', base, data, endpoint, target], { timeout: 15000 });
  const { stdout } = await run();
  assert.equal(JSON.parse(stdout).retentionChecked, false);
  assert.ok(!stdout.includes(item.title));
  assert.equal((await stat(output)).mode & 0o777, 0o600);
  const text = await readFile(output, 'utf8');
  assert.deepEqual(conservationPlanSchema.parse(JSON.parse(text)), await buildBulletinCatalogPlan(template, catalog, read, signal));
  const rejected = (error: Error & { stdout?: string; stderr?: string; code?: number }) =>
    error.code === 1 &&
    error.stdout === '' &&
    error.stderr === 'BULLETIN_PLAN_INCOMPLETE: check private inputs, source completeness, Bulletin indexes and unused output path.\n';
  await assert.rejects(run(), rejected);
  assert.equal(await readFile(output, 'utf8'), text);
  await assert.rejects(run('https://operator:canary@example.invalid', output + '2'), rejected);
  await chmod(data, 0o644);
  await assert.rejects(run(undefined, output + '2'), rejected);
  await assert.rejects(stat(output + '2'), { code: 'ENOENT' });
});
