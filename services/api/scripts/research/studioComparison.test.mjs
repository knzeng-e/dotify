import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { readAuthenticatedCompactObject } from '../../src/services/bulletinCompactReader.ts';
import { readBulletinDirectoryPath } from '../../src/services/bulletinGraph.ts';
import { readPublicAsset } from '../../src/services/bulletinPublicAssets.ts';
import { compactFixture } from './compactLayoutFixture.mjs';
import { studioComparison } from './studioComparison.mjs';

const signal = new AbortController().signal;
const fixture = () => compactFixture({ masterBytes: 1200, segments: 3, segmentBytes: [480, 840, 1560] });
const encoded = files => files.map(({ path, bytes }) => ({ name: path, bytes: Buffer.from(bytes) }));
const reader = graph => {
  const blocks = new Map(graph.blocks.map(({ cid, bytes }) => [cid, bytes]));
  return async cid => blocks.get(cid);
};

test('one Studio input supplies both layouts, a shared responsive cover and four unsigned manifests', async () => {
  const { scope, files, manifest, manifestBytes, key } = fixture();
  const input = encoded(files);
  const pending = studioComparison(scope, input, signal);
  for (const file of input) file.bytes.fill(0);
  const scenarios = await pending;
  assert.deepEqual(
    scenarios.map(({ layout, artwork }) => [layout, artwork]),
    [
      ['unixfs-files-v1', 'uploaded'],
      ['unixfs-files-v1', 'generated'],
      ['rendition-pack-v1', 'uploaded'],
      ['rendition-pack-v1', 'generated']
    ]
  );
  const [standard, generated, compact, compactGenerated] = scenarios;
  assert.ok(standard.audio === generated.audio && compact.audio === compactGenerated.audio);
  assert.notEqual(standard.audio.root, compact.audio.root);
  assert.ok(standard.cover === compact.cover && generated.cover === null && compactGenerated.cover === null);
  assert.equal(new Set(scenarios.map(s => s.metadata.root)).size, 4);

  for (const { audio, layout } of [standard, compact]) {
    assert.deepEqual(audio.scope, scope);
    assert.equal(audio.generation, manifest.generation);
    const readBlock = reader(audio);
    for (const { path, bytes } of files) {
      const actual =
        layout === 'rendition-pack-v1' && /^(96|160|320)\//.test(path)
          ? await readAuthenticatedCompactObject({ readBlock, root: audio.root, manifestBytes, key, scope, objectPath: path, maxBytes: bytes.length, signal })
          : await readBulletinDirectoryPath(readBlock, audio.root, path, bytes.length, signal);
      assert.ok(Buffer.from(actual).equals(bytes), path);
    }
  }

  const cover = standard.cover;
  const readCover = reader(cover);
  for (const [file, width] of [
    ['original.png', 720],
    ['placeholder.webp', 24],
    ['64.webp', 64],
    ['160.webp', 160],
    ['320.webp', 320],
    ['640.webp', 640]
  ]) {
    const { bytes } = await readPublicAsset(readCover, cover.root, 'cover/' + file, signal);
    const info = await sharp(bytes).metadata();
    assert.deepEqual([info.width, info.height, info.format], [width, width, file.split('.')[1]]);
    if (file === 'original.png') assert.ok(bytes.length > 256 * 1024);
  }

  let common;
  for (const { audio, layout, artwork, metadata } of scenarios) {
    const { bytes } = await readPublicAsset(reader(metadata), metadata.root, 'release.json', signal);
    const { assets, ...release } = JSON.parse(bytes.toString());
    assert.deepEqual(assets, {
      audioCID: layout === 'unixfs-files-v1' ? audio.root : 'dotify:enc:v3:key-v3:bulletin-pack-v1://' + audio.root,
      coverCID: artwork === 'uploaded' ? cover.root + '/cover/640.webp' : '',
      encrypted: true,
      keyVersion: scope.keyVersion
    });
    assert.equal(release.createdAt, '2026-12-30T00:00:00.000Z');
    assert.equal(release.track.contentHash, scope.contentHash);
    assert.equal(release.track.durationSeconds, manifest.durationSeconds);
    assert.equal(release.track.zone, 'Studio');
    assert.equal(release.track.accessMode, 'free');
    assert.equal(release.track.requiredPersonhood, 'None');
    assert.equal(release.evm, undefined);
    assert.deepEqual(release.settlement, { target: 'evm', royaltyBps: 10000, pricePlanck: '0' });
    assert.deepEqual(release.royalties, [{ recipient: '0x' + '22'.repeat(20), bps: 10000 }]);
    common ??= release;
    assert.deepEqual(release, common);
  }

  // A canceled comparison cannot change the roots of a concurrent replacement.
  const prior = new AbortController();
  const interrupted = studioComparison(scope, encoded(files), prior.signal);
  const replacement = studioComparison(scope, encoded(files).reverse(), signal);
  prior.abort();
  await assert.rejects(interrupted, { name: 'AbortError' });
  const roots = rows => rows.map(({ audio, cover, metadata }) => [audio.root, cover?.root, metadata.root]);
  assert.deepEqual(roots(await replacement), roots(scenarios));
});

test('rejects a different release, missing audio and interrupted comparisons before returning any graph', async () => {
  const { scope, files } = fixture();
  const input = encoded(files);
  for (const changes of [
    { chainId: 2 },
    { runtimeAddress: '0x' + '55'.repeat(20) },
    { contentHash: '0x' + '33'.repeat(32) },
    { keyVersion: 'dotify-content-key-v2' }
  ])
    await assert.rejects(studioComparison({ ...scope, ...changes }, input, signal), /identity mismatch/);
  await assert.rejects(studioComparison(scope, input.slice(1), signal), /Unexpected streaming files/);
  await assert.rejects(studioComparison(scope, input, AbortSignal.abort()), { name: 'AbortError' });
});
