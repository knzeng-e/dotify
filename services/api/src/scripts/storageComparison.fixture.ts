// Fixed public test fixture only, excluded from the runtime image. The Capacity
// model follows paritytech/web3-storage c69cec17's Rust HTTP structs. It does
// not sign, simulate finality, accept arbitrary URLs or contact a provider.
import assert from 'node:assert/strict';
import * as dagPB from '@ipld/dag-pb';
import { blake2b } from '@noble/hashes/blake2';
import { BULLETIN_BLOCK_COUNT_MAX, BULLETIN_GRAPH_MAX, verifyBulletinBlock } from '../services/bulletinGraph.js';
import type { BulletinCodecFixture, Store, Fault } from './bulletinCodecTypes.test.js';

const layouts: Store[] = ['standard', 'compact', 'capacity'];
const bucket = 42;
const maximum = 256 * 1024;
type Node = { bucket_id: number; hash: string; data: string };
type Contents = Map<string, Buffer>;
const address = (bytes: Uint8Array) => '0x' + Buffer.from(blake2b(Buffer.concat([Buffer.of(0), bytes]), { dkLen: 32 })).toString('hex');

// Preserve the Dotify catalogue and verify the original CID even after the
// provider's own chunk check. Each compact block is a single Capacity leaf.
export function encodeNode(cid: string, bytes: Buffer): Node {
  assert.ok(bytes.length > 0 && bytes.length <= maximum, 'Unsupported node size');
  verifyBulletinBlock(cid, bytes);
  return { bucket_id: bucket, hash: address(bytes), data: bytes.toString('base64') };
}
export function readNode(cid: string, hash: string, reply: unknown) {
  assert.ok(
    reply &&
      typeof reply === 'object' &&
      'hash' in reply &&
      reply.hash === hash &&
      'data' in reply &&
      typeof reply.data === 'string' &&
      !('children' in reply) &&
      reply.data.length <= Math.ceil(maximum / 3) * 4,
    'Invalid chunk response'
  );
  const bytes = Buffer.from(reply.data, 'base64');
  assert.ok(bytes.length <= maximum && bytes.toString('base64') === reply.data && address(bytes) === hash, 'Provider chunk mismatch');
  verifyBulletinBlock(cid, bytes);
  return bytes;
}

// Keep integer arithmetic independent from token decimals. Rates and block
// duration must be explicitly supplied. This is the storage component only.
export function agreementHold(terms: { usedBytes: bigint; maxBytes: bigint; minBytes: bigint; blocks: bigint; unitsPerByteBlock: bigint }) {
  const { usedBytes, maxBytes, minBytes, blocks, unitsPerByteBlock: rate } = terms;
  assert.ok(
    [usedBytes, maxBytes, minBytes, blocks, rate].every(n => typeof n === 'bigint' && n >= 0n),
    'Invalid agreement'
  );
  assert.ok(usedBytes > 0n && maxBytes >= usedBytes && maxBytes >= minBytes && maxBytes < 1n << 64n && blocks > 0n && blocks < 1n << 32n, 'Invalid agreement');
  const hold = rate * maxBytes * blocks;
  assert.ok(hold < 1n << 128n, 'Storage hold overflow');
  return hold;
}

export function inventory(fixture: BulletinCodecFixture, layout: Store) {
  assert.ok(fixture.schema === 'dotify.synthetic-bulletin-codec.v1' && fixture.keyHex === '47'.repeat(32), 'Generated fixture only');
  const graph = fixture.graphs[layout === 'standard' ? 'standard' : 'compact'];
  const all = [...graph.playbackBlockCids, ...graph.archiveBlockCids];
  assert.ok(all.length <= BULLETIN_BLOCK_COUNT_MAX && all.length === new Set(all).size && graph.archiveBlockCids.length > 0);
  const blocks: Contents = new Map();
  const playback = new Set<string>();
  let total = 0;
  const visit = (cid: string, depth: number, publicPath = true) => {
    assert.ok(depth <= 12, 'Unsupported graph depth');
    if (playback.has(cid) || (!publicPath && blocks.has(cid))) return;
    if (publicPath) playback.add(cid);
    const value = fixture.blocks[cid];
    assert.ok(typeof value === 'string' && value.length <= maximum * 2 && (blocks.has(cid) || blocks.size < all.length), 'Missing block');
    const data = Buffer.from(value, 'base64');
    const { code } = verifyBulletinBlock(cid, data);
    if (!blocks.has(cid)) total += data.length;
    assert.ok(total <= BULLETIN_GRAPH_MAX, 'Oversize graph');
    blocks.set(cid, data);
    if (code === dagPB.code) {
      for (const link of dagPB.decode(data).Links) visit(link.Hash.toString(), depth + 1, publicPath && !(depth === 0 && link.Name === 'archive'));
    }
  };
  visit(graph.root, 0);
  assert.deepEqual(new Set(blocks.keys()), new Set(all), 'Incomplete inventory');
  assert.deepEqual(playback, new Set(graph.playbackBlockCids), 'Archive and playback inventory mismatch');
  return { blocks, total, root: graph.root };
}

type Replica = Map<string, { hash: string; data: string }>;
export function rehearse(fixture: BulletinCodecFixture, layout: Store, fault: Fault) {
  assert.ok(layouts.includes(layout) && ['none', 'offline', 'corrupt', 'both', 'expired', 'recovered'].includes(fault));
  assert.ok(layout === 'capacity' || ['none', 'expired'].includes(fault), 'Only the Capacity model uses a replica');
  const started = performance.now();
  const { blocks, total, root } = inventory(fixture, layout);
  const mirror = layout === 'capacity';
  const bulletin: Contents = new Map();
  const directory = new Map<string, string>();
  const primary: Replica = new Map();
  const secondary: Replica = new Map();
  let wireBytes = 0;
  for (const [cid, data] of blocks) {
    if (!mirror) {
      bulletin.set(cid, Buffer.from(data));
      continue;
    }
    const node = encodeNode(cid, data);
    wireBytes += Buffer.byteLength(JSON.stringify(node));
    primary.set(node.hash, { hash: node.hash, data: node.data });
    directory.set(cid, node.hash);
  }
  // An artist would need an authenticated, portable CID to chunk map and
  // signed checkpoint. This test pins the map to the original fixture.
  const mapBytes = Buffer.byteLength(JSON.stringify([...directory]));
  const commitBytes = mirror ? Buffer.byteLength(JSON.stringify({ bucket_id: bucket, data_roots: [...primary.keys()] })) : 0;
  function replicate(from: Replica, to: Replica) {
    const next: Replica = new Map();
    for (const [cid, hash] of directory) {
      const row = from.get(hash);
      const data = readNode(cid, hash, row);
      next.set(hash, { hash, data: data.toString('base64') });
    }
    to.clear();
    for (const [hash, row] of next) to.set(hash, row);
  }
  if (mirror) replicate(primary, secondary);
  const preparedMs = performance.now() - started;
  if (fault === 'offline' || fault === 'both' || fault === 'recovered') primary.clear();
  if (fault === 'both') secondary.clear();
  if (fault === 'corrupt') {
    const key = directory.get(root)!;
    primary.set(key, { hash: key, data: 'AAAA' });
  }
  if (fault === 'recovered') replicate(secondary, primary);
  const counts = { reads: 0, failed: 0, replicaReads: 0, rejected: 0, payload: 0 };
  function read(cid: string) {
    if (fault === 'expired') throw Error('Agreement expired');
    if (!mirror) {
      const data = bulletin.get(cid);
      counts.reads++;
      assert.ok(data, 'Missing block');
      verifyBulletinBlock(cid, data);
      counts.payload += data.length;
      return Buffer.from(data);
    }
    const hash = directory.get(cid);
    assert.ok(hash, 'No mapping');
    for (const source of [primary, secondary]) {
      counts.reads++;
      if (source === secondary) counts.replicaReads++;
      const row = source.get(hash);
      if (!row) {
        counts.failed++;
        continue;
      }
      try {
        const bytes = readNode(cid, hash, row);
        counts.payload += bytes.length;
        return bytes;
      } catch {
        counts.failed++;
        counts.rejected++;
      }
    }
    throw Error('No verified copy');
  }
  return {
    read,
    info: {
      layout,
      fault,
      blocks: blocks.size,
      bytes: total,
      primaryNodeWrites: mirror ? directory.size : 0,
      nodeUploadJsonBytes: wireBytes,
      commitJsonBytes: commitBytes,
      cidMapBytes: mirror ? mapBytes : 0,
      copies: mirror ? 2 : 1,
      preparedMs,
      counts
    }
  };
}
