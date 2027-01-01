// The custody worker prepares ciphertext and authenticates it before any
// artist signature. Its key and plaintext never enter the writer's journal.
import assert from 'node:assert/strict';
import { canRegister } from './registrationTerms.js';
import { createHash } from 'node:crypto';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { buildBulletinMediaGraph, verifyBulletinBlock, type BulletinBlock } from '../bulletinGraph.js';
import { measurePublicAssetGraph } from '../bulletinPublicAssets.js';
import type { ConservationPlan } from '../bulletinConservation.js';
import { bulletinHex } from '../bulletinReceipt.js';
import { decryptStreamingObject, parseStreamingManifest, verifyStreamingManifest, type StreamingScope } from '../streamingFormat.js';
import { formatStreamingReference } from '../streamingReference.js';
import type { PinataFile } from '../pinata.js';
import { dotifyManifestSchema } from '../releaseManifest.js';

export const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const digestOf = (cid: string) => bulletinHex(CID.parse(cid).multihash.digest);
export const kinds = ['audio', 'cover', 'metadata'] as const;
type Sources = Array<ConservationPlan['sources'][number] & { kind: (typeof kinds)[number] }>;
export type Prepared = Awaited<ReturnType<typeof prepareRecording>>;

// Keep the custody boundary in process. Plain data, even an exact copy of a
// previous approval, must go through preparation again after a restart.
const authenticated = new WeakSet<object>();
export function assertPrepared(draft: Prepared) {
  assert.ok(authenticated.has(draft), 'Expected a prepared recording');
}

// The journal schema reorders source fields when it validates a file.
// Preserve the original approval's exact serialization across reopen.
export function recordingIdentity(scope: Pick<StreamingScope, 'chainId' | 'runtimeAddress' | 'contentHash' | 'keyVersion'>, sources: Sources) {
  const description = JSON.stringify(
    sources.map(({ kind, id, root, blocks }) => ({
      kind,
      id,
      root,
      blocks: blocks.map(({ cid, bytes }) => ({ cid, bytes }))
    }))
  );
  return fingerprint([scope.chainId, scope.runtimeAddress, scope.contentHash, scope.keyVersion, description]);
}

/** Reopen the exact final files, including the original release.json bytes. */
export async function prepareRecording(
  expected: StreamingScope,
  files: { audio: PinataFile[]; cover: PinataFile[]; metadata: PinataFile[] },
  key: Buffer,
  signal: AbortSignal
) {
  const scope = Object.freeze({ ...expected });
  // Own the material across asynchronous encoders. A mutable upload buffer
  // cannot substitute a different object after successful authentication.
  const snapshot = (group: PinataFile[]) => group.map(f => ({ ...f, bytes: Buffer.from(f.bytes) }));
  assert.ok(files.audio.length <= 773 && files.cover.length === 6 && files.metadata.length === 1);
  assert.ok([...files.audio, ...files.cover, ...files.metadata].reduce((n, f) => n + f.bytes.byteLength, 0) <= 142 * 1024 * 1024);
  const audio = snapshot(files.audio),
    cover = snapshot(files.cover),
    metadata = snapshot(files.metadata);
  const objects = new Map(audio.map(f => [f.path, f.bytes]));
  const manifest = parseStreamingManifest(objects.get('manifest.json')!);
  verifyStreamingManifest(manifest, key, scope);
  for (const item of [manifest.master, ...manifest.renditions.flatMap(r => [r.init, ...r.segments])]) {
    signal.throwIfAborted();
    const clear = decryptStreamingObject(objects.get(item.path)!, key, manifest, item);
    try {
      if (item.kind === 'master') assert.equal(bulletinHex(blake2b(clear, { dkLen: 32 })), scope.contentHash, 'Recording master differs from the draft');
    } finally {
      clear.fill(0);
    }
  }
  const graphs = {
    audio: await buildBulletinMediaGraph(audio, signal),
    cover: await measurePublicAssetGraph(cover, 'cover', scope, signal),
    metadata: await measurePublicAssetGraph(metadata, 'metadata', scope, signal)
  };
  const assets = dotifyManifestSchema.parse(JSON.parse(metadata[0].bytes.toString('utf8'))).assets;
  const refs = {
    audio: formatStreamingReference(graphs.audio.root, scope.keyVersion, 'unixfs-files-v1', value => CID.parse(value)),
    cover: 'ipfs://' + graphs.cover.root + '/cover/640.webp',
    metadata: 'ipfs://' + graphs.metadata.root + '/release.json'
  };
  assert.ok(
    assets.encrypted === true &&
      assets.keyVersion === scope.keyVersion &&
      assets.audioCID === refs.audio &&
      assets.coverCID === refs.cover &&
      !assets.previewCID,
    'Release references do not match the prepared objects'
  );
  const blocks = new Map<string, BulletinBlock>();
  const sources: Sources = kinds.map(kind => {
    const graph = graphs[kind];
    const parts = graph.blocks.map(b => {
      const cid = verifyBulletinBlock(b.cid, b.bytes);
      assert.equal(cid.code, b.codec);
      blocks.set(b.cid, b);
      return { cid: b.cid, bytes: b.bytes.byteLength };
    });
    return { kind, id: kind + ':' + scope.runtimeAddress + ':' + scope.contentHash, root: graph.root, blocks: parts };
  });
  const description = JSON.stringify(sources);
  const draft = Object.freeze({
    scope,
    refs: Object.freeze(refs),
    id: recordingIdentity(scope, sources),
    sources: (): Sources => JSON.parse(description),
    canRegister: canRegister(metadata[0].bytes, scope),
    block(cid: string): BulletinBlock {
      const block = blocks.get(cid);
      assert.ok(block, 'Block outside approved recording');
      return { ...block, bytes: Uint8Array.from(block.bytes) };
    }
  });
  authenticated.add(draft);
  return draft;
}
