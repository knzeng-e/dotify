// The custody worker prepares ciphertext and authenticates it before any
// artist signature. Its key and plaintext never enter the writer's journal.
import assert from 'node:assert/strict';
import { canRegister } from './registrationTerms.js';
import { createHash } from 'node:crypto';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { buildBulletinMediaGraph, validateBulletinMediaFiles, verifyBulletinBlock, type BulletinBlock } from '../bulletinGraph.js';
import { buildBulletinCompactMediaGraph } from '../bulletinCompactGraph.js';
import { bulletinStorageLayoutSchema, COMPACT_BULLETIN_LAYOUT, STANDARD_BULLETIN_LAYOUT, type BulletinStorageLayout } from '../bulletinStorageLayout.js';
import { measurePublicAssetGraph, publicAssetPolicySchema } from '../bulletinPublicAssets.js';
import type { ConservationPlan } from '../bulletinConservation.js';
import { bulletinHex } from '../bulletinReceipt.js';
import { decryptStreamingObject, verifyStreamingManifest, type StreamingScope } from '../streamingFormat.js';
import { formatStreamingReference } from '../streamingReference.js';
import type { PinataFile } from '../pinata.js';
import { dotifyManifestSchema } from '../releaseManifest.js';
import { recordingSourceId } from '../recordingSourceId.js';

export const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const digestOf = (cid: string) => bulletinHex(CID.parse(cid).multihash.digest);
export const kinds = Object.freeze(['audio', 'cover', 'metadata'] as const);
type Sources = Array<ConservationPlan['sources'][number] & { kind: (typeof kinds)[number] }>;
type Media = { audio: PinataFile[]; cover: PinataFile[] };
type StudioAssets = Readonly<{ audioCID: string; coverCID: string; encrypted: true; keyVersion: string }>;
type BuildManifest = (assets: StudioAssets) => ReturnType<typeof dotifyManifestSchema.parse>;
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
  files: Media & { metadata: PinataFile[] },
  key: Buffer,
  signal: AbortSignal,
  layout: BulletinStorageLayout = STANDARD_BULLETIN_LAYOUT
) {
  assert.deepEqual(Object.keys(files).sort(), kinds, 'Unexpected recording files');
  assert.ok(Array.isArray(files.metadata) && files.metadata.length === 1, 'Expected one release manifest');
  return prepare(expected, files, key, signal, layout, files.metadata);
}

/** Build the unsigned Studio manifest once the authenticated roots are known.
 * The callback receives public asset references only. Keep its original
 * createdAt and final files for recovery of this exact recording. */
export async function prepareStudioRecording(
  expected: StreamingScope,
  files: Media,
  key: Buffer,
  signal: AbortSignal,
  buildManifest: BuildManifest,
  layout: BulletinStorageLayout = STANDARD_BULLETIN_LAYOUT
) {
  assert.deepEqual(Object.keys(files).sort(), ['audio', 'cover'], 'Unexpected Studio files');
  assert.equal(typeof buildManifest, 'function', 'Studio manifest builder required');
  return prepare(expected, files, key, signal, layout, buildManifest);
}

// JSON.parse keeps the last value of a repeated name. After strict schema
// validation, count member separators outside strings to catch a discarded
// identity without changing whitespace, key order or escapes on disk.
function checkManifestFields(json: string, parsed: unknown) {
  const members = (text: string) => text.replace(/"(?:[^"\\]|\\.)*"/g, '').split(':').length - 1;
  assert.equal(members(json), members(JSON.stringify(parsed)), 'Duplicate recording manifest fields');
}

export function readRecordingManifest(bytes: Uint8Array) {
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const details = dotifyManifestSchema.parse(JSON.parse(json));
  checkManifestFields(json, details);
  return details;
}

function authenticateAudio(audio: PinataFile[], scope: StreamingScope, key: Buffer, signal: AbortSignal) {
  const manifest = validateBulletinMediaFiles(audio);
  const objects = new Map(audio.map(f => [f.path, f.bytes]));
  checkManifestFields(new TextDecoder('utf-8', { fatal: true }).decode(objects.get('manifest.json')!), manifest);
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
}

async function prepare(
  expected: StreamingScope,
  files: Media,
  key: Buffer,
  signal: AbortSignal,
  layout: BulletinStorageLayout,
  details: PinataFile[] | BuildManifest
) {
  signal.throwIfAborted();
  const scope = Object.freeze(publicAssetPolicySchema.shape.scope.parse(expected));
  const compact = bulletinStorageLayoutSchema.parse(layout) === COMPACT_BULLETIN_LAYOUT;
  assert.ok(Array.isArray(files.audio) && files.audio.length <= 773, 'Invalid recording files');
  assert.ok(Array.isArray(files.cover) && [0, 6].includes(files.cover.length), 'Expected a complete cover or no cover');
  // Own the material across asynchronous encoders. A mutable upload buffer
  // cannot substitute a different object after successful authentication.
  let total = 0;
  const snapshot = (group: PinataFile[]) =>
    group.map(({ path, bytes }) => {
      assert.ok(bytes instanceof Uint8Array, 'Invalid recording bytes');
      total += bytes.byteLength;
      assert.ok(total <= 142 * 1024 * 1024, 'Recording exceeds byte bound');
      return { path, bytes: Buffer.from(bytes) };
    });
  const audio = snapshot(files.audio),
    cover = snapshot(files.cover),
    submitted = typeof details === 'function' ? details : snapshot(details);
  authenticateAudio(audio, scope, key, signal);
  const recording = await (compact ? buildBulletinCompactMediaGraph : buildBulletinMediaGraph)(audio, signal);
  const artwork = cover.length ? await measurePublicAssetGraph(cover, 'cover', scope, signal) : null;
  signal.throwIfAborted();
  const audioRef = formatStreamingReference(recording.root, scope.keyVersion, layout, value => CID.parse(value));
  const coverCID = artwork ? artwork.root + '/cover/640.webp' : '';
  const coverRef = artwork ? 'ipfs://' + coverCID : 'dotify:cover:' + scope.contentHash;
  const studio = Object.freeze({ audioCID: compact ? audioRef : recording.root, coverCID, encrypted: true, keyVersion: scope.keyVersion });
  // Match the upload route's schema-driven serialization for new details.
  // Saved metadata is already addressed by its original bytes.
  const metadata =
    typeof submitted === 'function'
      ? snapshot([{ path: 'release.json', bytes: Buffer.from(JSON.stringify(dotifyManifestSchema.parse(submitted(studio)))) }])
      : submitted;
  const release = await measurePublicAssetGraph(metadata, 'metadata', scope, signal);
  signal.throwIfAborted();
  const { assets, track, evm } = readRecordingManifest(metadata[0].bytes);
  // The earlier rehearsal saved full registration references with artwork.
  // A generated cover has no uploaded directory and is never a metadata CID.
  const legacy = typeof submitted !== 'function' && !compact && artwork !== null && assets.audioCID === audioRef && assets.coverCID === coverRef;
  const standardStudio = assets.audioCID === studio.audioCID && assets.coverCID === studio.coverCID;
  assert.ok(
    (legacy ? track.contentHash.toLowerCase() : track.contentHash) === scope.contentHash &&
      (!evm || (legacy && evm.contractAddress.toLowerCase() === scope.runtimeAddress)) &&
      assets.encrypted === true &&
      assets.keyVersion === scope.keyVersion &&
      (standardStudio || legacy) &&
      (assets.previewCID === undefined || (legacy && assets.previewCID === '')),
    'Release references do not match the prepared objects'
  );
  const refs = { audio: audioRef, cover: coverRef, metadata: 'ipfs://' + release.root + '/release.json' };
  const graphs = { audio: recording, cover: artwork, metadata: release };
  const blocks = new Map<string, BulletinBlock>();
  const sources: Sources = [];
  for (const kind of kinds) {
    const graph = graphs[kind];
    if (!graph) continue;
    const parts = graph.blocks.map(b => {
      const cid = verifyBulletinBlock(b.cid, b.bytes);
      assert.equal(cid.code, b.codec);
      blocks.set(b.cid, b);
      return { cid: b.cid, bytes: b.bytes.byteLength };
    });
    const id = recordingSourceId(kind, scope.runtimeAddress, scope.contentHash, artwork !== null);
    sources.push({ kind, id, root: graph.root, blocks: parts });
  }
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
