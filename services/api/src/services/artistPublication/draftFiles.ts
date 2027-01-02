// One private, pre-store recording under the artist ledger's exclusive lock.
// The caller authenticates the material and checks the account, recording
// and clock on resume. A ticket only identifies the exact saved bytes.
import assert from 'node:assert/strict';
import type { Stats } from 'node:fs';
import { lstat, mkdir, open, opendir, rename, rmdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { canonicalCheckpointDirectory, checkpointCiphertext, checkpointFile, checkpointHash, checkpointMetadata } from '../bulletinCheckpointFiles.js';
import { integer, sync } from '../bulletinMediaState.js';
import { bulletinStorageLayoutSchema } from '../bulletinStorageLayout.js';
import type { PinataFile } from '../pinata.js';
import { streamingJobSchema } from '../streamingJobState.js';

const kinds = ['audio', 'cover', 'metadata'] as const;
export type DraftFiles = Record<(typeof kinds)[number], PinataFile[]>;
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const headerSchema = z
  .strictObject({
    binding: digest,
    recording: digest,
    scope: streamingJobSchema.shape.scope,
    layout: bulletinStorageLayoutSchema,
    startedAt: integer.min(1),
    expiresAt: integer.min(1)
  })
  .refine(h => h.startedAt < h.expiresAt && h.scope.keyVersion.length <= 80);
export type DraftHeader = z.infer<typeof headerSchema>;

const version = 'dotify.recording-draft.v1';
const indexLimit = 512 * 1024;
const fileSize = integer.min(1).max(50 * 1024 * 1024 + 16);
const entry = z.strictObject({
  path: z
    .string()
    .max(96)
    .regex(/^[a-zA-Z0-9_-]+(?:[./][a-zA-Z0-9_-]+)*$/),
  mime: z
    .string()
    .min(1)
    .max(96)
    .regex(/^[ -~]+$/)
    .optional()
});
function groups<T extends z.ZodType>(item: T) {
  return z.strictObject({
    audio: z.array(item).min(8).max(773),
    cover: z
      .array(item)
      .max(6)
      .refine(rows => rows.length === 0 || rows.length === 6),
    metadata: z.array(item).length(1)
  });
}
const input = groups(entry.extend({ bytes: z.instanceof(Uint8Array) }));
const indexSchema = z.strictObject({
  schema: z.literal(version),
  header: headerSchema,
  files: groups(entry.extend({ bytes: fileSize, sha256: digest }))
});
type Index = z.infer<typeof indexSchema>;
function checkBounds(files: DraftFiles | Index['files']) {
  const paths = new Set<string>();
  let total = 0;
  for (const kind of kinds)
    for (const { path, bytes } of files[kind]) {
      assert.ok(!paths.has(path), 'Duplicate draft path');
      paths.add(path);
      total += fileSize.parse(typeof bytes === 'number' ? bytes : bytes.byteLength);
    }
  assert.ok(total <= 160 * 1024 * 1024, 'Draft exceeds total byte bound');
}

const live = (directory: string) => join(directory, 'recording-draft');
const copying = (directory: string) => live(directory) + '.copying';
async function exists(path: string) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
export async function hasDraft(directory: string): Promise<boolean> {
  await canonicalCheckpointDirectory(directory);
  const path = live(directory);
  assert.ok(!(await exists(path + '.pending')) && !(await exists(path + '.retired')), 'Interrupted draft operation needs inspection');
  if (!(await exists(path))) return false;
  await canonicalCheckpointDirectory(path);
  return true;
}

// A lost receipt can be rediscovered only as an untrusted candidate.
// The caller must still readDraft, verify identity and authenticate the bytes.
export async function locateDraft(directory: string, signal: AbortSignal): Promise<string | null> {
  signal.throwIfAborted();
  const found = await hasDraft(directory);
  signal.throwIfAborted();
  if (!found) return null;
  const raw = await checkpointMetadata(join(live(directory), 'index.json'), indexLimit, signal);
  signal.throwIfAborted();
  return checkpointHash(raw);
}

async function writeNew(path: string, bytes: Buffer, signal: AbortSignal, created: Map<string, Stats>) {
  signal.throwIfAborted();
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes, { signal });
    await file.sync();
  } finally {
    try {
      // Include a partially written file if the write was interrupted.
      created.set(path, await file.stat());
    } finally {
      await file.close();
    }
  }
}

export async function saveDraft(
  directory: string,
  header: DraftHeader,
  files: DraftFiles,
  signal: AbortSignal,
  confirm: (ticket: string) => Promise<void>,
  commit?: () => Promise<void>
): Promise<string> {
  signal.throwIfAborted();
  const source = input.parse(files);
  checkBounds(source);
  // Take ownership before the first await. Names remain logical metadata.
  const objects: Buffer[] = [];
  const describe = (group: PinataFile[]) =>
    group.map(({ path, mime, bytes }) => {
      const copy = Buffer.from(bytes);
      objects.push(copy);
      return { path, mime, bytes: copy.length, sha256: checkpointHash(copy) };
    });
  const index = indexSchema.parse({
    schema: version,
    header,
    files: { audio: describe(source.audio), cover: describe(source.cover), metadata: describe(source.metadata) }
  });
  const raw = Buffer.from(JSON.stringify(index));
  assert.ok(raw.length <= indexLimit);
  assert.ok(!(await hasDraft(directory)), 'A recording draft already exists');
  const path = live(directory);
  const staging = path + '.pending';
  const ticket = checkpointHash(raw);
  const created = new Map<string, Stats>();
  signal.throwIfAborted();
  await mkdir(staging, { mode: 0o700 });
  const owner = await lstat(staging);
  try {
    await sync(directory);
    for (const [i, bytes] of objects.entries()) await writeNew(join(staging, String(i)), bytes, signal, created);
    await writeNew(join(staging, 'index.json'), raw, signal, created);
    await sync(staging);
    signal.throwIfAborted();
    await confirm(ticket);
  } catch (error) {
    // Roll back only our own exclusive creates. An unexpected entry or a
    // replaced directory must leave the interrupted-operation guard intact.
    await canonicalCheckpointDirectory(staging);
    const current = await lstat(staging);
    assert.ok(current.dev === owner.dev && current.ino === owner.ino, 'Draft staging directory changed');
    for (const [file, original] of created) {
      const info = await lstat(file);
      assert.ok(info.isFile() && info.nlink === 1, 'Unsafe draft staging file');
      for (const key of ['dev', 'ino', 'size', 'mtimeMs', 'ctimeMs'] as const) assert.equal(info[key], original[key], 'Draft staging file changed');
      await unlink(file);
    }
    await sync(staging);
    await rmdir(staging);
    await sync(directory);
    throw error;
  }
  // A journal write can fail after its rename. From this point on the
  // ticket might already be durable. Keep every byte on ambiguous failure
  // and finish an acknowledged commit even after the caller disconnects.
  await commit?.();
  await rename(staging, path);
  await sync(directory);
  return ticket;
}

async function readIndex(directory: string, ticket: string, signal: AbortSignal) {
  signal.throwIfAborted();
  digest.parse(ticket);
  assert.ok(await hasDraft(directory), 'No recording draft');
  const raw = await checkpointMetadata(join(live(directory), 'index.json'), indexLimit, signal);
  assert.ok(checkpointHash(raw) === ticket, 'Recording draft ticket differs');
  const index = indexSchema.parse(JSON.parse(raw.toString('utf8')));
  assert.ok(raw.equals(Buffer.from(JSON.stringify(index))), 'Noncanonical recording draft');
  checkBounds(index.files);
  return index;
}

// Claim under the account lock. The copy may then outlive that lock, so
// retirement and other copies must respect this marker across processes.
// A crash or replacement requires inspection. Never sweep a stale marker.
export async function claimDraftCopy(directory: string, ticket: string, signal: AbortSignal) {
  const { header } = await readIndex(directory, ticket, signal);
  const path = copying(directory);
  signal.throwIfAborted();
  await mkdir(path, { mode: 0o700 });
  const owner = await lstat(path, { bigint: true });
  const check = async () => {
    const now = await lstat(path, { bigint: true });
    assert.ok(now.isDirectory() && now.dev === owner.dev && now.ino === owner.ino && now.ctimeNs === owner.ctimeNs, 'Draft copy marker changed');
  };
  const release = async () => {
    await check();
    await rmdir(path);
    await sync(directory);
  };
  try {
    await sync(directory);
    return { header, check, release };
  } catch (error) {
    await release();
    throw error;
  }
}

// Retirement needs the same proof, but can stream the checksums without
// retaining a second recording in memory.
async function verify(directory: string, ticket: string, signal: AbortSignal, files?: DraftFiles) {
  const index = await readIndex(directory, ticket, signal);
  const path = live(directory);
  const names = new Set(['index.json']);
  let count = 0;
  for (const kind of kinds)
    for (const row of index.files[kind]) {
      signal.throwIfAborted();
      const name = String(count++);
      names.add(name);
      if (files) {
        const bytes = await checkpointCiphertext(join(path, name), row, signal);
        files[kind].push({ path: row.path, ...(row.mime && { mime: row.mime }), bytes });
      } else {
        const checked = await checkpointFile(join(path, name), undefined, signal);
        assert.ok(checked.bytes === row.bytes && checked.sha256 === row.sha256, 'Recording draft file differs');
      }
    }
  for await (const item of await opendir(path)) assert.ok(item.isFile() && names.delete(item.name), 'Unexpected recording draft file');
  assert.equal(names.size, 0, 'Incomplete recording draft');
  signal.throwIfAborted();
  return { header: index.header, count };
}

export async function readDraft(directory: string, ticket: string, signal: AbortSignal): Promise<{ header: DraftHeader; files: DraftFiles }> {
  const files: DraftFiles = { audio: [], cover: [], metadata: [] };
  const { header } = await verify(directory, ticket, signal, files);
  signal.throwIfAborted();
  return { header, files };
}

export async function discardDraft(directory: string, ticket: string, signal: AbortSignal, confirm: () => Promise<void>): Promise<void> {
  signal.throwIfAborted();
  assert.ok(!(await exists(copying(directory))), 'Recording draft copy in progress');
  await verify(directory, ticket, signal);
  const path = live(directory);
  const retired = path + '.retired';
  signal.throwIfAborted();
  await confirm();
  // Confirmation can take time. Recheck the exact inventory before
  // retiring it. The accepted operation now owns its own lifetime.
  const { count } = await verify(directory, ticket, new AbortController().signal);
  assert.ok(!(await exists(copying(directory))), 'Recording draft copy in progress');
  // Commit retirement before unlinking anything. Finish only this inventory
  // even if the session disconnects, and never sweep an unexpected file.
  await rename(path, retired);
  await sync(directory);
  for (let i = 0; i < count; i++) await unlink(join(retired, String(i)));
  await unlink(join(retired, 'index.json'));
  await rmdir(retired);
  await sync(directory);
}
