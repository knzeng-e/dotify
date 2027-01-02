// Custody only. Use either an authenticated recording or its original
// working files and an independent key provider. No transport or signer.
import assert from 'node:assert/strict';
import { link, lstat, mkdir, open, opendir, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { canonicalCheckpointDirectory, checkpointHash, checkpointMetadata } from '../bulletinCheckpointFiles.js';
import { BULLETIN_RPC_READ_MS } from '../bulletinLimits.js';
import { sync } from '../bulletinMediaState.js';
import { capturePublishedBulletinArchive } from '../bulletinPublishedArchive.js';
import { checkBulletinTrackBackup } from '../bulletinTrackBackup.js';
import { withDeadline } from '../deadline.js';
import { recordingInventory } from '../recordingSourceId.js';
import type { Recovery } from './draftEncoding.js';
import { claimDraftCopy, locateDraft } from './draftFiles.js';
import { restoreDraft } from './draftHandoff.js';
import { interruptible } from './interruptible.js';
import { configuration, exclusive, identity, inventory, type Configuration, type Identity, type Limits, type State, type Track } from './ledger.js';
import { assertPrepared, recordingIdentity, type Prepared } from './recording.js';
import type { Port } from './writer.js';

type Location = {
  root: string;
  artist: Identity;
  bounds: Limits;
  destination: string;
};
type LocalCopy = Location & { draft: Prepared; signal: AbortSignal };
type StagedCopy = Location & { ticket: string; custody: Recovery; port: Pick<Port, 'session' | 'registered'> };
const unavailable = () => new Error('Could not back up this recording');
const backupMs = 360_000;

function completed(config: Configuration, state: State, draft: Prepared) {
  const { scope } = draft;
  assert.ok(!state.open && config.who.chainId === scope.chainId && config.who.runtime === scope.runtimeAddress, 'Expected a settled recording for this artist');
  const track = state.tracks.find(t => t.content === scope.contentHash);
  assert.ok(track && track.id === draft.id && isDeepStrictEqual(track.sources, draft.sources()), 'Missing matching approval');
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

async function checkDestination(destination: string, ...protectedDirectories: string[]) {
  assert.ok(isAbsolute(destination) && resolve(destination) === destination, 'Canonical backup path required');
  for (const directory of protectedDirectories) {
    await canonicalCheckpointDirectory(directory);
    assert.ok(destination !== directory && !destination.startsWith(directory + sep), 'Separate backup destination required');
  }
  await destinationParent(dirname(destination));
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
          assert.ok(s.isDirectory() || s.isFile(), 'Unexpected backup entry');
          return [s.dev, s.ino, s.mode, s.nlink, s.size, s.mtimeNs, s.ctimeNs];
        })
      ))
    );
  }
  return stamps;
}

async function exactEntries(destination: string, required: string[]) {
  const expected = new Set(required);
  for await (const entry of await opendir(destination)) assert.ok(expected.delete(entry.name), 'Unexpected backup entry');
  assert.equal(expected.size, 0);
}

async function saveNew(file: string, data: unknown, maximum: number) {
  const bytes = Buffer.from(JSON.stringify(data));
  assert.ok(bytes.length <= maximum, 'Oversized backup record');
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
    return await withDeadline(input.signal, backupMs, async signal => {
      assertPrepared(draft);
      const config = configuration(root, artist, bounds);
      await checkDestination(destination, root);
      signal.throwIfAborted();
      const track = await exclusive(config, clock, async state => completed(config, state, draft));
      return saveCopy({ config, draft, track, destination, signal }, clock);
    });
  } catch {
    throw unavailable();
  }
}

/** Reauthenticate the completed preparation without editing its ledger.
 * The same private handling rules apply to the returned approval and pins. */
export async function archiveStagedRecording(input: StagedCopy, clock: () => number = Date.now) {
  try {
    const { root, artist, bounds, destination, ticket, custody, port } = input;
    return await withDeadline(port.session, backupMs, async signal => {
      const config = configuration(root, artist, bounds);
      const { directory, who } = config;
      const recovery = { nonceDirectory: custody.nonceDirectory, deriveKey: custody.deriveKey.bind(custody) };
      await checkDestination(destination, root, recovery.nonceDirectory);
      await canonicalCheckpointDirectory(directory);
      const registered = async () => {
        const current = await interruptible(signal, BULLETIN_RPC_READ_MS, owner => port.registered(owner));
        signal.throwIfAborted();
        assert.deepEqual(identity.parse(current), who);
      };

      let release: (() => Promise<void>) | undefined;
      let result;
      try {
        const { draft, track, check } = await exclusive(config, clock, async state => {
          assert.ok(!state.open && state.preparation?.ticket === ticket, 'Expected a settled preparation');
          const claim = await claimDraftCopy(directory, ticket, signal);
          release = claim.release;
          // Never open a key for an unsubmitted or unrelated preparation.
          const { scope, recording } = claim.header;
          assert.ok(
            state.tracks.some(t => t.id === recording && t.content === scope.contentHash && t.keyVersion === scope.keyVersion),
            'Unapproved preparation'
          );
          await registered();
          const { draft } = await restoreDraft(config, state, ticket, recovery, signal);
          return { draft, track: completed(config, state, draft), check: claim.check };
        });
        await registered();
        const staged = { ticket, check, registered };
        result = await saveCopy({ config, draft, track, destination, signal, staged }, clock);
      } finally {
        await release?.();
      }
      signal.throwIfAborted();
      return result;
    });
  } catch {
    throw unavailable();
  }
}

type Copy = {
  config: Configuration;
  draft: Prepared;
  track: Track;
  destination: string;
  signal: AbortSignal;
  staged?: { ticket: string; check(): Promise<void>; registered(): Promise<void> };
};
async function saveCopy({ config, draft, track, destination, signal, staged }: Copy, clock: () => number) {
  const plan = inventory(config, track.sources);
  const key = config.who.runtime + ':' + track.content;
  const recording = recordingInventory(plan).get(key);
  assert.ok(recording && new Set(track.sources.map(s => s.root)).size === track.sources.length, 'Invalid recording inventory');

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
        assert.ok(expected.has(cid), 'Unexpected recording block');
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
  await staged?.registered();
  await exclusive(config, clock, async state => {
    assert.ok(isDeepStrictEqual(track, completed(config, state, draft)), 'Recording approval changed');
    if (staged) {
      assert.equal(state.preparation?.ticket, staged.ticket);
      await staged.check();
      assert.equal(await locateDraft(config.directory, signal), staged.ticket);
    }
    assert.ok(isDeepStrictEqual(before, await versions(files, signal)), 'Backup contents changed');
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
}
