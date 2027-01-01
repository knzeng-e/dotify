// The producer holds a disposable wallet, encoder work directory and a mock
// Bulletin. Hand the reader only independent pins, a scoped key and archives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { parseStreamingManifest, verifyStreamingManifest, decryptStreamingObject } from '../../src/services/streamingFormat.ts';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { artistHost, cap, makeDraft } from './recordingFixture.mjs';
import { compactBulletinFiles } from '../../src/services/bulletinCompactGraph.ts';
import { inventoryBulletinDirectory } from '../../src/services/bulletinDirectoryInventory.ts';
import { recordingSourceId } from '../../src/services/recordingSourceId.ts';
import { prepareStudioRecording, recordingIdentity } from '../../src/services/artistPublication/recording.ts';
import { readAuthenticatedCompactObject } from '../../src/services/bulletinCompactReader.ts';
import { COMPACT_BULLETIN_LAYOUT, STANDARD_BULLETIN_LAYOUT } from '../../src/services/bulletinStorageLayout.ts';
import { configuration, inventory } from '../../src/services/artistPublication/ledger.ts';
import { recoverArchivedRecording } from '../../src/services/artistPublication/recordingArchive.ts';
import { checkpointHash } from '../../src/services/bulletinCheckpointFiles.ts';
import { capturePublishedBulletinArchive } from '../../src/services/bulletinPublishedArchive.ts';
import { checkBulletinTrackBackup, withVerifiedBulletinTrackBackup } from '../../src/services/bulletinTrackBackup.ts';
import { readPublicAsset, measurePublicAssetGraph } from '../../src/services/bulletinPublicAssets.ts';
import { readBulletinMediaPath, verifyBulletinBlock, buildBulletinDirectoryGraph } from '../../src/services/bulletinGraph.ts';

const signal = new AbortController().signal;
const save = async (file, value) => {
  const bytes = JSON.stringify(value);
  await writeFile(file, bytes, { mode: 0o600 });
  return checkpointHash(bytes);
};

// Decode only synthetic fixtures. The reader has to follow
// the reconstructed graph for every fragment, including the final seconds.
async function decodeRenditions(get, root, manifestBytes, scope, key, { compact = false, durationSeconds = 9 } = {}) {
  const manifest = parseStreamingManifest(manifestBytes);
  verifyStreamingManifest(manifest, key, scope);
  assert.deepEqual(
    manifest.renditions.map(r => r.bitrateKbps),
    [96, 160, 320]
  );
  for (const rendition of manifest.renditions) {
    const clear = [];
    let input, pcm;
    try {
      if (durationSeconds === 2) assert.equal(rendition.segments.length, 1);
      else assert.ok(rendition.segments.length > 1);
      for (const part of [rendition.init, ...rendition.segments]) {
        const bytes = compact
          ? await readAuthenticatedCompactObject({
              readBlock: get,
              root,
              manifestBytes,
              key,
              scope,
              objectPath: part.path,
              maxBytes: part.encryptedLength,
              signal
            })
          : await readBulletinMediaPath(get, root, part.path, part.encryptedLength, signal);
        clear.push(decryptStreamingObject(bytes, key, manifest, part));
      }
      input = Buffer.concat(clear);
      pcm = execFileSync(
        process.env.DOTIFY_TEST_FFMPEG,
        [
          '-nostdin',
          '-v',
          'error',
          '-xerror',
          '-protocol_whitelist',
          'pipe',
          '-f',
          'mp4',
          '-i',
          'pipe:0',
          '-map',
          '0:a:0',
          '-ac',
          '1',
          '-ar',
          '12000',
          '-f',
          's16le',
          'pipe:1'
        ],
        { input, timeout: 15000, maxBuffer: 256 * 1024, env: { LANG: 'C', LC_ALL: 'C' } }
      );
      const samples = pcm.length / 2;
      assert.ok(samples >= (durationSeconds - 0.1) * 12000 && samples <= (durationSeconds + 0.2) * 12000);
      for (const start of [0, samples - 12000]) {
        let energy = 0;
        for (let i = start; i < start + 12000; i++) energy += (pcm.readInt16LE(i * 2) / 32768) ** 2;
        assert.ok(Math.sqrt(energy / 12000) > 0.001, 'Expected signal at both ends of each recording');
      }
    } finally {
      for (const part of clear) part.fill(0);
      input?.fill(0);
      pcm?.fill(0);
    }
  }
}

async function publish(dir, studio) {
  const host = artistHost(dir);
  await host.init();
  const work = join(dir, 'encoder');
  await mkdir(work, { mode: 0o700 });
  const source = await makeDraft(work, host.who, 1, studio?.durationSeconds);
  const { key, files, scope } = source;
  source.master.fill(0);
  let { draft, release } = source;
  if (studio) {
    draft = await prepareStudioRecording(
      scope,
      { audio: files.audio, cover: studio.generated ? [] : files.cover },
      key,
      signal,
      assets => ({ ...release, assets }),
      studio.layout
    );
    const metadata = draft.sources().find(s => s.kind === 'metadata');
    const { bytes } = await readPublicAsset(async cid => draft.block(cid).bytes, metadata.root, 'release.json', signal);
    release = JSON.parse(bytes);
    files.metadata[0].bytes = bytes;
  }
  const writer = host.writer();
  const choice = { kind: 'publish', months: 6 };
  const consent = (await writer.review(draft, choice)).consent;
  assert.ok((await writer.review(draft, choice, consent)).held);
  for (let n = 0; ; n++) {
    assert.ok(n <= 2 * new Set(draft.sources().flatMap(s => s.blocks.map(b => b.cid))).size);
    const step = await writer.next(draft);
    if (step.status === 'covered') break;
    assert.equal(step.status, 'confirmed');
  }
  const { plan } = await writer.portfolio();
  const planFile = join(dir, 'plan.json');
  const expectedPlanSha256 = await save(planFile, plan);
  const archives = [];
  for (const { kind, root } of plan.sources) {
    const directory = join(dir, kind);
    const { manifestSha256 } = await capturePublishedBulletinArchive({ root, destination: directory, readBlock: host.port.read, signal });
    archives.unshift({ kind, directory, manifestSha256 });
  }
  const descriptorFile = join(dir, 'recovery.json');
  const descriptor = {
    ...(studio?.generated ? { schema: 'dotify.bulletin.track-backup.v2', cover: 'generated' } : { schema: 'dotify.bulletin.track-backup.v1' }),
    runtimeAddress: host.who.runtime,
    hash: scope.contentHash,
    planFile,
    expectedPlanSha256,
    archives
  };
  await save(descriptorFile, descriptor);
  const journal = join(configuration(dir, host.who, cap).directory, 'recordings.json');
  const original = await readFile(journal);
  const {
    binding,
    tracks: [{ id, content, sources }],
    open
  } = JSON.parse(original);
  assert.equal(open, null);
  assert.equal(id, draft.id);
  const metadataHash = checkpointHash(files.metadata[0].bytes);
  const manifestHash = checkpointHash(files.audio.find(f => f.path === 'manifest.json').bytes);
  const pins = {
    artist: host.who,
    bounds: cap,
    approved: { binding, id, content, sources },
    keyVersion: scope.keyVersion,
    releaseKey: Buffer.from(key),
    descriptorFile,
    signal
  };
  key.fill(0);
  host.state.blocks.clear();
  host.state.receipts.clear();
  for (const f of [...files.audio, ...files.cover, ...files.metadata]) f.bytes.fill(0);
  await rm(work, { recursive: true });
  return { pins, descriptor, journal, original, manifestHash, metadataHash, release, scope };
}

test('reopen the exact completed recording from private archives without the publisher or working files', async t => {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'dotify-recording-archive-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { pins, descriptor, journal, original, metadataHash, manifestHash, release, scope } = await publish(dir);
  t.after(() => pins.releaseKey.fill(0));
  const { approved, descriptorFile } = pins;
  const before = (await readdir(dir, { recursive: true })).sort();
  await t.test('fresh preparation preserves every CID and the two original manifests', async () => {
    const draft = await recoverArchivedRecording(pins);
    assert.deepEqual(draft.scope, scope);
    assert.equal(draft.id, approved.id);
    assert.deepEqual(draft.sources(), approved.sources);
    for (const source of approved.sources)
      for (const { cid, bytes } of source.blocks) {
        const block = draft.block(cid);
        assert.equal(block.cid, cid);
        assert.equal(block.bytes.length, bytes);
        assert.equal(verifyBulletinBlock(cid, block.bytes).code, block.codec);
      }
    const get = async cid => draft.block(cid).bytes;
    const root = kind => approved.sources.find(s => s.kind === kind).root;
    const manifestBytes = await readBulletinMediaPath(get, root('audio'), 'manifest.json', 256 * 1024, signal);
    assert.equal(checkpointHash(manifestBytes), manifestHash);
    await decodeRenditions(get, root('audio'), manifestBytes, scope, pins.releaseKey);
    const { bytes } = await readPublicAsset(get, root('metadata'), 'release.json', signal);
    assert.equal(checkpointHash(bytes), metadataHash);
    assert.deepEqual(JSON.parse(bytes), release);
    const refs = {
      audio: release.assets.audioCID,
      cover: release.assets.coverCID,
      metadata: 'ipfs://' + root('metadata') + '/release.json'
    };
    const surface = JSON.parse(JSON.stringify(draft));
    assert.deepEqual(surface, { id: approved.id, scope, refs, ...('canRegister' in surface ? { canRegister: true } : {}) });
    assert.deepEqual((await readdir(dir, { recursive: true })).sort(), before);
  });
  const denied = async changes => assert.rejects(recoverArchivedRecording({ ...pins, ...changes }), { message: 'Could not verify the archived recording' });
  await t.test('wrong identity, key, key version or approval cannot select the same recording', async () => {
    const key = Buffer.from(pins.releaseKey);
    await denied({ artist: artistHost(dir, pins.artist.runtime.slice(2, 4)).who });
    await denied({ artist: { ...pins.artist, runtime: '0x' + '99'.repeat(20) } });
    await denied({ releaseKey: Buffer.alloc(32) });
    await denied({ keyVersion: 'dotify-content-key-v4' });
    await denied({ approved: { ...approved, id: '0'.repeat(64) } });
    await denied({ approved: { ...approved, sources: approved.sources.slice(0, 2) } });
    await denied({ approved: { ...approved, content: '0x' + '66'.repeat(32) } });
    assert.ok(pins.releaseKey.equals(key));
    key.fill(0);
  });
  await t.test('the original directory and limits are part of the approval', async () => {
    await denied({ artist: { ...pins.artist, directoryAddress: '0x' + 'de'.repeat(20) } });
    await denied({ bounds: { ...pins.bounds, maxBytes: cap.maxBytes + 1 } });
    await denied({ approved: { ...approved, binding: 'b'.repeat(64) } });
  });
  await t.test('another native artist cannot reuse an approval even with a matching replacement plan', async () => {
    const artist = artistHost(dir, pins.artist.runtime.slice(2, 4)).who;
    const plan = JSON.parse(await readFile(descriptor.planFile));
    plan.identity.account = artist.account;
    const planFile = join(dir, 'foreign-plan.json');
    const expectedPlanSha256 = await save(planFile, plan);
    const other = join(dir, 'foreign.json');
    await save(other, { ...descriptor, planFile, expectedPlanSha256 });
    await denied({ descriptorFile: other });
    await denied({ artist, descriptorFile: other });
  });
  await t.test('private cancellation reasons never escape', async () => {
    const secret = 'private-marker';
    const reason = new Error(secret);
    const cancelled = AbortSignal.abort(reason);
    await assert.rejects(
      recoverArchivedRecording({ ...pins, signal: cancelled }),
      err => err.name === 'AbortError' && !err.message.includes(secret) && err.cause === undefined
    );
  });
  await t.test('the last read ends when a consumer returns or throws', async () => {
    for (const failed of [false, true]) {
      let graph;
      const active = withVerifiedBulletinTrackBackup(descriptorFile, signal, async backup => {
        graph = backup.graphs.get('metadata');
        assert.ok((await graph.readBlock(graph.root, signal)).length > 0);
        if (failed) throw new Error('test refusal');
      });
      if (failed) await assert.rejects(active, /test refusal/);
      else await active;
      await assert.rejects(graph.readBlock(graph.root, signal), { name: 'AbortError' });
    }
  });
  await t.test('a changed archive after the last read suppresses an otherwise valid result', async () => {
    const file = join(descriptor.archives[0].directory, 'archive.json');
    const original = await readFile(file);
    try {
      await assert.rejects(
        withVerifiedBulletinTrackBackup(descriptorFile, signal, async backup => {
          const graph = backup.graphs.get(descriptor.archives[0].kind);
          await graph.readBlock(graph.root, signal);
          await writeFile(file, Buffer.concat([original, Buffer.from(' ')]));
          return true;
        }),
        /Published archive manifest changed/
      );
    } finally {
      await writeFile(file, original);
    }
  });
  await t.test('a substituted price has a complete, internally coherent archive but a different approved identity', async () => {
    const changed = structuredClone(release);
    changed.track.priceDot = '3';
    changed.settlement.pricePlanck = '3000000000000000000';
    const graph = await measurePublicAssetGraph([{ path: 'release.json', bytes: Buffer.from(JSON.stringify(changed)) }], 'metadata', scope, signal);
    const directory = join(dir, 'changed');
    const { manifestSha256 } = await capturePublishedBulletinArchive({
      root: graph.root,
      destination: directory,
      readBlock: async cid => graph.blocks.find(b => b.cid === cid).bytes,
      signal
    });
    const plan = JSON.parse(await readFile(descriptor.planFile));
    const meta = plan.sources.find(s => s.kind === 'metadata');
    meta.root = graph.root;
    meta.blocks = graph.blocks.map(b => ({ cid: b.cid, bytes: b.bytes.length }));
    const planFile = join(dir, 'other-plan.json');
    const expectedPlanSha256 = await save(planFile, plan);
    const other = join(dir, 'other-descriptor.json');
    await save(other, {
      ...descriptor,
      planFile,
      expectedPlanSha256,
      archives: descriptor.archives.map(a => (a.kind === 'metadata' ? { kind: a.kind, directory, manifestSha256 } : a))
    });
    assert.ok((await checkBulletinTrackBackup(other, signal)).metadataBlocks > 0);
    await denied({ descriptorFile: other });
    await denied({ descriptorFile: other, approved: { ...approved, sources: plan.sources } });
  });
  await t.test('an in-flight change to caller input cannot redirect recovery', async () => {
    const next = { ...pins, artist: { ...pins.artist }, releaseKey: Buffer.from(pins.releaseKey), approved: structuredClone(approved) };
    const active = recoverArchivedRecording(next);
    next.artist.runtime = '0x' + 'ff'.repeat(20);
    next.approved.sources.length = 0;
    next.releaseKey.fill(0);
    assert.equal((await active).id, approved.id);
  });
  await t.test('cancellation and a lost cover block cannot yield a usable recording', async () => {
    const controller = new AbortController();
    const active = recoverArchivedRecording({ ...pins, signal: controller.signal });
    controller.abort();
    await assert.rejects(active, { name: 'AbortError' });
    const cover = descriptor.archives.find(a => a.kind === 'cover');
    const objects = join(cover.directory, 'objects');
    await rm(join(objects, (await readdir(objects))[0]));
    await denied({});
    await assert.rejects(checkBulletinTrackBackup(descriptorFile, signal));
  });
  assert.ok(original.equals(await readFile(journal)));
});

for (const layout of [STANDARD_BULLETIN_LAYOUT, COMPACT_BULLETIN_LAYOUT])
  for (const generated of [false, true])
    test(`rebuild the Studio ${layout} recording with ${generated ? 'generated' : 'uploaded'} artwork after losing the encoder`, async t => {
      const dir = await mkdtemp(join(await realpath(tmpdir()), 'dotify-studio-archive-'));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const { pins, descriptor, journal, original, metadataHash, manifestHash, release, scope } = await publish(dir, { layout, generated });
      t.after(() => pins.releaseKey.fill(0));
      const { approved, descriptorFile } = pins;
      const root = kind => approved.sources.find(s => s.kind === kind)?.root;
      const compact = layout === COMPACT_BULLETIN_LAYOUT;
      assert.equal(descriptor.archives.length, generated ? 2 : 3);
      assert.equal(release.assets.coverCID, generated ? '' : root('cover') + '/cover/640.webp');
      assert.equal(release.assets.audioCID, compact ? 'dotify:enc:v3:key-v3:bulletin-pack-v1://' + root('audio') : root('audio'));
      assert.equal((await checkBulletinTrackBackup(descriptorFile, signal)).coverBlocks === 0, generated);
      if (!generated) {
        const lost = join(dir, 'lost-picture.json');
        await save(lost, {
          ...descriptor,
          schema: 'dotify.bulletin.track-backup.v2',
          cover: 'generated',
          archives: descriptor.archives.filter(a => a.kind !== 'cover')
        });
        await assert.rejects(recoverArchivedRecording({ ...pins, descriptorFile: lost }), { message: 'Could not verify the archived recording' });
      }
      const before = (await readdir(dir, { recursive: true })).sort();
      const draft = await recoverArchivedRecording(pins);
      assert.deepEqual(draft.sources(), approved.sources);
      assert.equal(draft.id, approved.id);
      assert.equal(draft.refs.cover, generated ? 'dotify:cover:' + scope.contentHash : 'ipfs://' + release.assets.coverCID);
      assert.equal(draft.refs.audio, 'dotify:enc:v3:key-v3:' + (compact ? 'bulletin-pack-v1' : 'ipfs') + '://' + root('audio'));
      const get = async cid => draft.block(cid).bytes;
      const manifestBytes = await readBulletinMediaPath(get, root('audio'), 'manifest.json', 256 * 1024, signal);
      assert.equal(checkpointHash(manifestBytes), manifestHash);
      const { bytes } = await readPublicAsset(get, root('metadata'), 'release.json', signal);
      assert.equal(checkpointHash(bytes), metadataHash);
      assert.deepEqual(JSON.parse(bytes), release);
      await decodeRenditions(get, root('audio'), manifestBytes, scope, pins.releaseKey, { compact });
      assert.deepEqual((await readdir(dir, { recursive: true })).sort(), before);
      assert.ok(original.equals(await readFile(journal)));
    });

test('rebuild a startup-only compact Studio recording with generated artwork and no packs', async t => {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'dotify-studio-archive-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const durationSeconds = 2;
  const { pins, journal, original, manifestHash, release, scope } = await publish(dir, { layout: COMPACT_BULLETIN_LAYOUT, generated: true, durationSeconds });
  t.after(() => pins.releaseKey.fill(0));
  const before = (await readdir(dir, { recursive: true })).sort();
  const draft = await recoverArchivedRecording(pins);
  assert.equal(draft.id, pins.approved.id);
  assert.deepEqual(draft.scope, scope);
  assert.deepEqual(draft.sources(), pins.approved.sources);
  const root = pins.approved.sources.find(s => s.kind === 'audio').root;
  assert.equal(draft.refs.audio, 'dotify:enc:v3:key-v3:bulletin-pack-v1://' + root);
  assert.equal(draft.refs.cover, 'dotify:cover:' + scope.contentHash);
  assert.equal(release.track.durationSeconds, durationSeconds);
  const get = async cid => draft.block(cid).bytes;
  const { files } = await inventoryBulletinDirectory(root, get, signal);
  assert.deepEqual(
    new Set(files.keys()),
    new Set(['layout.json', 'manifest.json', 'archive/master.bin', ...[96, 160, 320].flatMap(rate => [rate + '/init.bin', rate + '/segment-000.bin'])])
  );
  const manifestBytes = await readBulletinMediaPath(get, root, 'manifest.json', 256 * 1024, signal);
  assert.equal(checkpointHash(manifestBytes), manifestHash);
  await decodeRenditions(get, root, manifestBytes, scope, pins.releaseKey, { compact: true, durationSeconds });
  assert.deepEqual((await readdir(dir, { recursive: true })).sort(), before);
  assert.ok(original.equals(await readFile(journal)));
});

// Give every altered byte a matching new CID, plan, descriptor and ID.
// This tests the archive's internal consistency even if all the readable
// inventories agree. In practice the approval always comes from elsewhere.
test('a readdressed archive still has to describe one complete encrypted recording', async t => {
  const dir = await mkdtemp(join(await realpath(tmpdir()), 'dotify-recording-alternate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { who } = artistHost(dir);
  const config = configuration(dir, who, cap);
  const { key, release, files, scope, master } = await makeDraft(dir, who);
  master.fill(0);
  t.after(() => key.fill(0));
  const keyDigest = checkpointHash(key);
  const packed = compactBulletinFiles(files.audio).files;
  const last = parts => parts.find(f => f.path === '320/pack.bin');
  const reference = root => 'dotify:enc:v3:key-v3:bulletin-pack-v1://' + root;
  const variants = [
    { name: 'unchanged control' },
    { name: 'standard label on packed data', assets: root => ({ audioCID: root }) },
    { name: 'wrong root', assets: () => ({ audioCID: release.assets.audioCID.replace('ipfs://', 'bulletin-pack-v1://') }) },
    { name: 'wrong key version in reference', assets: root => ({ audioCID: reference(root).replace('key-v3:', 'key-v2:') }) },
    { name: 'artwork without a cover archive', assets: () => ({ coverCID: release.assets.coverCID.slice('ipfs://'.length) }) },
    {
      name: 'missing final byte',
      media: parts => {
        last(parts).bytes = last(parts).bytes.slice(0, -1);
      }
    },
    { name: 'undeclared extra file', media: parts => parts.push({ path: '320/second.bin', bytes: Buffer.of(1) }) },
    {
      name: 'wrong marker with same length',
      media: parts => {
        const marker = parts.find(f => f.path === 'layout.json');
        marker.bytes = Buffer.from(Buffer.from(marker.bytes).toString().replace('262144', '262145'));
      }
    },
    {
      name: 'different last segment with unchanged sizes',
      media: parts => {
        const bytes = last(parts).bytes;
        bytes[bytes.length - 1] ^= 1;
      }
    }
  ];
  for (const variant of variants)
    await t.test(variant.name, async () => {
      const work = await mkdtemp(join(dir, 'case-'));
      const parts = structuredClone(packed);
      variant.media?.(parts);
      const audio = await buildBulletinDirectoryGraph(parts, signal);
      const assets = { encrypted: true, coverCID: '', keyVersion: scope.keyVersion, audioCID: reference(audio.root), ...variant.assets?.(audio.root) };
      const metadata = await measurePublicAssetGraph(
        [{ path: 'release.json', bytes: Buffer.from(JSON.stringify({ ...release, assets })) }],
        'metadata',
        scope,
        signal
      );
      const sources = [],
        archives = [];
      for (const [kind, graph] of Object.entries({ audio, metadata })) {
        sources.push({
          kind,
          id: recordingSourceId(kind, who.runtime, scope.contentHash, false),
          root: graph.root,
          blocks: graph.blocks.map(b => ({ cid: b.cid, bytes: b.bytes.length }))
        });
        const directory = join(work, kind);
        const { manifestSha256 } = await capturePublishedBulletinArchive({
          root: graph.root,
          destination: directory,
          readBlock: async cid => graph.blocks.find(b => b.cid === cid).bytes,
          signal
        });
        archives.push({ kind, directory, manifestSha256 });
      }
      const planFile = join(work, 'plan.json');
      const expectedPlanSha256 = await save(planFile, inventory(config, sources));
      const descriptorFile = join(work, 'recovery.json');
      await save(descriptorFile, {
        schema: 'dotify.bulletin.track-backup.v2',
        cover: 'generated',
        planFile,
        expectedPlanSha256,
        runtimeAddress: who.runtime,
        hash: scope.contentHash,
        archives
      });
      const approved = { binding: config.binding, content: scope.contentHash, sources, id: recordingIdentity(scope, sources) };
      const summary = await checkBulletinTrackBackup(descriptorFile, signal);
      assert.ok(summary.audioBlocks > 0 && summary.metadataBlocks > 0);
      const before = (await readdir(work, { recursive: true })).sort();
      const request = recoverArchivedRecording({ descriptorFile, artist: who, bounds: cap, approved, keyVersion: scope.keyVersion, releaseKey: key, signal });
      if (variant.media || variant.assets) await assert.rejects(request, { message: 'Could not verify the archived recording' });
      else assert.equal((await request).id, approved.id);
      assert.equal(checkpointHash(key), keyDigest);
      assert.deepEqual((await readdir(work, { recursive: true })).sort(), before);
    });
});
