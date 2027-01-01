// The operator supplies a private encrypted destination and an authenticated
// working copy. This module has no key, transport or signing interface.
import assert from 'node:assert/strict';
import { link, lstat, mkdir, open, opendir, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { canonicalCheckpointDirectory, checkpointHash, checkpointMetadata } from '../bulletinCheckpointFiles.js';
import { sync } from '../bulletinMediaState.js';
import { capturePublishedBulletinArchive } from '../bulletinPublishedArchive.js';
import { checkBulletinTrackBackup } from '../bulletinTrackBackup.js';
import { recordingInventory } from '../recordingSourceId.js';
import { configuration, exclusive, inventory, type Configuration, type Identity, type Limits, type State } from './ledger.js';
import { assertPrepared, recordingIdentity, type Prepared } from './recording.js';

type LocalCopy = {
  root: string;
  artist: Identity;
  bounds: Limits;
  draft: Prepared;
  destination: string;
  signal: AbortSignal;
};

function completed(config: Configuration, state: State, draft: Prepared) {
  const { scope } = draft;
  assert.ok(!state.open && config.who.chainId === scope.chainId && config.who.runtime === scope.runtimeAddress);
  const track = state.tracks.find(t => t.content === scope.contentHash);
  assert.ok(track && track.id === draft.id && isDeepStrictEqual(track.sources, draft.sources()));
  assert.equal(recordingIdentity(scope, track.sources), draft.id);
  return track;
}

// A valid archive has an exact set of children. Adding another backup
// under an existing role or its objects directory would invalidate it.
async function destinationParent(parent: string) {
  await canonicalCheckpointDirectory(parent);
  for (const marker of ['plan.json', 'recovery.pending', 'recovery.json', 'archive.json', '../archive.json']) {
    assert.equal(
      await lstat(join(parent, marker)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      }),
      null
    );
  }
}

// Verify the actual graph outside the writer lock. Compare the same files'
// identities and change times across that read and the final lock, without
// a second pass over the audio bytes. Storage must remain operator-exclusive.
async function versions(paths: Set<string>, signal: AbortSignal) {
  const files = [...paths];
  const stamps = [];
  for (let i = 0; i < files.length; i += 16) {
    signal.throwIfAborted();
    stamps.push(
      ...(await Promise.all(
        files.slice(i, i + 16).map(async file => {
          const s = await lstat(file, { bigint: true });
          assert.ok(s.isDirectory() || s.isFile());
          return [s.dev, s.ino, s.mode, s.nlink, s.size, s.mtimeNs, s.ctimeNs];
        })
      ))
    );
  }
  return stamps;
}

async function exactEntries(destination: string, required: string[]) {
  const expected = new Set(required);
  for await (const entry of await opendir(destination)) assert.ok(expected.delete(entry.name));
  assert.equal(expected.size, 0);
}

async function saveNew(file: string, data: unknown, maximum: number) {
  const bytes = Buffer.from(JSON.stringify(data));
  assert.ok(bytes.length <= maximum);
  const handle = await open(file, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return checkpointHash(bytes);
}

/** Store the returned approval and pins separately from the copy. Never log
 * them or expose the result to a client. Only the counts are a status report. */
export async function archiveCompletedRecording(input: LocalCopy, clock: () => number = Date.now) {
  try {
    const { root, artist, bounds, draft, destination } = input;
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(360000)]);
    signal.throwIfAborted();
    assertPrepared(draft);
    const config = configuration(root, artist, bounds);
    assert.ok(isAbsolute(destination) && resolve(destination) === destination);
    await canonicalCheckpointDirectory(root);
    await destinationParent(dirname(destination));
    assert.ok(destination !== root && !destination.startsWith(root + sep));
    signal.throwIfAborted();
    const track = await exclusive(config, clock, async state => completed(config, state, draft));
    const plan = inventory(config, track.sources);
    const key = config.who.runtime + ':' + track.content;
    const recording = recordingInventory(plan).get(key);
    assert.ok(recording && new Set(track.sources.map(s => s.root)).size === track.sources.length);

    // Every destination is single-use, even after an interruption. Only the
    // selected title enters the backup, including any artwork it shares.
    signal.throwIfAborted();
    await mkdir(destination, { mode: 0o700 });
    await sync(dirname(destination));
    const planFile = join(destination, 'plan.json');
    const planSha256 = await saveNew(planFile, plan, 2 * 1024 * 1024);
    const archives = [];
    const files = new Set([destination, planFile]);
    for (const { kind, root, blocks } of track.sources) {
      const expected = new Map(blocks.map(b => [b.cid, b.bytes]));
      const directory = join(destination, kind);
      files.add(directory).add(join(directory, 'objects')).add(join(directory, 'archive.json'));
      const { manifestSha256 } = await capturePublishedBulletinArchive({
        root,
        destination: directory,
        signal,
        readBlock: async cid => {
          assert.ok(expected.has(cid));
          const block = draft.block(cid);
          assert.equal(block.bytes.length, expected.get(cid));
          files.add(join(directory, 'objects', checkpointHash(block.bytes) + '.bin'));
          return block.bytes;
        }
      });
      archives.push({ kind, directory, manifestSha256 });
    }
    const pending = join(destination, 'recovery.pending');
    const descriptorSha256 = await saveNew(
      pending,
      {
        ...(recording.hasCover ? { schema: 'dotify.bulletin.track-backup.v1' } : { schema: 'dotify.bulletin.track-backup.v2', cover: 'generated' }),
        runtimeAddress: config.who.runtime,
        hash: track.content,
        planFile,
        expectedPlanSha256: planSha256,
        archives
      },
      64 * 1024
    );
    await sync(destination);
    const match = async () => assert.equal(checkpointHash(await checkpointMetadata(pending, 64 * 1024, signal)), descriptorSha256);
    files.add(pending);
    await exactEntries(destination, ['plan.json', 'recovery.pending', ...archives.map(a => a.kind)]);
    const before = await versions(files, signal);
    await match();
    const counts = await checkBulletinTrackBackup(pending, signal);
    // Keep long block reads outside the account lock. A change to this
    // title or an unresolved operation stops the final commit.
    await exclusive(config, clock, async state => {
      assert.ok(isDeepStrictEqual(track, completed(config, state, draft)));
      assert.ok(isDeepStrictEqual(before, await versions(files, signal)));
      await match();
      signal.throwIfAborted();
      // Exclusive publish. A crash before unlink leaves two links, which
      // private readers reject. Never replace another completion record.
      await link(pending, join(destination, 'recovery.json'));
      await unlink(pending);
      await sync(destination);
    });
    return {
      approved: { binding: config.binding, id: track.id, content: track.content, sources: track.sources },
      keyVersion: draft.scope.keyVersion,
      descriptorSha256,
      planSha256,
      manifests: Object.fromEntries(archives.map(a => [a.kind, a.manifestSha256])),
      counts
    };
  } catch {
    throw new Error('Could not back up this recording');
  }
}
