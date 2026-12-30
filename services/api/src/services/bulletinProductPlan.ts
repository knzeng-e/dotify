// The Product is a CAR stored as one UnixFS file. Only its outer index,
// direct raw chunks and the independently referenced icon use Bulletin slots.
// Use a previously verified deployment receipt. No network or DotNS lookup.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as dagPB from '@ipld/dag-pb';
import { UnixFS } from 'ipfs-unixfs';
import { CID } from 'multiformats/cid';
import { z } from 'zod';
import { conservationPlanSchema, conservationTemplateSchema, includeConservationSource } from './bulletinConservation.js';
import { verifyBulletinBlock } from './bulletinGraph.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';

const receiptSchema = z.object({
  published: z.literal(true),
  version: z.string().regex(/^[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}$/),
  storageCid: z.string().max(128),
  iconCid: z.string().max(128),
  outerBlocksVerified: z.number().int().min(2).max(8191),
  carBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
});

export function buildBulletinProductPlan(input: unknown, readback: unknown, index: Uint8Array, icon: Uint8Array) {
  const plan = conservationTemplateSchema.parse(input);
  assert.equal(plan.identity.genesis, BULLETIN_MEDIA_GENESIS, 'Expected Bulletin network');
  const { storageCid, version, outerBlocksVerified, carBytes, iconCid } = receiptSchema.parse(readback);
  const root = CID.parse(storageCid);
  assert.ok(root.version === 1 && root.code === dagPB.code && root.multihash.code === 0x12 && root.toString() === storageCid, 'Expected Product storage root');
  assert.ok(index.length > 0 && index.length <= 1024 * 1024);
  assert.deepEqual(createHash('sha256').update(index).digest(), Buffer.from(root.multihash.digest), 'Product index differs from receipt');
  assert.equal(verifyBulletinBlock(iconCid, icon).code, 0x55, 'Expected raw icon');
  const node = dagPB.decode(index);
  assert.ok(node.Data && node.Links.length + 1 === outerBlocksVerified, 'Incomplete storage index');
  const file = UnixFS.unmarshal(node.Data);
  assert.ok(file.type === 'file' && !file.data?.length && file.blockSizes.length === node.Links.length, 'Expected external CAR chunks');
  const sizes = new Map([[storageCid, index.length]]);
  for (const [i, { Hash: cid, Name: name, Tsize: bytes }] of node.Links.entries()) {
    assert.ok(!name && cid.version === 1 && cid.code === 0x55 && cid.multihash.code === 0x12 && cid.multihash.digest.length === 32, 'Unexpected Product chunk');
    assert.ok(bytes && bytes > 0 && bytes <= 1024 * 1024 && BigInt(bytes) === file.blockSizes[i], 'Invalid Product chunk size');
    const key = cid.toString();
    assert.ok(!sizes.has(key) || sizes.get(key) === bytes, 'Inconsistent Product chunk sizes');
    sizes.set(key, bytes);
  }
  assert.equal(file.fileSize(), BigInt(carBytes), 'CAR length differs from receipt');
  includeConservationSource(plan, {
    id: 'product:' + version,
    kind: 'application',
    root: storageCid,
    blocks: [...sizes].map(([cid, bytes]) => ({ cid, bytes }))
  });
  includeConservationSource(plan, {
    id: 'icon:' + version,
    kind: 'application',
    root: iconCid,
    blocks: [{ cid: iconCid, bytes: icon.length }]
  });
  return conservationPlanSchema.parse(plan);
}
