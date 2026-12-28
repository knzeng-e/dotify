import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import * as dagPB from '@ipld/dag-pb';
import { UnixFS } from 'ipfs-unixfs';
import { blake2b } from '@noble/hashes/blake2';
import { CID } from 'multiformats/cid';
import { create } from 'multiformats/hashes/digest';
import { buildBulletinProductPlan } from './bulletinProductPlan.js';
import { BULLETIN_MEDIA_GENESIS } from './bulletinHttpReader.js';

const template = {
  schema: 'dotify.bulletin.conservation-plan.v1',
  identity: { genesis: BULLETIN_MEDIA_GENESIS, account: 'explicit-product-writer' },
  retainedReserve: { transactions: 250, bytes: '111111111' },
  warningBlocks: 1600,
  criticalBlocks: 480,
  sources: []
};
const shaCid = (code: number, b: Uint8Array) => CID.createV1(code, create(0x12, createHash('sha256').update(b).digest()));
function fixture(tamper = false) {
  const part = Buffer.from('fragment');
  const icon = Buffer.from('icon');
  const data = new UnixFS({ type: 'file', blockSizes: [BigInt(part.length), BigInt(part.length)] });
  const chunk = shaCid(0x55, part);
  const links = [part.length, part.length + Number(tamper)].map(Tsize => ({ Name: '', Hash: chunk, Tsize }));
  const index: unknown = dagPB.encode(dagPB.prepare({ Data: data.marshal(), Links: links }));
  assert.ok(index instanceof Uint8Array);
  return {
    index,
    icon,
    chunk,
    readback: {
      version: '0.1.1',
      published: true,
      storageCid: shaCid(dagPB.code, index).toString(),
      iconCid: CID.createV1(0x55, create(0xb220, blake2b(icon, { dkLen: 32 }))).toString(),
      outerBlocksVerified: 3,
      carBytes: 2 * part.length
    }
  };
}

test('the offline Product plan counts an identical chunk once while retaining both file offsets and separate icon', () => {
  const { readback, index, icon, chunk } = fixture();
  const result = buildBulletinProductPlan(template, readback, index, icon);
  assert.deepEqual(
    result.sources.map(s => s.id),
    ['product:0.1.1', 'icon:0.1.1']
  );
  assert.deepEqual(result.sources[0].blocks, [
    { cid: readback.storageCid, bytes: index.length },
    { cid: chunk.toString(), bytes: 8 }
  ]);
  assert.deepEqual(result.sources[1].blocks, [{ cid: readback.iconCid, bytes: icon.length }]);
  assert.deepEqual(buildBulletinProductPlan(result, readback, index, icon), result);
  const next = buildBulletinProductPlan(result, { ...readback, version: '0.1.2' }, index, icon);
  assert.deepEqual(next.retainedReserve, template.retainedReserve);
  assert.equal(next.sources.length, 4);
  assert.equal(result.sources.length, 2);
});
test('unpublished, incomplete or mismatched Product inputs never form a plan', () => {
  const { readback, index, icon } = fixture();
  for (const changed of [{ published: false }, { carBytes: 1 }, { outerBlocksVerified: 2 }, { storageCid: readback.iconCid }])
    assert.throws(() => buildBulletinProductPlan(template, { ...readback, ...changed }, index, icon));
  assert.throws(() => buildBulletinProductPlan(template, readback, index.subarray(1), icon), /index differs/);
  assert.throws(() => buildBulletinProductPlan(template, readback, index, icon.subarray(1)), /does not match/);
  const bad = fixture(true);
  assert.throws(() => buildBulletinProductPlan(template, bad.readback, bad.index, icon), /chunk size/);
});
