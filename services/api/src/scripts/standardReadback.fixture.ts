// Test-only. A disposable published graph is captured at startup, before
// the loopback server listens. HTTP requests never choose a path or write files.
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capturePublishedBulletinArchive, withVerifiedPublishedBulletinArchive } from '../services/bulletinPublishedArchive.js';
import type { BulletinCodecFixture } from './bulletinCodecTypes.test.js';
import { inventory, rehearse } from './storageComparison.fixture.js';

type Graph = BulletinCodecFixture['graphs']['standard'];

// This step has no original bytes, transport or key. Copy *all* verified
// dependencies, including the archive-only branch. No reader escapes the
// verifier and no bytes reach the media server until its final check passes.
export function reopenStandardGraph(directory: string, digest: string, expected: Graph, signal: AbortSignal) {
  return withVerifiedPublishedBulletinArchive(directory, digest, signal, async ({ root, readBlock }) => {
    assert.equal(root, expected.root, 'Different published recording');
    const restored: Record<string, string> = {};
    for (const cid of [...expected.playbackBlockCids, ...expected.archiveBlockCids]) {
      restored[cid] = Buffer.from(await readBlock(cid, signal)).toString('base64');
    }
    return restored;
  });
}

// Consumes the disposable input, including aliases to its original map.
export async function prepareStandardReadback(fixture: BulletinCodecFixture) {
  const { root, blocks, total } = inventory(fixture, 'standard');
  const signal = AbortSignal.timeout(30_000);
  const temp = await realpath(await mkdtemp(join(tmpdir(), 'dotify-readback-')));
  try {
    const destination = join(temp, 'archive');
    const captured = await capturePublishedBulletinArchive({
      root,
      destination,
      signal,
      readBlock: async cid => {
        const data = blocks.get(cid);
        assert.ok(data, 'Missing synthetic dependency');
        return Buffer.from(data);
      }
    });
    assert.equal(captured.totalBytes, total);
    assert.equal(captured.blocks, blocks.size);
    const { schema, graphs, scope, keyHex } = fixture;
    blocks.clear();
    for (const cid of Object.keys(fixture.blocks)) delete fixture.blocks[cid];
    const restored = await reopenStandardGraph(destination, captured.manifestSha256, graphs.standard, signal);
    assert.equal(Object.keys(restored).length, captured.blocks);
    // Each browser starts with a new in-memory store. The standard reader
    // verifies CIDs and the playback boundary on this copy again.
    const open = freshReader({ schema, graphs, scope, keyHex, blocks: restored });
    // The comparison server loads its catalogue separately after simulated
    // loss. Its Host filter and key scope must still name this same recording.
    return (catalogue: Pick<BulletinCodecFixture, 'scope' | 'graphs'>) => {
      assert.deepEqual(catalogue.scope, scope, 'Catalogue scope changed');
      assert.deepEqual(catalogue.graphs.standard, graphs.standard, 'Standard graph changed');
      return open;
    };
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

function freshReader(restored: BulletinCodecFixture) {
  return () => {
    const { read, info } = rehearse(restored, 'standard', 'none');
    return { read, info: { ...info, fault: 'recovered' as const, archiveVerified: true } };
  };
}
