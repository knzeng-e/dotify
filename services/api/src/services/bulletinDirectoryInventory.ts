// Inverse of buildBulletinDirectoryGraph for conservation only. The publisher
// uses raw leaves, so every directory and file index authenticates its direct
// children's CIDs and cumulative sizes. A raw leaf's Tsize is its own length.
import assert from 'node:assert/strict';
import * as dagPB from '@ipld/dag-pb';
import { UnixFS } from 'ipfs-unixfs';
import { CID } from 'multiformats/cid';
import { BULLETIN_BLOCK_COUNT_MAX, BULLETIN_BLOCK_MAX, BULLETIN_GRAPH_MAX, verifyBulletinBlock } from './bulletinGraph.js';

export type IndexReader = (id: string, signal: AbortSignal) => Promise<Uint8Array>;

export function directoryCid(value: string) {
  const cid = CID.parse(value);
  assert.ok(
    cid.version === 1 && cid.code === dagPB.code && cid.multihash.code === 0xb220 && cid.multihash.digest.length === 32 && cid.toString() === value,
    'Expected a canonical Bulletin directory'
  );
  return cid;
}

export async function inventoryBulletinDirectory(root: string, readIndex: IndexReader, signal: AbortSignal) {
  const inventory = new Map<string, number>();
  const files = new Map<string, number>();
  let visits = 0;
  let total = 0;
  function record(cid: string, bytes: number) {
    assert.ok(!inventory.has(cid) || inventory.get(cid) === bytes, 'Inconsistent dependency length');
    inventory.set(cid, bytes);
    // Bound logical occurrences too, even for heavily shared subtrees.
    total += bytes;
    assert.ok(total <= BULLETIN_GRAPH_MAX, 'Directory exceeds byte bound');
  }

  async function visit(cid: CID, path: string, depth: number, part: boolean, expected?: number): Promise<number> {
    signal.throwIfAborted();
    assert.ok(depth <= 8 && ++visits <= BULLETIN_BLOCK_COUNT_MAX, 'Directory traversal exceeds bound');
    const id = cid.toString();
    if (cid.code === 0x55) {
      assert.ok(cid.version === 1 && cid.multihash.code === 0xb220 && cid.multihash.digest.length === 32, 'Unsupported raw dependency');
      assert.ok(expected && expected <= BULLETIN_BLOCK_MAX, 'Invalid raw dependency size');
      record(id, expected);
      if (!part) files.set(path, expected);
      return expected;
    }
    directoryCid(id);
    const bytes = await readIndex(id, signal);
    signal.throwIfAborted();
    verifyBulletinBlock(id, bytes);
    record(id, bytes.length);
    const node = dagPB.decode(bytes);
    assert.ok(node.Data && node.Links.length && node.Links.length <= BULLETIN_BLOCK_COUNT_MAX, 'Invalid directory index');
    const unix = UnixFS.unmarshal(node.Data);
    const directory = unix.type === 'directory';
    assert.ok((directory || unix.type === 'file') && !unix.data?.length, 'Unsupported UnixFS payload');
    assert.ok(depth !== 0 || directory, 'Root must be a directory');
    assert.ok(!part || !directory, 'Directory inside file');
    assert.equal(unix.blockSizes.length, directory ? 0 : node.Links.length, 'Invalid UnixFS file index');
    const names = new Set<string>();
    let dagSize = bytes.length;
    let fileSize = 0;
    for (const [i, link] of node.Links.entries()) {
      const { Name: name, Tsize: size } = link;
      assert.ok(size && Number.isSafeInteger(size) && size > 0 && size <= BULLETIN_GRAPH_MAX, 'Invalid link size');
      dagSize += size;
      assert.ok(dagSize <= BULLETIN_GRAPH_MAX, 'Index exceeds byte bound');
      if (directory) {
        assert.ok(name && name.length <= 255 && /^[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*$/.test(name) && !names.has(name), 'Invalid directory name');
        names.add(name);
        await visit(link.Hash, path ? path + '/' + name : name, depth + 1, false, size);
      } else {
        assert.ok(!name, 'Unexpected named file part');
        const length = await visit(link.Hash, path, depth + 1, true, size);
        assert.equal(BigInt(length), unix.blockSizes[i], 'Inconsistent UnixFS file part');
        fileSize += length;
      }
    }
    if (expected !== undefined) assert.equal(dagSize, expected, 'Inconsistent linked index size');
    if (!directory && !part) files.set(path, fileSize);
    return fileSize;
  }

  await visit(directoryCid(root), '', 0, false);
  const blocks = [...inventory.keys()].sort().map(cid => ({ cid, bytes: inventory.get(cid)! }));
  return { files, blocks };
}
