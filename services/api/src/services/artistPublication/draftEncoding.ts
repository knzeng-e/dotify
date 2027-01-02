// Private custody. Only the authenticated, encrypted recording and its
// public release files may cross the preparation checkpoint.
import assert from 'node:assert/strict';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { canonicalCheckpointDirectory, checkpointMetadata } from '../bulletinCheckpointFiles.js';
import { buildBulletinMediaGraph } from '../bulletinGraph.js';
import { measurePublicAssetGraph } from '../bulletinPublicAssets.js';
import { dotifyManifestSchema } from '../releaseManifest.js';
import { encodeStreamingRelease } from '../streamingEncoder.js';
import { parseStreamingManifest, validateStreamingScope, type StreamingScope } from '../streamingFormat.js';
import { streamingJobSchema } from '../streamingJobState.js';
import { StreamingNonceLedger, streamingKeyFingerprint } from '../streamingNonces.js';
import { formatStreamingReference } from '../streamingReference.js';
import type { PinataFile } from '../pinata.js';
import type { DraftFiles } from './draftFiles.js';
import { interruptible } from './interruptible.js';
import { prepareRecording } from './recording.js';

export type Custody = {
  nonceDirectory: string;
  // Must return a disposable copy for this exact release.
  deriveKey(scope: StreamingScope): Buffer | null;
  transcode: NonNullable<Parameters<typeof encodeStreamingRelease>[0]['transcode']>;
};
export type Recovery = Pick<Custody, 'nonceDirectory' | 'deriveKey'>;
const details = dotifyManifestSchema.omit({ assets: true, evm: true }).strict();
export type DraftInput = { master: Buffer; scope: StreamingScope; cover: PinataFile[]; details: z.infer<typeof details> };

// Take ownership before the first await. Reject caller-supplied assets or
// deployment claims. Only the graph actually produced here defines those URLs.
export function snapshot(input: DraftInput) {
  const scope = Object.freeze(streamingJobSchema.shape.scope.parse(input.scope));
  validateStreamingScope(scope);
  assert.ok(scope.keyVersion.length <= 80);
  const release = details.parse(input.details);
  assert.ok(Buffer.byteLength(JSON.stringify(release)) <= 49 * 1024);
  // An explicit empty list chooses the Studio thumbnail. A missing or
  // incomplete upload cannot silently change the approved artwork.
  assert.ok(Array.isArray(input.cover) && (input.cover.length === 0 || input.cover.length === 6));
  // Only legacy full references permit case-insensitive hexadecimal.
  const hash = release.track.contentHash;
  assert.equal(input.cover.length ? hash.toLowerCase() : hash, scope.contentHash);
  const cover = input.cover.map(({ path, bytes }) => {
    assert.ok(typeof path === 'string' && path.length <= 96 && bytes instanceof Uint8Array && bytes.byteLength <= 5 * 1024 * 1024);
    return { path, bytes: Buffer.from(bytes) };
  });
  assert.ok(Buffer.isBuffer(input.master) && input.master.length > 0 && input.master.length <= 50 * 1024 * 1024);
  return { scope, details: release, cover, master: Buffer.from(input.master) };
}

const schema = 'dotify.streaming.nonce-ledger.v1';
async function ledger(directory: string, key: Buffer, signal: AbortSignal, generation?: string) {
  await canonicalCheckpointDirectory(directory);
  const read = async (path: string) => JSON.parse((await checkpointMetadata(path, 1024, signal)).toString('utf8'));
  assert.deepEqual(await read(join(directory, 'ledger.json')), { schema });
  const fingerprint = streamingKeyFingerprint(key);
  const path = join(directory, fingerprint);
  // Only an initial reservation may create the per-key directory.
  if (
    !generation &&
    !(await lstat(path).catch(e => {
      if (e.code !== 'ENOENT') throw e;
      return null;
    }))
  )
    return;
  await canonicalCheckpointDirectory(path);
  if (generation) {
    assert.match(generation, /^[0-9a-f]{16}$/);
    assert.deepEqual(await read(join(path, generation + '.json')), { schema, fingerprint, generation });
  }
}

async function encode(input: DraftInput, custody: Custody, key: Buffer, signal: AbortSignal): Promise<DraftFiles> {
  const { scope, master, cover } = input;
  assert.equal(typeof custody.transcode, 'function');
  const artwork = cover.length ? await measurePublicAssetGraph(cover, 'cover', scope, signal) : null;
  await ledger(custody.nonceDirectory, key, signal);
  signal.throwIfAborted();
  // A disconnected session must release the ledger lock even when a
  // codec worker ignores its signal. Its generation stays spent.
  const encoded = await encodeStreamingRelease({
    master,
    scope,
    key,
    ledger: new StreamingNonceLedger(custody.nonceDirectory),
    transcode: bytes => interruptible(signal, 20 * 60_000, owner => custody.transcode(bytes, owner)),
    signal
  });
  const audio = encoded.files.map(({ name, bytes }) => ({ path: name, bytes }));
  const graph = await buildBulletinMediaGraph(audio, signal);
  // Preserve the full references in existing uploaded-cover drafts. With
  // no artwork, Studio stores the bare audio root and binds the generated
  // thumbnail to the recording hash only at registration.
  const assets = {
    audioCID: artwork ? formatStreamingReference(graph.root, scope.keyVersion, 'unixfs-files-v1', value => CID.parse(value)) : graph.root,
    coverCID: artwork ? 'ipfs://' + artwork.root + '/cover/640.webp' : '',
    encrypted: true,
    keyVersion: scope.keyVersion
  };
  const manifest = dotifyManifestSchema.parse({ ...input.details, assets });
  const metadata = [{ path: 'release.json', bytes: Buffer.from(JSON.stringify(manifest)) }];
  return { audio, cover, metadata };
}

// New and resumed preparations go through the same full verification,
// including every rendition, the master hash and both asset references.
export async function authenticate(custody: Custody | Recovery, scope: StreamingScope, source: DraftInput | DraftFiles, signal: AbortSignal) {
  signal.throwIfAborted();
  const key = custody.deriveKey({ ...scope });
  try {
    assert.ok(Buffer.isBuffer(key) && key.length === 32);
    let files: DraftFiles;
    if ('master' in source) {
      assert.ok('transcode' in custody);
      files = await encode(source, custody, key, signal);
    } else files = source;
    const audio = files.audio.find(f => f.path === 'manifest.json');
    assert.ok(audio);
    const manifest = parseStreamingManifest(audio.bytes);
    await ledger(custody.nonceDirectory, key, signal, manifest.generation);
    const draft = await prepareRecording(scope, files, key, signal);
    signal.throwIfAborted();
    return { draft, files };
  } finally {
    if (Buffer.isBuffer(key)) key.fill(0);
  }
}
