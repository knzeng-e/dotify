import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { makeDraft } from './recordingFixture.mjs';
import { prepareRecording, prepareStudioRecording } from '../../src/services/artistPublication/recording.ts';
import { readAuthenticatedCompactObject } from '../../src/services/bulletinCompactReader.ts';
import { readBulletinDirectoryPath, readBulletinMediaPath } from '../../src/services/bulletinGraph.ts';
import { readPublicAsset } from '../../src/services/bulletinPublicAssets.ts';
import { COMPACT_BULLETIN_LAYOUT as compact, STANDARD_BULLETIN_LAYOUT as standard } from '../../src/services/bulletinStorageLayout.ts';
import { dotifyManifestSchema } from '../../src/services/releaseManifest.ts';

const signal = new AbortController().signal;
const metadata = input => [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(input)) }];

// One generated noise sample, encrypted once. Both layouts must retain every
// logical object without allocating another generation or contacting a wallet.
test('Studio preparation before the first storage decision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dotify-recording-studio-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { files, scope, key, master, draft, release, root } = await makeDraft(dir, { chainId: 420420417, runtime: '0x' + '11'.repeat(20) });
  t.after(() => {
    key.fill(0);
    master.fill(0);
  });
  const { audio, cover } = files;
  const media = { audio, cover };
  const identity = scope.runtimeAddress + ':' + scope.contentHash;
  const build = assets => ({
    ...release,
    assets,
    track: { ...release.track, description: 'Generated "sound": noise', zone: 'Studio', requiredPersonhood: 'None' },
    royalties: [{ recipient: '0x' + '22'.repeat(20), bps: 10000 }],
    settlement: { target: 'evm', royaltyBps: 10000, pricePlanck: '1000000000000000000' }
  });
  const stored = (manifest, artwork = cover, layout = standard) =>
    prepareRecording(scope, { audio, cover: artwork, metadata: metadata(manifest) }, key, signal, layout);
  const bare = { ...release.assets, audioCID: root, coverCID: draft.refs.cover.slice('ipfs://'.length) };

  for (const layout of [standard, compact]) {
    for (const artwork of [cover, []]) {
      const covered = artwork.length > 0;
      await t.test(layout + (covered ? ' with responsive artwork' : ' with the generated cover'), async () => {
        let calls = 0;
        let manifest;
        const prepared = await prepareStudioRecording(
          scope,
          { audio, cover: artwork },
          key,
          signal,
          assets => {
            assert.ok(Object.isFrozen(assets));
            calls++;
            manifest = build(assets);
            return manifest;
          },
          layout
        );
        assert.equal(calls, 1);
        const sources = prepared.sources();
        const audioRoot = sources[0].root;
        const metadataRoot = sources.at(-1).root;
        const audioRef = layout === standard ? draft.refs.audio : 'dotify:enc:v3:key-v3:bulletin-pack-v1://' + audioRoot;
        assert.equal(audioRoot === root, layout === standard);
        assert.deepEqual(manifest.assets, {
          ...bare,
          audioCID: layout === standard ? root : audioRef,
          coverCID: covered ? bare.coverCID : ''
        });
        assert.deepEqual(prepared.refs, {
          audio: audioRef,
          cover: covered ? draft.refs.cover : 'dotify:cover:' + scope.contentHash,
          metadata: 'ipfs://' + metadataRoot + '/release.json'
        });
        assert.deepEqual(
          sources.map(s => s.kind),
          covered ? ['audio', 'cover', 'metadata'] : ['audio', 'metadata']
        );
        assert.deepEqual(
          sources.map(s => s.id),
          (covered ? ['audio', 'cover', 'metadata'] : ['audio', 'metadata-no-cover']).map(k => k + ':' + identity)
        );
        const readBlock = async cid => prepared.block(cid).bytes;
        const manifestBytes = await readBulletinMediaPath(readBlock, audioRoot, 'manifest.json', 256 * 1024, signal);
        for (const { path, bytes } of audio) {
          const actual =
            layout === compact && /^(96|160|320)\//.test(path)
              ? await readAuthenticatedCompactObject({
                  readBlock,
                  root: audioRoot,
                  manifestBytes,
                  scope,
                  key,
                  objectPath: path,
                  maxBytes: bytes.length,
                  signal
                })
              : await readBulletinDirectoryPath(readBlock, audioRoot, path, bytes.length, signal);
          assert.ok(Buffer.from(actual).equals(bytes), path);
        }
        for (const { path, bytes } of artwork) assert.ok((await readPublicAsset(readBlock, sources[1].root, path, signal)).bytes.equals(bytes), path);
        if (!covered) assert.throws(() => prepared.block(draft.sources()[1].root), /outside approved/);
        const saved = await readPublicAsset(readBlock, metadataRoot, 'release.json', signal);
        assert.deepEqual(saved.bytes, metadata(dotifyManifestSchema.parse(manifest))[0].bytes);
        const resumed = await stored(manifest, artwork, layout);
        assert.equal(resumed.id, prepared.id);
        assert.deepEqual(resumed.sources(), sources);
        assert.deepEqual(resumed.refs, prepared.refs);
        if (layout === compact) {
          await assert.rejects(stored(manifest, artwork), /references/);
          await assert.rejects(stored(build({ ...manifest.assets, audioCID: audioRoot }), artwork, layout), /references/);
        }
      });
    }
  }

  await t.test('preserves explicit references and the submitted bytes across later buffer changes', async () => {
    const snapshot = structuredClone(files);
    const pending = prepareRecording(scope, snapshot, key, signal);
    for (const group of Object.values(snapshot)) group[0].bytes.fill(0);
    assert.equal((await pending).id, draft.id);
    const original = Buffer.from(JSON.stringify(release, null, 2) + '\n');
    const prepared = await prepareRecording(scope, { ...media, metadata: [{ path: 'release.json', bytes: original }] }, key, signal);
    assert.notEqual(prepared.id, draft.id);
    const read = async cid => prepared.block(cid).bytes;
    assert.deepEqual((await readPublicAsset(read, prepared.sources().at(-1).root, 'release.json', signal)).bytes, original);
    assert.equal(prepared.refs.audio, draft.refs.audio);
    assert.equal(prepared.refs.cover, draft.refs.cover);
  });

  await t.test('rejects a mismatched release, a different key or mode and unbound cover or preview references', async () => {
    for (const changes of [
      { encrypted: false },
      { encrypted: undefined },
      { keyVersion: 'dotify-content-key-v2' },
      { audioCID: draft.refs.audio.replace('key-v3', 'key-v2') },
      { audioCID: draft.refs.audio.replace('ipfs', 'bulletin-pack-v1') },
      { audioCID: draft.sources()[1].root },
      { coverCID: root + '/cover/640.webp' },
      { coverCID: bare.coverCID.replace('640', '320') },
      { coverCID: '' },
      { previewCID: root },
      { previewCID: '' }
    ])
      await assert.rejects(stored(build({ ...bare, ...changes })), /references/);
    for (const assets of [bare, { ...bare, coverCID: 'dotify:cover:' + scope.contentHash }, { ...release.assets, coverCID: '' }])
      await assert.rejects(stored(build(assets), []), /references/);
    await assert.rejects(
      prepareStudioRecording(scope, media, key, signal, () => release),
      /references/
    );
    await assert.rejects(stored({ ...build(bare), track: { ...release.track, contentHash: '0x' + '00'.repeat(32) } }), /approved release/);
    await assert.rejects(stored({ ...build(bare), extra: 'unbound' }));
    await assert.rejects(prepareRecording(scope, files, key, signal, null));
    await assert.rejects(prepareStudioRecording(scope, media, key, signal, build, 'future-layout'));
  });

  await t.test('refuses ambiguous manifest identities and pre-filled Studio transactions', async () => {
    const evm = { txHash: '0x' + '66'.repeat(32), contractAddress: scope.runtimeAddress };
    await assert.rejects(stored({ ...build(bare), evm: { ...evm, contractAddress: '0x' + '55'.repeat(20) } }), /references/);
    await assert.rejects(
      prepareStudioRecording(scope, media, key, signal, assets => ({ ...build(assets), evm })),
      /references/
    );
    const ambiguous = JSON.stringify(build(bare)).replace('"coverCID":', '"coverCID":"","coverCID":');
    await assert.rejects(
      prepareRecording(scope, { ...media, metadata: [{ path: 'release.json', bytes: Buffer.from(ambiguous) }] }, key, signal),
      /Duplicate recording manifest/
    );
    const conflicting = audio.map(file => {
      if (file.path !== 'manifest.json') return file;
      return { path: file.path, bytes: Buffer.from(file.bytes.toString().replace('"chainId":', '"chainId":1,"chainId":')) };
    });
    await assert.rejects(prepareRecording(scope, { ...files, audio: conflicting }, key, signal), /Duplicate recording manifest/);
  });

  await t.test('rejects unbound files and checks every encrypted object before making the manifest', async () => {
    const extra = { path: 'extra', bytes: Buffer.from('unbound') };
    for (const changes of [{ audio: [...audio, extra] }, { cover: [...cover, extra] }, { metadata: [...files.metadata, extra] }, { other: [extra] }])
      await assert.rejects(prepareRecording(scope, { ...files, ...changes }, key, signal));
    let calls = 0;
    const checked = (expected, input = media, secret = key) =>
      prepareStudioRecording(expected, input, secret, signal, assets => {
        calls++;
        return build(assets);
      });
    for (const changes of [
      { chainId: 1 },
      { runtimeAddress: '0x' + '22'.repeat(20) },
      { contentHash: '0x' + '33'.repeat(32) },
      { keyVersion: 'dotify-content-key-v2' }
    ])
      await assert.rejects(checked({ ...scope, ...changes }), /identity/);
    await assert.rejects(checked(scope, files), /Unexpected Studio files/);
    await assert.rejects(checked(scope, media, Buffer.alloc(32)));
    await assert.rejects(checked(scope, { audio, cover: cover.slice(1) }));
    await assert.rejects(checked(scope, { audio, cover: [cover[1], ...cover.slice(1)] }));
    const corrupt = structuredClone(audio);
    corrupt.filter(f => f.path.startsWith('320/segment-')).at(-1).bytes[0] ^= 1;
    await assert.rejects(checked(scope, { audio: corrupt, cover }));
    assert.equal(calls, 0);
  });

  await t.test('an interrupted preparation cannot supply late references to a replacement session', async () => {
    const prior = new AbortController();
    const old = prepareStudioRecording(scope, media, key, prior.signal, () => assert.fail('Stale callback'));
    prior.abort();
    const current = prepareStudioRecording(scope, media, key, signal, build);
    await assert.rejects(old, { name: 'AbortError' });
    assert.equal((await current).id, (await stored(build(bare))).id);
    const interrupted = new AbortController();
    await assert.rejects(
      prepareStudioRecording(scope, media, key, interrupted.signal, assets => {
        interrupted.abort();
        return build(assets);
      }),
      { name: 'AbortError' }
    );
  });
});
