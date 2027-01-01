// Offline custody only. Use the independent artist approval and a single
// recording key. No current draft, writer, signer or network client required.
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { readArchivedBulletinMaster } from '../bulletinArchivedMaster.js';
import { readBulletinMediaPath } from '../bulletinGraph.js';
import { publicAssetPath, readPublicAsset } from '../bulletinPublicAssets.js';
import { withVerifiedBulletinTrackBackup, type VerifiedTrackGraph } from '../bulletinTrackBackup.js';
import type { PinataFile } from '../pinata.js';
import { parseStreamingManifest, validateStreamingScope, verifyStreamingManifest, type StreamingScope } from '../streamingFormat.js';
import { recordingBinding, type Identity, type Limits, type Track } from './ledger.js';
import { prepareRecording, type Prepared } from './recording.js';

type Recovery = {
  descriptorFile: string;
  artist: Identity;
  bounds: Limits;
  approved: Pick<Track, 'id' | 'content' | 'sources'> & { binding: string };
  keyVersion: string;
  releaseKey: Buffer;
  signal: AbortSignal;
};

async function audioFiles(graph: VerifiedTrackGraph, scope: StreamingScope, key: Buffer, signal: AbortSignal) {
  const { root, files, readBlock } = graph;
  const bytes = await readBulletinMediaPath(readBlock, root, 'manifest.json', 256 * 1024, signal);
  const manifest = parseStreamingManifest(bytes);
  verifyStreamingManifest(manifest, key, scope);
  const parts = manifest.renditions.flatMap(r => [r.init, ...r.segments]);
  assert.equal(files.size, parts.length + 2);
  assert.equal(files.get(manifest.master.path), manifest.master.encryptedLength);
  const audio: PinataFile[] = [
    { path: 'manifest.json', bytes },
    { path: manifest.master.path, bytes: await readArchivedBulletinMaster({ root, readBlock, encryptedLength: manifest.master.encryptedLength, signal }) }
  ];
  for (const { path, encryptedLength } of parts) {
    assert.equal(files.get(path), encryptedLength);
    audio.push({ path, bytes: await readBulletinMediaPath(readBlock, root, path, encryptedLength, signal) });
  }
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
      const audio = backup.graphs.get('audio'),
        cover = backup.graphs.get('cover'),
        metadata = backup.graphs.get('metadata');
      assert.ok(audio && cover && metadata);
      const sizes = Array.from(backup.graphs.values()).flatMap(graph => [...graph.files.values()]);
      assert.ok(sizes.reduce((n, bytes) => n + bytes, 0) <= 142 * 1024 * 1024);
      // Preserve the exact bytes, including dates, formatting and ordering.
      // Rebuilding through custody authenticates every object and the original.
      const files = {
        metadata: await publicFiles(metadata, 'metadata', backup.signal),
        cover: await publicFiles(cover, 'cover', backup.signal),
        audio: await audioFiles(audio, scope, key, backup.signal)
      };
      const restored = await prepareRecording(scope, files, key, backup.signal);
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
