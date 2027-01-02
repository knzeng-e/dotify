// Offline inventory only. The operator pins the plan and each required manifest
// independently of the archives. No key, writer, or network fallback.
import assert from 'node:assert/strict';
import { lstat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { canonicalCheckpointDirectory, checkpointHash, checkpointMetadata } from './bulletinCheckpointFiles.js';
import { conservationPlanSchema, type ConservationPlan } from './bulletinConservation.js';
import { inventoryBulletinDirectory } from './bulletinDirectoryInventory.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';
import { withVerifiedPublishedBulletinArchive } from './bulletinPublishedArchive.js';
import { recordingInventory } from './recordingSourceId.js';

const kinds = ['audio', 'cover', 'metadata'] as const;
const requiredPath = { audio: 'archive/master.bin', cover: 'cover/640.webp', metadata: 'release.json' };
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const archive = z.object({ kind: z.enum(kinds), directory: z.string().min(1), manifestSha256: digest }).strict();
const uploadedCoverSchema = 'dotify.bulletin.track-backup.v1';
const descriptorFields = z
  .object({
    planFile: z.string().min(1),
    expectedPlanSha256: digest,
    runtimeAddress: z.string().regex(/^0x[0-9a-f]{40}$/i),
    hash: z.string().regex(/^0x[0-9a-f]{64}$/i)
  })
  .strict();
const descriptorSchema = z
  .discriminatedUnion('schema', [
    descriptorFields.extend({ schema: z.literal(uploadedCoverSchema), archives: z.array(archive).length(kinds.length) }),
    descriptorFields.extend({
      schema: z.literal('dotify.bulletin.track-backup.v2'),
      cover: z.literal('generated'),
      archives: z.array(archive.extend({ kind: z.enum(['audio', 'metadata']) })).length(2)
    })
  ])
  .refine(d => new Set(d.archives.map(a => a.kind)).size === d.archives.length, 'Duplicate archive role');

async function privateInput(path: string, maximum: number, signal: AbortSignal) {
  signal.throwIfAborted();
  assert.ok(isAbsolute(path) && resolve(path) === path, 'Canonical private input required');
  await canonicalCheckpointDirectory(dirname(path));
  return checkpointMetadata(path, maximum, signal);
}

// Inspection and recovery may use a relocated descriptor. Retiring the
// working copy requires the completed layout and a separate, trusted pin.
async function assertCommitted(descriptorFile: string) {
  const directory = dirname(descriptorFile);
  assert.equal(descriptorFile, join(directory, 'recovery.json'), 'Expected the committed recovery descriptor');
  try {
    await lstat(join(directory, 'recovery.pending'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Uncommitted backup');
}

// JSON.parse keeps the last value for duplicate keys. Accept the serializer
// used by the plan and archive writers, plus a two-space operator copy. A
// replacement character in a filename must never mask invalid source bytes.
function checkedJson(bytes: Uint8Array): unknown {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  const parsed: unknown = JSON.parse(text);
  assert.ok(text === JSON.stringify(parsed) || text === JSON.stringify(parsed, null, 2), 'Ambiguous or unsupported JSON representation');
  return parsed;
}

type Role = (typeof kinds)[number];
export type VerifiedTrackGraph = {
  root: string;
  files: ReadonlyMap<string, number>;
  readBlock: (cid: string, signal: AbortSignal) => Promise<Uint8Array>;
};
type VerifiedTrack = {
  account: string;
  runtimeAddress: string;
  hash: string;
  sources: ConservationPlan['sources'];
  graphs: ReadonlyMap<Role, VerifiedTrackGraph>;
  signal: AbortSignal;
};

export async function checkBulletinTrackBackup(descriptorFile: string, owner: AbortSignal) {
  const { summary } = await withVerifiedBulletinTrackBackup(descriptorFile, owner, async () => undefined);
  return summary;
}

// Private offline consumers must finish inside all archive guards. Keep
// readers scoped to this call. No result leaves until the final file checks.
export async function withVerifiedBulletinTrackBackup<T>(
  descriptorFile: string,
  owner: AbortSignal,
  consume: (track: VerifiedTrack) => Promise<T>,
  { outside = [], descriptorSha256 }: { outside?: readonly string[]; descriptorSha256?: string } = {}
) {
  const signal = AbortSignal.any([owner, AbortSignal.timeout(360_000)]);
  const descriptor = await privateInput(descriptorFile, 64 * 1024, signal);
  if (descriptorSha256 !== undefined) assert.equal(checkpointHash(descriptor), descriptorSha256, 'Backup descriptor differs from the independent pin');
  const { schema, planFile, expectedPlanSha256, runtimeAddress, hash, archives } = descriptorSchema.parse(checkedJson(descriptor));
  if (outside.length) {
    // Apply placement checks to all referenced inputs, even when the
    // descriptor itself has been safely moved out of working storage.
    const inputs = [descriptorFile, planFile, ...archives.map(a => resolve(a.directory))];
    for (const root of outside) {
      await canonicalCheckpointDirectory(root);
      assert.ok(
        inputs.every(path => path !== root && !path.startsWith(root + sep)),
        'Expected independent backup storage'
      );
    }
    assert.ok(descriptorSha256, 'An independent backup pin is required');
    const directory = dirname(descriptorFile);
    assert.equal(planFile, join(directory, 'plan.json'), 'Expected the committed plan');
    assert.ok(
      archives.every(a => a.directory === join(directory, a.kind)),
      'Expected committed archives'
    );
    await assertCommitted(descriptorFile);
  }
  const rawPlan = await privateInput(planFile, 2 * 1024 * 1024, signal);
  assert.ok(checkpointHash(rawPlan) === expectedPlanSha256, 'Conservation plan changed');
  const plan = conservationPlanSchema.parse(checkedJson(rawPlan));
  assert.ok(plan.identity.genesis === BULLETIN_MEDIA_GENESIS, 'Expected Bulletin media network');

  // Select before checking the music ID grammar so unrelated historical or
  // diagnostic sources can coexist. Include case aliases to reject ambiguity.
  const key = runtimeAddress.toLowerCase() + ':' + hash.toLowerCase();
  const sources = plan.sources.filter(s => s.id.toLowerCase().endsWith(':' + key));
  const recording = recordingInventory({ ...plan, sources }).get(key);
  assert.ok(recording, 'Missing recording');
  // Only an explicit marker in the pinned recording permits a generated cover.
  assert.equal(recording.hasCover, schema === uploadedCoverSchema, 'Cover differs from recording');
  assert.equal(new Set(sources.map(s => s.root)).size, archives.length, 'Expected distinct role roots');

  const counts = { audio: 0, cover: 0, metadata: 0 };
  const unique = new Map<string, number>();
  // Nest the archive guards. Every role is verified on entry and again
  // after reading the others. This still needs immutable snapshots.
  const graphs = new Map<Role, VerifiedTrackGraph>();
  const lifetime = new AbortController();
  async function visit(index: number): Promise<T> {
    signal.throwIfAborted();
    if (index === archives.length) {
      try {
        return await consume({
          account: plan.identity.account,
          runtimeAddress: runtimeAddress.toLowerCase(),
          hash: hash.toLowerCase(),
          sources,
          graphs,
          signal
        });
      } finally {
        lifetime.abort();
      }
    }
    const { kind, directory, manifestSha256 } = archives[index];
    const raw = await privateInput(join(directory, 'archive.json'), 1024 * 1024, signal);
    assert.equal(checkpointHash(raw), manifestSha256, 'Archive manifest changed');
    checkedJson(raw);
    const source = sources.find(s => s.kind === kind);
    assert.ok(source, 'Missing role');
    const expected = new Map(source.blocks.map(b => [b.cid, b.bytes]));
    return withVerifiedPublishedBulletinArchive(directory, manifestSha256, signal, async ({ root, readBlock }) => {
      assert.ok(root === source.root, 'Archive root differs from recording');
      const { blocks, files } = await inventoryBulletinDirectory(root, readBlock, signal);
      assert.ok(files.has(requiredPath[kind]), 'Archive directory differs from role');
      assert.ok(blocks.length === expected.size && blocks.every(b => expected.get(b.cid) === b.bytes), 'Archive inventory differs from plan');
      for (const { cid, bytes } of blocks) {
        // The catalog traversal measures indexes directly, but for raw leaves
        // only knows the parent's Tsize. Confirm each actual archived length.
        if (CID.parse(cid).code === 0x55) assert.equal((await readBlock(cid, signal)).length, bytes, 'Archived leaf length differs from index');
        unique.set(cid, bytes);
      }
      counts[kind] = blocks.length;
      graphs.set(kind, {
        root,
        files,
        async readBlock(cid, owner) {
          const active = AbortSignal.any([owner, lifetime.signal]);
          const bytes = await readBlock(cid, active);
          active.throwIfAborted();
          return bytes;
        }
      });
      return visit(index + 1);
    });
  }
  const value = await visit(0);
  assert.ok(rawPlan.equals(await privateInput(planFile, 2 * 1024 * 1024, signal)), 'Plan changed during verification');
  assert.ok(descriptor.equals(await privateInput(descriptorFile, 64 * 1024, signal)), 'Descriptor changed during verification');
  if (outside.length) await assertCommitted(descriptorFile);
  signal.throwIfAborted();
  const summary = {
    audioBlocks: counts.audio,
    coverBlocks: counts.cover,
    metadataBlocks: counts.metadata,
    uniqueBlocks: unique.size,
    uniqueBytes: [...unique.values()].reduce((sum, bytes) => sum + bytes, 0)
  };
  return { summary, value };
}
