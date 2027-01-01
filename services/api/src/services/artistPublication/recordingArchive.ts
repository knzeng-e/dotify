// Offline custody only. Use the independent artist approval and a single
// recording key. No current draft, writer, signer or network client required.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { CID } from 'multiformats/cid';
import { openArchivedAudio } from '../bulletinArchivedAudio.js';
import { compactObjectRanges } from '../bulletinCompactRange.js';
import { COMPACT_BULLETIN_LAYOUT, STANDARD_BULLETIN_LAYOUT, compactLayoutMarker, type BulletinStorageLayout } from '../bulletinStorageLayout.js';
import { parseStreamingReference } from '../streamingReference.js';
import { publicAssetPath, readPublicAsset } from '../bulletinPublicAssets.js';
import { withVerifiedBulletinTrackBackup, type VerifiedTrackGraph } from '../bulletinTrackBackup.js';
import type { PinataFile } from '../pinata.js';
import { validateStreamingScope, type StreamingScope } from '../streamingFormat.js';
import { recordingBinding, type Identity, type Limits, type Track } from './ledger.js';
import { prepareRecording, readRecordingManifest, recordingIdentity, type Prepared } from './recording.js';

type Recovery = {
  descriptorFile: string;
  artist: Identity;
  bounds: Limits;
  approved: Pick<Track, 'id' | 'content' | 'sources'> & { binding: string };
  keyVersion: string;
  releaseKey: Buffer;
  signal: AbortSignal;
};

function audioLayout(metadata: PinataFile, root: string, scope: StreamingScope) {
  const { assets, track } = readRecordingManifest(metadata.bytes);
  assert.ok(assets.encrypted && assets.keyVersion === scope.keyVersion && track.contentHash.toLowerCase() === scope.contentHash);
  if (assets.audioCID === root) return STANDARD_BULLETIN_LAYOUT;
  const reference = parseStreamingReference(assets.audioCID, value => CID.parse(value));
  assert.ok(reference && reference.root === root && reference.keyVersion === scope.keyVersion);
  return reference.layout;
}

async function audioFiles(graph: VerifiedTrackGraph, scope: StreamingScope, key: Buffer, signal: AbortSignal, layout: BulletinStorageLayout) {
  const { manifest, manifestBytes, master, renditions } = await openArchivedAudio(graph, layout, scope, key, signal);
  // Calculate the complete physical set before materializing any pack.
  // Later segments of one quality share the same file. Each contributes
  // its length once, including the final (possibly shorter) segment.
  const expected = new Map([
    ['manifest.json', manifestBytes.length],
    [manifest.master.path, manifest.master.encryptedLength]
  ]);
  if (layout === COMPACT_BULLETIN_LAYOUT) {
    expected.set('layout.json', Buffer.byteLength(JSON.stringify(compactLayoutMarker())));
    for (const range of compactObjectRanges(manifest).values()) expected.set(range.path, range.total);
  } else {
    for (const rendition of manifest.renditions)
      for (const object of [rendition.init, ...rendition.segments]) expected.set(object.path, object.encryptedLength);
  }
  assert.equal(graph.files.size, expected.size);
  for (const [path, size] of expected) assert.equal(graph.files.get(path), size);
  const audio: PinataFile[] = [
    { path: 'manifest.json', bytes: manifestBytes },
    { path: manifest.master.path, bytes: await master() }
  ];
  for await (const { object, encrypted } of renditions()) audio.push({ path: object.path, bytes: encrypted });
  return audio;
}

async function publicFiles(graph: VerifiedTrackGraph, kind: 'cover' | 'metadata', signal: AbortSignal) {
  const { files, root, readBlock } = graph;
  assert.equal(files.size, kind === 'cover' ? 6 : 1);
  const items: PinataFile[] = [];
  for (const path of files.keys()) {
    assert.equal(publicAssetPath(path)?.kind, kind);
    const { bytes } = await readPublicAsset(readBlock, root, path, signal);
    items.push({ path, bytes });
  }
  return items;
}

/** Rebuild the private recording object from immutable archives. The caller
 * pins the committed record independently and retains ownership of its key.
 * Success says nothing about current registration, retention or permission. */
export async function recoverArchivedRecording(input: Recovery): Promise<Prepared> {
  const { descriptorFile, signal } = input;
  let privateKey: Buffer | undefined;
  try {
    signal.throwIfAborted();
    const { who: artist, binding } = recordingBinding(input.artist, input.bounds);
    assert.ok(input.approved.binding === binding);
    const { id, content, sources } = structuredClone(input.approved);
    const scope = { chainId: artist.chainId, runtimeAddress: artist.runtime, contentHash: content, keyVersion: input.keyVersion };
    validateStreamingScope(scope);
    assert.match(id, /^[a-f0-9]{64}$/);
    assert.ok(Buffer.isBuffer(input.releaseKey) && input.releaseKey.length === 32);
    privateKey = Buffer.from(input.releaseKey);
    const key = privateKey;
    const { value } = await withVerifiedBulletinTrackBackup(descriptorFile, signal, async backup => {
      assert.ok(backup.account === artist.account && backup.runtimeAddress === artist.runtime && backup.hash === content);
      assert.ok(isDeepStrictEqual(backup.sources, sources));
      assert.equal(recordingIdentity(scope, sources), id);
      const audio = backup.graphs.get('audio'),
        cover = backup.graphs.get('cover'),
        metadata = backup.graphs.get('metadata');
      assert.ok(audio && metadata);
      const sizes = Array.from(backup.graphs.values()).flatMap(graph => [...graph.files.values()]);
      assert.ok(sizes.reduce((n, bytes) => n + bytes, 0) <= 142 * 1024 * 1024);
      // Preserve the exact bytes, including dates, formatting and ordering.
      // Rebuilding through custody authenticates every object and the original.
      const details = await publicFiles(metadata, 'metadata', backup.signal);
      const layout = audioLayout(details[0], audio.root, scope);
      const files = {
        metadata: details,
        // The v2 descriptor and the independent metadata-no-cover pin
        // have already agreed. Missing v1 artwork fails before this point.
        cover: cover ? await publicFiles(cover, 'cover', backup.signal) : [],
        audio: await audioFiles(audio, scope, key, backup.signal, layout)
      };
      const restored = await prepareRecording(scope, files, key, backup.signal, layout);
      assert.ok(restored.id === id && isDeepStrictEqual(restored.sources(), sources));
      return restored;
    });
    signal.throwIfAborted();
    return value;
  } catch {
    if (signal.aborted) throw new DOMException('Recording recovery cancelled', 'AbortError');
    // Filesystem, assertion and parse errors can contain private paths or data.
    throw new Error('Could not verify the archived recording');
  } finally {
    privateKey?.fill(0);
  }
}
