// A dedicated owner-only directory and a single cooperating writer are
// required. The lock spans the database read, staging and final rename.
import { randomUUID } from 'node:crypto';
import { constants, type BigIntStats } from 'node:fs';
import { lstat, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { privateDirectory, sync } from './bulletinMediaState.js';
import { catalogSnapshotSchema, type CatalogSnapshot } from './catalog/types.js';

const identity = ({ dev, ino, ctimeNs, size }: BigIntStats) => ({ dev, ino, ctimeNs, size });
const inspect = async (path: string) => identity(await lstat(path, { bigint: true }));
type OwnedFile = { path: string; identity: ReturnType<typeof identity> };

async function exclusiveFile<T>(path: string, value: unknown, work: (owned: OwnedFile) => Promise<T>): Promise<T> {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(JSON.stringify(value));
    await file.sync();
    await sync(dirname(path));
    return await work({ path, identity: identity(await file.stat({ bigint: true })) });
  } finally {
    try {
      // A replacement directory or lock is someone else's. A successful
      // rename has already consumed the staging path.
      const current = await lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      const held = await file.stat({ bigint: true });
      if (current && current.dev === held.dev && current.ino === held.ino) {
        await unlink(path);
        await sync(dirname(path));
      }
    } finally {
      await file.close();
    }
  }
}

// W36 documents may exceed the 2 MiB limit of the private journal loader.
async function priorExport(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat({ bigint: true });
    if (!info.isFile() || info.nlink !== 1n || Number(info.uid) !== process.getuid?.() || info.mode & 0o077n || info.size > 16n * 1024n * 1024n)
      throw new Error('Invalid prior catalog file');
    const data: unknown = JSON.parse(await file.readFile('utf8'));
    const snapshot = catalogSnapshotSchema.parse(data);
    if (!isDeepStrictEqual(data, snapshot)) throw new Error('Unknown catalog fields');
    return { identity: identity(info), snapshot };
  } finally {
    await file.close();
  }
}

type Publication<T> = { replacement: CatalogSnapshot | null; report: () => T };

export async function withCatalogDestination<T>(path: string, plan: (previous: CatalogSnapshot | null) => Promise<Publication<T>>): Promise<T> {
  const directory = dirname(path),
    name = basename(path);
  await privateDirectory(directory);
  const initial = await inspect(directory);
  return exclusiveFile(join(directory, 'publisher.lock'), { pid: process.pid }, async lock => {
    const checkDirectory = async () => {
      await privateDirectory(directory);
      const current = await inspect(directory);
      if (current.dev !== initial.dev || current.ino !== initial.ino || !isDeepStrictEqual(lock.identity, await inspect(lock.path)))
        throw new Error('Export directory or writer changed');
    };
    const readDestination = async (stage?: OwnedFile) => {
      await checkDirectory();
      const entries = await readdir(directory);
      if (entries.some(entry => entry !== name && entry !== 'publisher.lock' && (!stage || entry !== basename(stage.path))))
        throw new Error('Unexpected catalog sidecar or unrelated file');
      return entries.includes(name) ? priorExport(path) : null;
    };
    const before = await readDestination();
    const { replacement, report } = await plan(before?.snapshot ?? null);
    const publish = async (stage?: OwnedFile) => {
      // Reopen without following symlinks. Compare the validated data and
      // inode even for --check and unchanged observations.
      if (!isDeepStrictEqual(before, await readDestination(stage))) throw new Error('Prior export changed');
      if (stage && !isDeepStrictEqual(stage.identity, await inspect(stage.path))) throw new Error('Staged export changed');
      const result = report();
      if (stage) {
        await rename(stage.path, path);
        await sync(directory);
      }
      return result;
    };
    if (!replacement) return publish();
    await checkDirectory();
    return exclusiveFile(path + '.' + randomUUID() + '.tmp', replacement, publish);
  });
}
